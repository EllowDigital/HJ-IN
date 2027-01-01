import { StaffAuthLayout } from "./StaffAuthLayout";
import {
  authFailureMessage,
  emailCooldownSeconds,
  forgetPasswordEmail,
  hasPasswordEmail,
  isPasswordEmailType,
  passwordValidation,
  rememberPasswordEmail,
} from "@/lib/cms/auth-recovery";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/public-client";
import { getStaffAccess, requestStaffRecovery } from "@/lib/cms/access.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LockKeyhole, ArrowLeft, Eye, EyeOff, LoaderCircle } from "lucide-react";

export function AuthForm({ mode }: { mode: "login" | "forgot" | "reset" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [checking, setChecking] = useState(mode === "reset");
  const [currentPassword, setCurrentPassword] = useState("");
  const [needsCurrentPassword, setNeedsCurrentPassword] = useState(false);
  const [factor, setFactor] = useState("");
  const [otp, setOtp] = useState("");
  async function challenge() {
    if (!supabase.auth.mfa) return false;
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw new Error("Unable to verify your security settings.");
    if (data.currentLevel !== "aal2" && data.nextLevel === "aal2") {
      const { data: enabled } = await supabase.auth.mfa.listFactors();
      const totp = enabled?.totp.find((f) => f.status === "verified");
      if (!totp) throw new Error("Your authenticator is unavailable.");
      setFactor(totp.id);
      return true;
    }
    return false;
  }
  const [showPassword, setShowPassword] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const navigate = useNavigate();
  const checkAccess = useServerFn(getStaffAccess);
  const requestReset = useServerFn(requestStaffRecovery);
  useEffect(() => {
    if (mode !== "login") return;
    let active = true;
    // Keep staff signed in: an existing session goes straight to the CMS until they log out.
    void supabase.auth.getUser().then(({ data }) => {
      if (!active || !data.user) return;
      void challenge()
        .then(async (needed) => {
          if (needed) return;
          await checkAccess();
          if (active) void navigate({ to: "/admin", replace: true });
        })
        .catch(() => undefined);
    });
    return () => {
      active = false;
    };
  }, [mode, checkAccess, navigate]);
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);
  useEffect(() => {
    if (mode !== "reset") return;
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.slice(1));
    const type = hash.get("type") ?? url.searchParams.get("type");
    let active = true;
    let verifiedCallback = false;
    let busy = false;
    let callbackHandled = false;
    const verify = async () => {
      if (busy) return;
      busy = true;
      try {
        if (
          hash.has("error") ||
          hash.has("error_code") ||
          url.searchParams.has("error") ||
          url.searchParams.has("error_code")
        ) {
          forgetPasswordEmail();
          throw new Error("This email link has expired or was already used. Request a new link.");
        }
        const tokenHash = url.searchParams.get("token_hash");
        if (!callbackHandled && tokenHash && isPasswordEmailType(type)) {
          callbackHandled = true;
          const result = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
          if (result.error) throw new Error(authFailureMessage(result.error));
          verifiedCallback = true;
          rememberPasswordEmail();
        }
        const code = url.searchParams.get("code");
        if (!callbackHandled && code) {
          callbackHandled = true;
          const exchanged = await supabase.auth.exchangeCodeForSession(code);
          if (exchanged.error) throw new Error(authFailureMessage(exchanged.error));
          rememberPasswordEmail();
        }
        const result = await supabase.auth.getUser();
        if (!active) return;
        if (result.error || !result.data.user)
          throw new Error(
            "This email link is missing, expired or already used. Request a new link.",
          );
        // A bare type parameter and a stale browser marker cannot turn an ordinary
        // password login into an email recovery callback.
        let recent = verifiedCallback || hasPasswordEmail();
        if (recent && !verifiedCallback && supabase.auth.getClaims) {
          const { data, error } = await supabase.auth.getClaims();
          const methods =
            data?.claims.amr?.map((item) => (typeof item === "string" ? item : item.method)) ?? [];
          recent =
            !!data &&
            !error &&
            data.claims.sub === result.data.user.id &&
            methods.some((method) => ["otp", "recovery", "invite", "magiclink"].includes(method)) &&
            !methods.includes("password");
        }
        if (!active) return;
        setNeedsCurrentPassword(!recent);
        await challenge();
        if (!active) return;
        setRecovery(true);
        setError("");
        window.history.replaceState(window.history.state, "", url.pathname);
      } catch (failure) {
        if (active) {
          forgetPasswordEmail();
          window.history.replaceState(window.history.state, "", url.pathname);
          setRecovery(false);
          setError(failure instanceof Error ? failure.message : "Request a new password link.");
        }
      } finally {
        busy = false;
        if (active) setChecking(false);
      }
    };
    const subscription = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        verifiedCallback = true;
        rememberPasswordEmail();
        // Auth callbacks must not await another Auth operation while its lock is held.
        setTimeout(() => {
          void verify();
        }, 0);
      }
    });
    void verify();
    return () => {
      active = false;
      subscription.data.subscription.unsubscribe();
    };
  }, [mode]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending || (mode === "forgot" && cooldown > 0)) return;
    setPending(true);
    setError("");
    setMessage("");
    try {
      if (factor) {
        const { error } = await supabase.auth.mfa.challengeAndVerify({
          factorId: factor,
          code: otp,
        });
        if (error) throw new Error("Code rejected. Check your authenticator and retry.");
        setOtp("");
        setFactor("");

        if (mode === "reset") return;
      }
      if (mode === "login") {
        if (!factor) {
          const { error: failure } = await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          });
          if (failure)
            throw new Error(
              failure.code === "invalid_credentials"
                ? "Email or password is incorrect."
                : authFailureMessage(failure),
            );
          if (await challenge()) return;
        }
        try {
          await checkAccess();
        } catch (failure) {
          await supabase.auth.signOut();
          throw failure;
        }
        await navigate({ to: "/admin" });
      } else if (mode === "forgot") {
        setCooldown(emailCooldownSeconds);
        await requestReset({ data: { email: email.trim() } });
        setMessage(
          "If your staff account is active, check your inbox and spam folder. If no message arrives, try again later or contact an administrator.",
        );
      } else {
        if (!recovery)
          throw new Error("This recovery link is missing or expired. Request a new link.");
        const validation = passwordValidation(password, confirm);
        if (validation) throw new Error(validation);
        const { error: failure } = await supabase.auth.updateUser({
          password,
          ...(needsCurrentPassword ? { current_password: currentPassword } : {}),
        });
        if (failure) throw new Error(authFailureMessage(failure));
        forgetPasswordEmail();
        setPassword("");
        setConfirm("");
        setCurrentPassword("");
        await checkAccess();
        await navigate({ to: "/admin", replace: true });
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Please try again.");
    } finally {
      setPending(false);
    }
  }
  const title =
    mode === "login"
      ? "Editorial sign in"
      : mode === "forgot"
        ? "Reset your password"
        : "Choose a new password";
  return (
    <StaffAuthLayout>
      <LockKeyhole className="float-right size-6 text-primary" aria-hidden />
      <h1 className="text-2xl">{title}</h1>
      <p className="mb-7 mt-2 text-sm text-muted-foreground">
        {mode === "login"
          ? "Use your staff email and password."
          : mode === "forgot"
            ? "Enter your staff email to request a reset link."
            : "Set a private password for your staff account."}
      </p>
      {checking && (
        <p role="status" className="mb-5 flex items-center gap-2 text-sm">
          <LoaderCircle className="size-4 animate-spin" />
          Checking your email link…
        </p>
      )}
      <form onSubmit={submit} className="space-y-5">
        {factor && (
          <>
            <label>
              Authenticator code
              <Input
                value={otp}
                required
                inputMode="numeric"
                pattern="[0-9]{6}"
                autoComplete="one-time-code"
                onChange={(e) => setOtp(e.target.value)}
              />
            </label>
            <Button
              type="button"
              variant="ghost"
              onClick={async () => {
                await supabase.auth.signOut();
                if (mode === "reset") {
                  forgetPasswordEmail();
                  setRecovery(false);
                  await navigate({ to: "/admin/login", replace: true });
                }
                setFactor("");
                setOtp("");
              }}
            >
              Cancel
            </Button>
          </>
        )}
        {!factor && mode !== "reset" && (
          <div className="space-y-2">
            <Label htmlFor="email">Staff email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        )}
        {!factor && mode === "reset" && needsCurrentPassword && recovery && (
          <div className="space-y-2">
            <Label htmlFor="current-password">Current password</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </div>
        )}
        {!factor && mode !== "forgot" && (
          <div className="space-y-2">
            <Label htmlFor="password">{mode === "reset" ? "New password" : "Password"}</Label>
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              minLength={mode === "reset" ? 12 : 1}
              autoComplete={mode === "reset" ? "new-password" : "current-password"}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              {showPassword ? "Hide" : "Show"}
            </Button>
          </div>
        )}
        {!factor && mode === "reset" && (
          <div className="space-y-2">
            <Label htmlFor="confirm">Confirm password</Label>
            <Input
              id="confirm"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="text-sm text-foreground">
            {message}
          </p>
        )}
        <Button
          className="w-full"
          disabled={
            pending ||
            checking ||
            (mode === "reset" && !recovery) ||
            (mode === "forgot" && cooldown > 0)
          }
        >
          {pending && <LoaderCircle className="size-4 animate-spin" />}
          {pending
            ? "Please wait…"
            : factor
              ? "Verify code"
              : mode === "login"
                ? "Sign in"
                : mode === "forgot"
                  ? cooldown > 0
                    ? `Resend in ${cooldown}s`
                    : message
                      ? "Send another reset link"
                      : "Send reset link"
                  : "Update password"}
        </Button>
      </form>
      {mode === "reset" && !checking && !recovery && (
        <Button asChild className="mt-5 w-full" variant="outline">
          <Link to="/admin/forgot-password">Request a new email link</Link>
        </Button>
      )}
      <div className="mt-6 flex flex-wrap gap-3 justify-between text-sm">
        {mode === "login" ? (
          <Link to="/admin/forgot-password" className="text-primary">
            Forgot password?
          </Link>
        ) : (
          <Link to="/admin/login" className="text-primary">
            Back to sign in
          </Link>
        )}
        <Link to="/" className="flex items-center gap-1 text-muted-foreground">
          <ArrowLeft className="size-3" />
          Newsroom
        </Link>
      </div>
    </StaffAuthLayout>
  );
}

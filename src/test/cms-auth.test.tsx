import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AuthForm } from "@/components/cms/auth/AuthForm";
import {
  authFailureMessage,
  forgetPasswordEmail,
  hasPasswordEmail,
  passwordValidation,
  rememberPasswordEmail,
} from "@/lib/cms/auth-recovery";
import { canAssignRole, staffRoles } from "@/lib/cms/permissions";

const calls = vi.hoisted(() => ({
  getUser: vi.fn(),
  reset: vi.fn(),
  update: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  access: vi.fn(),
  navigate: vi.fn(),
  verify: vi.fn(),
  exchange: vi.fn(),
  assurance: vi.fn(),
  challenge: vi.fn(),
  list: vi.fn(),
  claims: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  useNavigate: () => calls.navigate,
}));
vi.mock("@/lib/cms/access.functions", () => ({
  getStaffAccess: calls.access,
  requestStaffRecovery: calls.reset,
}));
vi.mock("@/integrations/supabase/public-client", () => ({
  supabase: {
    auth: {
      getUser: calls.getUser,
      getClaims: calls.claims,
      mfa: {
        getAuthenticatorAssuranceLevel: calls.assurance,
        listFactors: calls.list,
        challengeAndVerify: calls.challenge,
      },
      updateUser: calls.update,
      signInWithPassword: calls.signIn,
      signOut: calls.signOut,
      verifyOtp: calls.verify,
      exchangeCodeForSession: calls.exchange,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

describe("Supabase staff password flows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, "", "/admin/reset-password");
    window.sessionStorage.clear();
    calls.getUser.mockResolvedValue({ data: { user: null }, error: null });
    calls.assurance.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal1" } });
    calls.claims.mockResolvedValue({
      data: { claims: { sub: "staff-id", amr: [{ method: "otp" }] } },
    });
    calls.reset.mockResolvedValue({ error: null });
    calls.update.mockResolvedValue({ error: null });
    calls.access.mockResolvedValue({ role: "editor" });
    calls.navigate.mockResolvedValue(undefined);
    calls.verify.mockResolvedValue({ error: null });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("keeps first administrator setup off the sign-in screen", async () => {
    render(<AuthForm mode="login" />);
    await screen.findByText("Forgot password?");
    expect(screen.queryByText(/first administrator/i)).toBeNull();
  });

  it("Super Admins can invite every supported role", () => {
    expect(staffRoles.filter((role) => canAssignRole("super_admin", null, role, false))).toEqual([
      "super_admin",
      "admin",
      "managing_editor",
      "editor",
      "senior_journalist",
      "journalist",
      "contributor",
    ]);
  });
  it("Admins cannot use invitations to grant administrator privileges", () => {
    expect(staffRoles.filter((role) => canAssignRole("admin", null, role, false))).toEqual([
      "managing_editor",
      "editor",
      "senior_journalist",
      "journalist",
      "contributor",
    ]);
  });
  it("requires matching passwords of at least twelve characters", () => {
    expect(passwordValidation("12345678901", "12345678901")).not.toBeNull();
    expect(passwordValidation("123456789012", "123456789012")).toBeNull();
    expect(passwordValidation("123456789012", "different-password")).not.toBeNull();
  });
  it("expires the non-credential recovery marker after one hour", () => {
    vi.useFakeTimers();
    rememberPasswordEmail();
    expect(hasPasswordEmail()).toBe(true);
    vi.advanceTimersByTime(3600000);
    expect(hasPasswordEmail()).toBe(false);
    forgetPasswordEmail();
    expect(hasPasswordEmail()).toBe(false);
  });
  it("cannot update a password without a verified Auth user", async () => {
    rememberPasswordEmail();
    render(<AuthForm mode="reset" />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Update password" })).toBeDisabled(),
    );
    expect(calls.update).not.toHaveBeenCalled();
  });
  it("accepts a verified recovery session even after Supabase consumed the URL hash", async () => {
    rememberPasswordEmail();
    calls.getUser.mockResolvedValue({ data: { user: { id: "staff-id" } }, error: null });
    render(<AuthForm mode="reset" />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Update password" })).toBeEnabled(),
    );
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "private-password-123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "private-password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    await waitFor(() =>
      expect(calls.update).toHaveBeenCalledWith({ password: "private-password-123" }),
    );
    expect(calls.signOut).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(calls.navigate).toHaveBeenCalledWith({ to: "/admin", replace: true }),
    );
    expect(hasPasswordEmail()).toBe(false);
  });
  it("does not treat a forged recovery type as a verified callback", async () => {
    window.history.replaceState({}, "", "/admin/reset-password?type=recovery");
    calls.getUser.mockResolvedValue({ data: { user: { id: "staff-id" } }, error: null });
    render(<AuthForm mode="reset" />);
    await screen.findByLabelText("Current password");
  });
  it("rejects an invalid token and removes credentials from the address bar", async () => {
    window.history.replaceState({}, "", "/admin/reset-password?token_hash=expired&type=recovery");
    calls.verify.mockResolvedValueOnce({ error: { code: "otp_expired" } });
    calls.getUser.mockResolvedValue({ data: { user: { id: "staff-id" } }, error: null });
    render(<AuthForm mode="reset" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/expired/);
    expect(window.location.search).toBe("");
    expect(screen.getByRole("button", { name: "Update password" })).toBeDisabled();
  });
  it("requires a fresh authenticator challenge when resetting an enrolled staff account", async () => {
    rememberPasswordEmail();
    calls.getUser.mockResolvedValue({ data: { user: { id: "staff-id" } }, error: null });
    calls.assurance.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2" } });
    calls.list.mockResolvedValue({ data: { totp: [{ id: "factor1", status: "verified" }] } });
    calls.challenge.mockResolvedValue({ error: null });
    render(<AuthForm mode="reset" />);
    fireEvent.change(await screen.findByLabelText("Authenticator code"), {
      target: { value: "012345" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));
    await screen.findByLabelText("New password");
    expect(calls.challenge).toHaveBeenCalledWith({ factorId: "factor1", code: "012345" });
    expect(calls.update).not.toHaveBeenCalled();
  });
  it("rejects a stale recovery marker for a password session", async () => {
    rememberPasswordEmail();
    calls.claims.mockResolvedValue({
      data: { claims: { sub: "staff-id", amr: [{ method: "password" }] } },
    });
    calls.getUser.mockResolvedValue({ data: { user: { id: "staff-id" } }, error: null });
    render(<AuthForm mode="reset" />);
    await screen.findByLabelText("Current password");
  });
  it("requires current password for an ordinary signed-in password change", async () => {
    calls.getUser.mockResolvedValue({ data: { user: { id: "staff-id" } }, error: null });
    render(<AuthForm mode="reset" />);
    await screen.findByLabelText("Current password");
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "old-private-password" },
    });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "new-private-password" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "new-private-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    await waitFor(() =>
      expect(calls.update).toHaveBeenCalledWith({
        password: "new-private-password",
        current_password: "old-private-password",
      }),
    );
  });
  it("validates a token-hash invitation through Supabase before enabling changes", async () => {
    window.history.replaceState({}, "", "/admin/reset-password?token_hash=test-token&type=invite");
    calls.getUser.mockResolvedValue({ data: { user: { id: "staff-id" } }, error: null });
    render(<AuthForm mode="reset" />);
    await waitFor(() =>
      expect(calls.verify).toHaveBeenCalledWith({ token_hash: "test-token", type: "invite" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Update password" })).toBeEnabled(),
    );
    expect(window.location.search).toBe("");
  });
  it("rejects an expired callback even if another staff session exists", async () => {
    window.history.replaceState(
      {},
      "",
      "/admin/reset-password#error=access_denied&error_code=otp_expired",
    );
    calls.getUser.mockResolvedValue({ data: { user: { id: "staff-id" } }, error: null });
    render(<AuthForm mode="reset" />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Update password" })).toBeDisabled(),
    );
    expect(calls.update).not.toHaveBeenCalled();
  });
  it("prevents duplicate reset emails during the sixty-second cooldown", async () => {
    vi.useFakeTimers();
    render(<AuthForm mode="forgot" />);
    fireEvent.change(screen.getByLabelText("Staff email"), {
      target: { value: " staff@example.com " },
    });
    await act(async () => {
      fireEvent.submit(
        screen.getByRole("button", { name: "Send reset link" }).closest("form") as HTMLFormElement,
      );
    });
    expect(calls.reset).toHaveBeenCalledTimes(1);
    expect(calls.reset).toHaveBeenCalledWith({ data: { email: "staff@example.com" } });
    expect(screen.getByRole("button", { name: "Resend in 60s" })).toBeDisabled();
    await act(async () => {
      vi.advanceTimersByTime(60000);
    });
    // The first countdown tick schedules subsequent ticks on the next render.
    expect(calls.reset).toHaveBeenCalledTimes(1);
  });
  it("maps provider rate limits and duplicate accounts without exposing provider internals", () => {
    expect(authFailureMessage({ status: 429 })).toContain("Wait");
    expect(authFailureMessage({ code: "email_exists" })).toContain("password reset");
  });
});

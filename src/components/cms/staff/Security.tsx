import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/public-client";
import { Button } from "@/components/ui/button";
import { useWorkspacePreference } from "@/hooks/useWorkspacePreference";
import { toast } from "sonner";
export function Security() {
  const [pending, setPending] = useState(false);
  const [setup, setSetup] = useState<{ id: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [lang, setLang] = useWorkspacePreference("language", ["hi", "en"], "hi");
  const [notify, setNotify] = useWorkspacePreference("mail", ["on", "off"], "off");
  const cache = useQueryClient();
  const factors = useQuery({
    queryKey: ["mfa"],
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      return data.totp.filter((f) => f.status === "verified").map((f) => f.id);
    },
  });
  async function verify(action: "start" | "cancel" | "verify") {
    setPending(true);
    try {
      if (action === "start") {
        const { data, error } = await supabase.auth.mfa.enroll({
          factorType: "totp",
          issuer: "Hindustan Janmat",
          friendlyName: "HJ " + Date.now(),
        });
        if (error) throw error;
        setSetup({ id: data.id, qr: data.totp.qr_code });
      } else if (setup) {
        const { error } =
          action === "cancel"
            ? await supabase.auth.mfa.unenroll({ factorId: setup.id })
            : await supabase.auth.mfa.challengeAndVerify({ factorId: setup.id, code });
        if (error) throw error;
        setSetup(null);
        setCode("");
        if (action === "verify") toast.success("Authenticator verified.");
        await cache.invalidateQueries({ queryKey: ["mfa"] });
      }
    } catch {
      toast.error("Authenticator operation failed. Check your code and try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="cms-panel mt-5 p-5 hj-form">
      <h2 className="font-bold">Security & preferences</h2>
      {factors.isPending ? (
        "Checking factors…"
      ) : factors.error ? (
        "Authenticator unavailable"
      ) : factors.data.length ? (
        "Two-step sign-in is active."
      ) : setup ? (
        <>
          <p>Scan with your authenticator, then enter its six-digit code.</p>
          <img src={setup.qr} alt="Authenticator setup QR" className="size-48" />
          <input
            aria-label="Verification code"
            autoComplete="one-time-code"
            value={code}
            inputMode="numeric"
            onChange={(e) => setCode(e.target.value)}
          />
          <Button disabled={pending || !/^\d{6}$/.test(code)} onClick={() => verify("verify")}>
            Verify
          </Button>
          <Button variant="ghost" disabled={pending} onClick={() => verify("cancel")}>
            Cancel
          </Button>
        </>
      ) : (
        <Button className="justify-self-start" disabled={pending} onClick={() => verify("start")}>
          Set up authenticator
        </Button>
      )}
      <label>
        Preferred writing and notification language
        <select value={lang} onChange={(e) => setLang(e.target.value as typeof lang)}>
          <option value="hi">हिन्दी</option>
          <option value="en">English</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={notify === "on"}
          onChange={() => setNotify(notify === "off" ? "on" : "off")}
        />{" "}
        Email me editorial notifications when delivery is enabled
      </label>
    </div>
  );
}

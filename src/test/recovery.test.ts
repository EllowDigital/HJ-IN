import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { sendRecovery } from "@/lib/cms/recovery.server";

const url = "https://test.example.invalid",
  email = "desk@example.invalid",
  id = "4acf7241-72e2-4756-b2eb-7bd4a0ed23e9";
const hash = "recovery_" + "a".repeat(32);
function setup({ active = true, allowed = true, wrong = false, provider = 200 } = {}) {
  const messages: Request[] = [];
  const endpoints: string[] = [];
  const fixture = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init),
      target = new URL(req.url),
      path = target.pathname;
    endpoints.push(path);
    if (target.origin === "https://api.resend.com" && path === "/emails") {
      messages.push(req);
      if (provider === 403 || (messages.length === 1 && provider !== 200))
        return Response.json({ message: "unavailable" }, { status: provider });
      return Response.json({ id: "receipt" });
    }
    if (target.origin !== url) throw new Error("Unexpected network request");
    if (path === "/rest/v1/rpc/allow_public_request") return Response.json(allowed);
    if (path === "/rest/v1/profiles" && target.searchParams.get("is_active") === "eq.true")
      return Response.json(active ? [{ id }] : []);
    if (path === "/rest/v1/user_roles") return Response.json([{ role: "editor" }]);
    if (path === "/auth/v1/admin/generate_link") {
      const input = await req.json();
      if (input.type !== "recovery" || input.email !== email)
        throw new Error("Invalid recovery request");
      return Response.json({
        id: wrong ? "another-user" : id,
        email,
        hashed_token: hash,
        verification_type: "recovery",
        user_metadata: { language: "hi" },
      });
    }
    throw new Error("Unrecognized path");
  };
  vi.stubGlobal("fetch", fixture);
  const client = createClient<Database>(url, "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return { client, messages, endpoints };
}
beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "test-only");
  vi.stubEnv("SUPABASE_URL", url);
  vi.stubEnv("NEWSROOM_V2", "false");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe("Supabase recovery with Resend only", () => {
  it("generates a private link, sends a branded email and never invokes Supabase default mail", async () => {
    const { client, messages, endpoints } = setup();
    expect(await sendRecovery(client, email, id)).toBe("accepted");
    expect(endpoints).not.toContain("/auth/v1/recover");
    expect(messages).toHaveLength(1);
    const payload = await messages[0]!.json();
    expect(payload.to).toEqual([email]);
    expect(payload.html).toContain('lang="hi"');
    const link = new URL(
      payload.text.split("\n").find((s: string) => s.includes("/auth/v1/verify")),
    );
    expect(link.origin).toBe(url);
    expect(link.searchParams.get("token")).toBe(hash);
    expect(link.searchParams.get("type")).toBe("recovery");
    expect(link.searchParams.get("redirect_to")).toBe(
      "https://hindustanjanmat.com/admin/reset-password",
    );
  });
  it("reuses the same request and link after transient rejection", async () => {
    const { client, messages, endpoints } = setup({ provider: 503 });
    expect(await sendRecovery(client, email)).toBe("accepted");
    expect(endpoints.filter((p) => p.includes("generate_link"))).toHaveLength(1);
    expect(messages).toHaveLength(2);
    expect(messages[0]!.headers.get("Idempotency-Key")).toMatch(/^hj\//);
    expect(messages[0]!.headers.get("Idempotency-Key")).toBe(
      messages[1]!.headers.get("Idempotency-Key"),
    );
    expect(await messages[0]!.text()).toEqual(await messages[1]!.text());
  });
  it("refuses provider fallback and mismatched or inactive accounts", async () => {
    const denied = setup({ provider: 403 });
    await expect(sendRecovery(denied.client, email)).rejects.toThrow(/unavailable/);
    expect(denied.messages).toHaveLength(1);
    const wrong = setup({ wrong: true });
    await expect(sendRecovery(wrong.client, email)).rejects.toThrow(/unavailable/);
    expect(wrong.messages).toHaveLength(0);
    const inactive = setup({ active: false });
    expect(await sendRecovery(inactive.client, email)).toBe("skipped");
    const limited = setup({ allowed: false });
    expect(await sendRecovery(limited.client, email)).toBe("limited");
    expect(limited.endpoints).toHaveLength(1);
    vi.stubEnv("RESEND_API_KEY", "");
    await expect(sendRecovery(limited.client, email)).rejects.toThrow(/unavailable/);
  });
});

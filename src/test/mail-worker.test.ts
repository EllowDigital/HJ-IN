import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { mailWorker, webhook } from "@/lib/cms/mail.server";
import { createHmac } from "node:crypto";

const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: db }));
const token = "test-only".repeat(5);
const whsec = "whsec_" + Buffer.from(token).toString("base64");
const id = "00000000-0000-4000-8000-000000000099";
const envelope = {
  job: { id, attempts: 1, recipient: "reader@example.invalid", subscriber: id, cycle: id },
  message: {
    kind: "weekly",
    lang: "en",
    subject: "Weekly headlines",
    content: {
      articles: [],
      body: JSON.stringify({
        type: "doc",
        content: [{ type: "text", text: "News for {{email}}" }],
      }),
      to: [],
      cc: [],
      bcc: [],
      template: null,
      category: null,
      signature: "Hindustan Janmat",
    },
  },
};
const run = () =>
  mailWorker(
    new Request("https://example.invalid/api/mail-worker", {
      method: "POST",
      headers: { authorization: "Bearer " + token },
    }),
  );
describe("Server mail transport using a local test double", () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries({
      NEWSROOM_V2: "true",
      MAIL_ENABLED: "true",
      NEWSLETTERS_ENABLED: "true",
      RESEND_API_KEY: "test-key",
      MAIL_FROM: "test@example.invalid",
      MAIL_JOB_TOKEN: token,
      MAIL_LINK_SECRET: "x".repeat(40),
      RESEND_WEBHOOK_SECRET: whsec,
    }))
      vi.stubEnv(key, value);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });
  it.each([
    [200, "sent"],
    [429, "pending"],
    [422, "failed"],
  ] as const)("maps HTTP %i to %s without assuming delivery", async (code, status) => {
    const chain = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ error: null }),
    };
    db.from.mockReturnValue(chain);
    db.rpc
      .mockResolvedValueOnce({ data: envelope, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const transport = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: "local-receipt" }), { status: code }));
    vi.stubGlobal("fetch", transport);
    const response = await run();
    expect(await response.json()).toEqual({ attempted: 1, accepted: code === 200 ? 1 : 0 });
    expect(transport).toHaveBeenCalledTimes(1);
    const options = transport.mock.calls[0]![1] as RequestInit;
    expect(new Headers(options.headers).get("Idempotency-Key")).toBe("hj/" + id);
    const message = JSON.parse(String(options.body));
    expect(message.to).toEqual(["reader@example.invalid"]);
    expect(message.headers["List-Unsubscribe"]).toContain("unsubscribe.");
    expect(message.html).toContain("News for reader@example.invalid");
    expect(chain.update).toHaveBeenCalledWith(expect.objectContaining({ status }));
    expect(chain.eq).toHaveBeenCalledWith("attempts", 1);
  });
  it("requires independent link and worker credentials", async () => {
    vi.stubEnv("MAIL_LINK_SECRET", token);
    expect((await run()).status).toBe(401);
    expect(db.rpc).not.toHaveBeenCalled();
  });
  function queueTest(message: unknown) {
    const chain = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ error: null }),
      maybeSingle: vi.fn(),
    };
    db.from.mockReturnValue(chain);
    db.rpc
      .mockResolvedValueOnce({ data: { job: envelope.job, message } })
      .mockResolvedValueOnce({ data: null });
    const transport = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: "test-only-receipt" })));
    vi.stubGlobal("fetch", transport);
    return { chain, transport };
  }
  it("defers paused newsletters without charging for a send attempt", async () => {
    vi.stubEnv("NEWSLETTERS_ENABLED", "false");
    const { chain, transport } = queueTest(envelope.message);
    expect((await run()).status).toBe(200);
    expect(transport).not.toHaveBeenCalled();
    expect(chain.update).toHaveBeenCalledWith(
      expect.objectContaining({ attempts: 0, status: "pending", started_at: null }),
    );
  });
  it.each([true, false])(
    "rechecks the staff address and localizes the approved story alert (match %s)",
    async (same) => {
      const { chain, transport } = queueTest({
        kind: "notification",
        actor: id,
        subject: "Hindustan Janmat · approve",
        lang: "en",
        content: { text: "approve · #1034", story: id },
      });
      const address = same ? envelope.job.recipient : "other@example.invalid";
      chain.maybeSingle.mockResolvedValueOnce({ data: { value: "hi" } });
      chain.maybeSingle.mockResolvedValueOnce({ data: { email: address } });
      expect((await run()).status).toBe(200);
      if (!same) {
        expect(transport).not.toHaveBeenCalled();
        expect(chain.update).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
        return;
      }
      const sent = JSON.parse(transport.mock.calls[0]![1].body);
      expect(sent.subject).toContain("लेख स्वीकृत");
      expect(sent.html).toContain("लेख स्वीकृत · #1034");
      expect(sent.html).toContain("/admin/desk?story=" + id);
      expect(sent.headers).toBeUndefined();
    },
  );
  it("rejects a missing worker credential even while delivery is enabled", async () => {
    const response = await mailWorker(
      new Request("https://example.invalid/api/mail-worker", { method: "POST" }),
    );
    expect(response.status).toBe(401);
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it("processes only verified events with normalized envelope recipients", async () => {
    const stamp = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({
      type: "email.bounced",
      data: { email_id: "local-receipt", to: ["X@example.invalid"] },
    });
    const mac = createHmac("sha256", token)
      .update(["event", stamp, body].join("."))
      .digest("base64");
    const event = (raw: string) =>
      new Request("https://example.invalid/api/resend", {
        method: "POST",
        headers: { "svix-id": "event", "svix-timestamp": stamp, "svix-signature": "v1," + mac },
        body: raw,
      });
    expect((await webhook(event(body + " "))).status).toBe(401);
    expect(db.rpc).not.toHaveBeenCalled();
    db.rpc.mockResolvedValue({ data: true, error: null });
    expect((await webhook(event(body))).status).toBe(204);
    expect(db.rpc).toHaveBeenCalledWith("hj_delivery_event", {
      _provider: "local-receipt",
      _id: "event",
      _event: "email.bounced",
      _to: ["x@example.invalid"],
    });
  });
});

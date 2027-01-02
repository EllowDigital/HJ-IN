import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { rights, staffRoles } from "@/lib/cms/permissions";
import { systemHealth, saveChoice, editorFeedback } from "@/lib/cms/desk.functions";
import { findBylines } from "@/lib/cms/articles.functions";
import {
  consentHistory,
  subscriberList,
  exportSubscriberBatch,
  suppressedAddresses,
  mailbox,
  mailHealth,
  deliveryAction,
  scheduleMail,
  writeMail,
  mailOperation,
} from "@/lib/cms/mail.functions";
import { authorContributions } from "@/lib/cms/people.functions";
const service = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware() {
      return this;
    },
    validator() {
      return this;
    },
    handler: (fn: unknown) => fn,
  }),
}));
vi.mock("@tanstack/react-start/server", () => ({ setResponseHeader: vi.fn() }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/cms/desk.server", async (original) => ({
  ...(await original<typeof import("@/lib/cms/desk.server")>()),
  service,
}));
const userId = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
function session(role: string, active = true) {
  const from = vi.fn((table: string) => ({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: table === "profiles" ? { is_active: active, id: userId } : { role },
    }),
    single: vi.fn().mockResolvedValue({ error: { message: "No assignment" } }),
  }));
  return { userId, supabase: { from } };
}
// Exercise the server handler with a simulated, already authenticated middleware context.
function invoke(handler: unknown, context: ReturnType<typeof session>, data: unknown = {}) {
  return (
    handler as (arg: { context: ReturnType<typeof session>; data: unknown }) => Promise<unknown>
  )({ context, data });
}
beforeEach(() => {
  vi.stubEnv("NEWSROOM_V2", "true");
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});
describe("Newsroom authorization boundaries", () => {
  it("keeps the seven role defaults in sync with the database release", () => {
    const sql = readFileSync("docs/releases/02_access.sql", "utf8");
    const match = sql.match(/'(\{[^']+\})'::jsonb defaults/);
    expect(match).toBeTruthy();
    expect(JSON.parse(match![1]!)).toEqual(rights);
  });
  it.each(staffRoles.filter((role) => role !== "super_admin"))(
    "denies %s the developer-only health report before privileged reads",
    async (role) => {
      await expect(invoke(systemHealth, session(role))).rejects.toThrow(
        "Developer access required",
      );
      expect(service).not.toHaveBeenCalled();
    },
  );
  it.each([
    ["journalist", true],
    ["editor", true],
    ["managing_editor", true],
    ["contributor", true],
    ["admin", false],
    ["super_admin", false],
  ] as const)(
    "blocks unprivileged or inactive %s accounts from byline and mailing administration",
    async (role, active) => {
      const context = session(role, active);
      for (const handler of [
        findBylines,
        subscriberList,
        exportSubscriberBatch,
        suppressedAddresses,
        consentHistory,
        mailbox,
        mailHealth,
        deliveryAction,
        scheduleMail,
        writeMail,
        mailOperation,
      ]) {
        await expect(invoke(handler, context, { q: "", page: 0 })).rejects.toThrow("permission");
      }
      expect(service).not.toHaveBeenCalled();
    },
  );
  it("exports the admin's filtered subscriber batch only after recording a receipt without addresses", async () => {
    const row = {
      id: other,
      email: "reader@example.org",
      status: "active",
      lang: "hi",
      categories: [userId],
    };
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      ilike: vi.fn().mockReturnThis(),
      contains: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [{ ...row, created_at: "private" }], count: 1 }),
    };
    const insert = vi.fn().mockResolvedValue({ error: null });
    service.mockResolvedValue({
      from: (table: string) => (table === "hj_subscribers" ? query : { insert }),
    });
    const request = { q: "reader", filter: "active", lang: "hi", category: userId, after: userId };
    await expect(invoke(exportSubscriberBatch, session("admin"), request)).resolves.toEqual({
      rows: [row],
      remaining: 1,
    });
    expect(query.ilike).toHaveBeenCalledWith("email", "%reader%");
    expect(query.eq).toHaveBeenCalledWith("status", "active");
    expect(query.eq).toHaveBeenCalledWith("lang", "hi");
    expect(query.contains).toHaveBeenCalledWith("categories", [userId]);
    expect(query.gt).toHaveBeenCalledWith("id", userId);
    expect(query.order).toHaveBeenCalledWith("id");
    expect(query.limit).toHaveBeenCalledWith(500);
    expect(insert).toHaveBeenCalledWith({
      actor: userId,
      kind: "subscriber_export_batch",
      details: { rows: "1", continuation: true },
    });
    insert.mockResolvedValueOnce({ error: { code: "denied" } });
    await expect(invoke(exportSubscriberBatch, session("super_admin"), request)).rejects.toThrow(
      "record subscriber export",
    );
  });
  it("rejects a preference write made after the signed-in account changes", async () => {
    await expect(
      invoke(saveChoice, session("admin"), {
        owner: other,
        page: "/admin",
        choice: "theme",
        value: "navy",
      }),
    ).rejects.toThrow("session changed");
    expect(service).not.toHaveBeenCalled();
  });
  it("does not read private feedback when RLS hides an assignment", async () => {
    await expect(invoke(editorFeedback, session("editor"), { id: other, page: 0 })).rejects.toThrow(
      "assignment",
    );
    expect(service).not.toHaveBeenCalled();
  });
  it("requires a linked account before loading an author's non-public credits", async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null }),
    };
    const from = vi.fn(() => chain);
    service.mockResolvedValue({ from });
    await expect(
      invoke(authorContributions, session("journalist"), { id: other, page: 0 }),
    ).rejects.toThrow("history unavailable");
    expect(chain.eq).toHaveBeenCalledWith("profile_id", userId);
    expect(from).toHaveBeenCalledTimes(1);
  });
});

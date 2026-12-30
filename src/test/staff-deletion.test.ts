import { beforeEach, describe, it, expect, vi } from "vitest";
import { deleteStaff } from "@/lib/cms/staff.functions";

const api = vi.hoisted(() => ({
  check: vi.fn(),
  from: vi.fn(),
  remove: vi.fn(),
  match: vi.fn(),
  result: vi.fn(),
  actor: "29c00cec-9d61-47a2-94e9-ccfb903ed84d",
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware() {
      return this;
    },
    handler: vi.fn(),
    validator(schema: { parse: (input: unknown) => unknown }) {
      return {
        handler:
          (fn: (args: unknown) => unknown) =>
          async ({ data }: { data: unknown }) =>
            fn({ data: schema.parse(data), context: { userId: api.actor, supabase: {} } }),
      };
    },
  }),
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/cms/staff.server", () => ({ requireStaff: api.check }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: api.from } }));
const data = {
  id: "c813bb08-f411-4254-b746-4fb117141850",
  role: "editor" as const,
  assignment: "df421cf2-914f-449b-9625-0b837aa1baa2",
  version: "2026-08-01T01:02:03.456789+00:00",
};

describe("Staff deletion handler", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.check.mockResolvedValue("admin");
    const op = {
      delete: api.remove.mockReturnThis(),
      eq: api.match.mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      maybeSingle: api.result,
    };
    api.from.mockReturnValue(op);
  });
  it("deletes just the confirmed role after live administrator authorization", async () => {
    api.result.mockResolvedValue({ data: { id: data.assignment }, error: null });
    await expect(deleteStaff({ data })).resolves.toEqual({ ok: true });
    expect(api.check).toHaveBeenCalledWith({}, api.actor, true);
    expect(api.from).toHaveBeenCalledExactlyOnceWith("user_roles");
    expect(api.remove).toHaveBeenCalledOnce();
    expect(api.match.mock.calls).toEqual([
      ["user_id", data.id],
      ["id", data.assignment],
      ["role", data.role],
      ["updated_at", data.version],
    ]);
  });
  it("fails closed for expired sessions, forged roles, self-deletion and missing IDs", async () => {
    api.check.mockRejectedValueOnce(new Error("Staff access denied."));
    await expect(deleteStaff({ data })).rejects.toThrow("denied");
    await expect(deleteStaff({ data: { ...data, role: "admin" } })).rejects.toThrow("protected");
    await expect(deleteStaff({ data: { ...data, id: api.actor } })).rejects.toThrow("protected");
    await expect(deleteStaff({ data: { ...data, assignment: "" } })).rejects.toThrow();
    expect(api.from).not.toHaveBeenCalled();
  });
  it("cannot report success if a concurrent change invalidates the confirmation", async () => {
    api.result.mockResolvedValue({ data: null, error: null });
    await expect(deleteStaff({ data })).rejects.toThrow("Refresh the list");
  });
});

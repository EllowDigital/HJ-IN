import { beforeEach, describe, it, expect, vi } from "vitest";
import { deleteStaff } from "@/lib/cms/staff.functions";

const api = vi.hoisted(() => ({
  check: vi.fn(),
  owner: vi.fn(),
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
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: api.result,
    from: () => ({ select: () => ({ eq: () => ({ single: api.owner }) }) }),
  },
}));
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
    api.owner.mockResolvedValue({ data: { completed_user_id: "owner" } });
  });
  it("rejects an ownership mismatch before the privileged operation", async () => {
    api.owner.mockResolvedValue({ data: { completed_user_id: data.id } });
    await expect(deleteStaff({ data })).rejects.toThrow("protected");
    expect(api.result).not.toHaveBeenCalled();
  });
  it("deletes just the confirmed role after live administrator authorization", async () => {
    api.result.mockResolvedValue({ data: { id: data.assignment }, error: null });
    await expect(deleteStaff({ data })).resolves.toEqual({ ok: true });
    expect(api.check).toHaveBeenCalledWith({}, api.actor, true);
    expect(api.result).toHaveBeenCalledExactlyOnceWith("hj_staff_action", {
      _actor: api.actor,
      _target: data.id,
      _assignment: data.assignment,
      _version: data.version,
      _role: data.role,
      _active: false,
      _action: "remove",
    });
  });
  it("fails closed for expired sessions, forged roles, self-deletion and missing IDs", async () => {
    api.check.mockRejectedValueOnce(new Error("Staff access denied."));
    await expect(deleteStaff({ data })).rejects.toThrow("denied");
    await expect(deleteStaff({ data: { ...data, role: "admin" } })).rejects.toThrow("protected");
    await expect(deleteStaff({ data: { ...data, id: api.actor } })).rejects.toThrow("protected");
    await expect(deleteStaff({ data: { ...data, assignment: "" } })).rejects.toThrow();
    expect(api.result).not.toHaveBeenCalled();
  });
  it("cannot report success if a concurrent change invalidates the confirmation", async () => {
    api.result.mockResolvedValue({ data: null, error: { code: "40001" } });
    await expect(deleteStaff({ data })).rejects.toThrow("Refresh the list");
  });
});

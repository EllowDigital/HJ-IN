import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { clearAuditHistory } from "@/lib/cms/logs.server";

function staffClient(role: string, active = true) {
  return {
    from: (table: string) => ({
      select: () => ({
        count: table === "audit_logs" ? 5 : null,
        eq: () => ({
          maybeSingle: async () => ({
            data: table === "profiles" ? { id: "staff", is_active: active } : { role },
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient<Database>;
}

describe("Audit cleanup", () => {
  for (const role of ["journalist", "editor", "admin"]) {
    it(`rejects ${role} before privileged access`, async () => {
      const getAdmin = vi.fn();
      await expect(clearAuditHistory(staffClient(role), "staff", 5, getAdmin)).rejects.toThrow(
        "permission",
      );
      expect(getAdmin).not.toHaveBeenCalled();
    });
  }
  it("rejects inactive administrators", async () => {
    const getAdmin = vi.fn();
    await expect(
      clearAuditHistory(staffClient("super_admin", false), "staff", 5, getAdmin),
    ).rejects.toThrow("permission");
    expect(getAdmin).not.toHaveBeenCalled();
  });
  it("rejects a stale confirmation before privileged access", async () => {
    const getAdmin = vi.fn();
    await expect(
      clearAuditHistory(staffClient("super_admin"), "staff", 2, getAdmin),
    ).rejects.toThrow("Activity changed");
    expect(getAdmin).not.toHaveBeenCalled();
  });
  it("lets an active Super Admin invoke the atomic cleanup", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 5, error: null });
    expect(
      await clearAuditHistory(
        staffClient("super_admin"),
        "staff",
        5,
        async () => ({ rpc }) as unknown as SupabaseClient<Database>,
      ),
    ).toEqual({ deleted: 5 });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("hj_clear_audit", { _actor: "staff" });
  });
});

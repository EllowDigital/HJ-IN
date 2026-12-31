import { control } from "./control.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireStaff } from "./staff.server";

export async function auditCount(client: SupabaseClient<Database>) {
  const { count, error } = await client
    .from("audit_logs")
    .select("id", { count: "exact", head: true });
  if (error || count === null) throw new Error("Log count unavailable.");
  return count;
}

/** Authorization happens before privileged access; only audit history is eligible. */
export async function clearAuditHistory(
  client: SupabaseClient<Database>,
  userId: string,
  expectedCount: number,
  getAdmin: () => Promise<SupabaseClient<Database>>,
) {
  if ((await requireStaff(client, userId, true)) !== "super_admin")
    throw new Error("Super Admin permission required.");
  if (expectedCount < 1 || (await auditCount(client)) !== expectedCount)
    throw new Error("Activity changed. Review the updated log count before clearing.");
  const { data, error } = await control(await getAdmin(), "hj_clear_audit", { _actor: userId });
  if (error || typeof data !== "number")
    throw new Error("Logs could not be cleared. Please try again.");
  return { deleted: data };
}

import { control } from "./control.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireStaff } from "./staff.server";

/** Authorization happens before privileged access; only audit history is eligible. */
export async function clearAuditHistory(
  client: SupabaseClient<Database>,
  userId: string,
  getAdmin: () => Promise<SupabaseClient<Database>>,
) {
  if ((await requireStaff(client, userId, true)) !== "super_admin")
    throw new Error("Super Admin permission required.");
  const { data, error } = await control(await getAdmin(), "hj_clear_audit", { _actor: userId });
  if (error || typeof data !== "number")
    throw new Error("Logs could not be cleared. Please try again.");
  return { deleted: data };
}

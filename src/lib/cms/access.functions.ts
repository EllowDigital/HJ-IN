import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { profileColumns, withPhotos, type StaffProfile } from "./profiles.server";
import { staffRoles, type StaffRole } from "./permissions";

export const getStaffAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    setResponseHeader("Cache-Control", "no-store");
    const [{ data: profile, error }, { data: assignment }] = await Promise.all([
      context.supabase
        .from("profiles")
        .select(profileColumns)
        .eq("id", context.userId)
        .returns<StaffProfile[]>()
        .maybeSingle(),
      context.supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", context.userId)
        .maybeSingle(),
    ]);
    if (error || !profile?.is_active || !assignment || !staffRoles.includes(assignment.role))
      throw new Error(
        "Your account does not have active staff access. Contact the publication administrator.",
      );
    return {
      profile: (await withPhotos(context.supabase, [profile]))[0]!,
      role: assignment.role as StaffRole,
    };
  });

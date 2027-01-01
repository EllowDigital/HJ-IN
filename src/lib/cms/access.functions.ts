import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { profileColumns, withPhotos, type StaffProfile } from "./profiles.server";
import { service, newsroomEnabled, deskAccess, effective } from "./desk.server";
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
    const session = context.claims["session_id"];
    if (newsroomEnabled() && typeof session === "string" && /^[a-f0-9-]{36}$/i.test(session)) {
      const { error: loginError } = await (
        await service()
      ).rpc("hj_login" as never, { _actor: context.userId, _session: session } as never);
      if (loginError) throw new Error("Unable to verify newsroom session.");
    }
    return {
      newsroom: newsroomEnabled(),
      ...(newsroomEnabled()
        ? await deskAccess(context.supabase, assignment.role, context.userId)
        : { permissions: effective(assignment.role, []), choices: [], unread: 0 }),
      profile: (await withPhotos(context.supabase, [profile]))[0]!,
      role: assignment.role as StaffRole,
    };
  });

export const requestStaffRecovery = createServerFn({ method: "POST" })
  .validator(z.object({ email: z.string().trim().email().max(254) }).strict())
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { recoveryConfiguration, recoverySlot, sendRecovery } = await import("./recovery.server");
    recoveryConfiguration();
    const { publicRequestSlot } = await import("@/lib/public-submissions.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!(await recoverySlot(supabaseAdmin, await publicRequestSlot("recovery-ip:"))))
      throw new Error("Too many requests. Wait before trying again.");
    // Never disclose account existence, delivery ids, credentials or provider diagnostics.
    try {
      await sendRecovery(supabaseAdmin, data.email);
    } catch {
      console.error("Staff password recovery could not be submitted to Resend.");
    }
    return { received: true };
  });

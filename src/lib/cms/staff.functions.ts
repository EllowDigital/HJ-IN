import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import { canAssignRole, canDeleteStaff } from "./permissions";
import { authFailureMessage } from "./auth-recovery";
import { privatePasswordDestination } from "./bootstrap";
const role = z.enum(["journalist", "editor", "admin", "super_admin"]);
export const staffList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireStaff(context.supabase, context.userId, true);
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    // Page the same set of IDs on both sides. Independent limits could mislabel
    // a member as unassigned and expose a misleading "grant access" control.
    async function page(offset: number) {
      const { data: profiles, error } = await context.supabase
        .from("profiles")
        .select("id,email,full_name,is_active")
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + 99);
      if (error) throw new Error("Staff could not be loaded.");
      if (!profiles.length) return { count: 0, rows: [] };
      const roles = await context.supabase
        .from("user_roles")
        .select("id,user_id,role,updated_at")
        .in(
          "user_id",
          profiles.map((p) => p.id),
        );
      if (roles.error) throw new Error("Staff could not be loaded.");
      const memberships = new Map(roles.data.map((row) => [row.user_id, row]));
      const rows = profiles.flatMap((p) => {
        const record = memberships.get(p.id);
        if (!record && actor !== "super_admin") return [];
        return [
          {
            ...p,
            role: record?.role ?? null,
            assignment: record?.id ?? null,
            version: record?.updated_at ?? null,
          },
        ];
      });
      return { count: profiles.length, rows };
    }
    const members = new Map<string, Awaited<ReturnType<typeof page>>["rows"][number]>();
    for (let offset = 0; ; offset += 100) {
      const result = await page(offset);
      for (const row of result.rows) members.set(row.id, row);
      if (result.count < 100) break;
    }
    return [...members.values()];
  });
/** Delete only the workspace assignment. The profile owns historical editorial records. */
export const deleteStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: z.string().uuid(),
      assignment: z.string().uuid(),
      version: z.string().datetime({ offset: true }),
      role,
    }),
  )
  .handler(async ({ data, context }) => {
    const actor = await requireStaff(context.supabase, context.userId, true);
    if (!canDeleteStaff(actor, data.role, context.userId === data.id))
      throw new Error("This staff account is protected.");
    // Match the complete, immutable confirmation target in a single conditional DELETE.
    // Switching IDs or submitting an older/lower role cannot delete another assignment.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: removed, error } = await supabaseAdmin
      .from("user_roles")
      .delete()
      .eq("user_id", data.id)
      .eq("id", data.assignment)
      .eq("role", data.role)
      .eq("updated_at", data.version)
      .select("id")
      .maybeSingle();
    if (error || !removed)
      throw new Error(
        "Staff access changed or could not be removed. Refresh the list and try again.",
      );
    return { ok: true };
  });
export const changeStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid(), role, active: z.boolean() }))
  .handler(async ({ context, data }) => {
    const actor = await requireStaff(context.supabase, context.userId, true);
    const { data: target, error: targetError } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.id)
      .maybeSingle();
    if (
      targetError ||
      (!target && actor !== "super_admin") ||
      !canAssignRole(actor, target?.role ?? null, data.role, data.id === context.userId)
    )
      throw new Error("You cannot assign this role.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.rpc("manage_staff_access", {
      _actor: context.userId,
      _target: data.id,
      _role: data.role,
      _active: data.active,
    });
    if (error)
      throw new Error("Access could not be changed. The last active Super Admin must remain.");
    return { ok: true };
  });
export const inviteStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      email: z.string().trim().email().max(254),
      name: z.string().trim().min(1).max(200),
      role,
      redirect: z.string().url(),
    }),
  )
  .handler(async ({ context, data }) => {
    const actor = await requireStaff(context.supabase, context.userId, true);
    if (!canAssignRole(actor, null, data.role, false))
      throw new Error("This role cannot be assigned.");
    const { getRequest } = await import("@tanstack/react-start/server");
    const request = getRequest();
    if (
      new URL(data.redirect).origin !== new URL(request.url).origin ||
      new URL(data.redirect).pathname !== "/admin/reset-password"
    )
      throw new Error("Invalid invitation destination.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: invited, error } = await supabaseAdmin.auth.admin.inviteUserByEmail(data.email, {
      redirectTo: data.redirect,
    });
    if (error || !invited.user)
      throw new Error(
        error
          ? authFailureMessage(error)
          : "Invitation could not be sent. Check Supabase email settings.",
      );
    const { data: savedProfile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .update({ full_name: data.name })
      .eq("id", invited.user.id)
      .select("id")
      .maybeSingle();
    if (profileError || !savedProfile)
      throw new Error(
        "Invitation sent, but the staff profile was not saved. An administrator must finish account setup before sending again.",
      );
    const { error: accessError } = await supabaseAdmin.rpc("manage_staff_access", {
      _actor: context.userId,
      _target: invited.user.id,
      _role: data.role,
      _active: true,
    });
    if (accessError)
      throw new Error("Account created without staff access. An administrator must assign access.");
    return { ok: true };
  });
export const sendStaffPasswordReset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    const actor = await requireStaff(context.supabase, context.userId, true);
    const [profile, assignment] = await Promise.all([
      context.supabase.from("profiles").select("email,is_active").eq("id", data.id).maybeSingle(),
      context.supabase.from("user_roles").select("role").eq("user_id", data.id).maybeSingle(),
    ]);
    if (
      profile.error ||
      assignment.error ||
      !profile.data?.is_active ||
      !profile.data.email ||
      !assignment.data ||
      !(
        data.id === context.userId ||
        canAssignRole(actor, assignment.data.role, assignment.data.role, false)
      )
    )
      throw new Error("You cannot send a password reset for this account.");
    const { getRequest, setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "no-store");
    const { error } = await context.supabase.auth.resetPasswordForEmail(profile.data.email, {
      redirectTo: privatePasswordDestination(new URL(getRequest().url).origin),
    });
    if (error) throw new Error(authFailureMessage(error));
    return { ok: true };
  });
export const updateProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ name: z.string().min(1).max(200) }))
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId);
    const { error } = await context.supabase
      .from("profiles")
      .update({ full_name: data.name })
      .eq("id", context.userId);
    if (error) throw new Error("Profile could not be saved.");
    return { ok: true };
  });

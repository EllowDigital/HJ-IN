import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { control } from "./control.server";
import {
  ensureSuperAdminSlot,
  withPhotos,
  profileColumns,
  type StaffProfile,
} from "./profiles.server";
import { requireStaff } from "./staff.server";
import { canAssignRole, canDeleteStaff } from "./permissions";
import { authFailureMessage } from "./auth-recovery";
import { privatePasswordDestination } from "./bootstrap";
import { SITE_ORIGIN } from "@/lib/site-url";
import { staffRoles, legacyRoles, optionalRights, type StaffRole } from "./permissions";
import {
  newsroomEnabled,
  developer,
  protectOwner,
  deskDb,
  service,
  effective,
} from "./desk.server";
const role = z.enum(staffRoles as [StaffRole, ...StaffRole[]]);
function validateRole(value: StaffRole) {
  if (!newsroomEnabled() && !legacyRoles.includes(value))
    throw new Error("Enable the newsroom release first.");
}

export const staffList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireStaff(context.supabase, context.userId, true);
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    const owner = await developer();
    // Page the same set of IDs on both sides. Independent limits could mislabel
    // a member as unassigned and expose a misleading "grant access" control.
    async function page(offset: number) {
      const { data: profiles, error } = await context.supabase
        .from("profiles")
        .select(profileColumns)
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + 99)
        .returns<StaffProfile[]>();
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
      const overrides = new Map<string, Parameters<typeof effective>[1]>();
      if (newsroomEnabled()) {
        const { data, error } = await deskDb(await service())
          .from("hj_permissions")
          .select("*")
          .in(
            "user_id",
            profiles.map((p) => p.id),
          );
        if (error) throw new Error("Permissions unavailable.");
        for (const right of data)
          overrides.set(right.user_id, [...(overrides.get(right.user_id) ?? []), right]);
      }
      const rows = (await withPhotos(context.supabase, profiles)).flatMap((p) => {
        const record = memberships.get(p.id);
        if (!record && actor !== "super_admin") return [];
        return [
          {
            ...p,
            protectedOwner: p.id === owner,
            permissions: record ? effective(record.role, overrides.get(p.id) ?? []) : [],
            role: (record?.role ?? null) as StaffRole | null,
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
    await protectOwner(data.id);
    if (!canDeleteStaff(actor, data.role, context.userId === data.id))
      throw new Error("This staff account is protected.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await control(supabaseAdmin, "hj_staff_action", {
      _actor: context.userId,
      _target: data.id,
      _role: data.role,
      _active: false,
      _action: "remove",
      _assignment: data.assignment,
      _version: data.version,
    });
    if (error)
      throw new Error(
        "Staff access changed or could not be removed. Refresh the list and try again.",
      );
    return { ok: true };
  });
export const changeStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: z.string().uuid(),
      role,
      active: z.boolean(),
      suspend: z.boolean().optional(),
      assignment: z.string().uuid().nullable(),
      version: z.string().datetime({ offset: true }).nullable(),
    }),
  )
  .handler(async ({ context, data }) => {
    const actor = await requireStaff(context.supabase, context.userId, true);
    validateRole(data.role);
    await protectOwner(data.id);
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
    if (data.role === "super_admin" && target?.role !== "super_admin")
      await ensureSuperAdminSlot(context.supabase);
    const { error } = await control(supabaseAdmin, "hj_staff_action", {
      _action: data.suspend ? "suspend" : "set",
      _assignment: data.assignment,
      _version: data.version,
      _actor: context.userId,
      _target: data.id,
      _role: data.role,
      _active: data.active,
    });
    if (error)
      throw new Error(
        error.code === "23514"
          ? "Only three Super Admin accounts are permitted."
          : "Access could not be changed. Refresh the directory and check permissions.",
      );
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
    validateRole(data.role);
    if (!canAssignRole(actor, null, data.role, false))
      throw new Error("This role cannot be assigned.");
    if (data.role === "super_admin") await ensureSuperAdminSlot(context.supabase);
    const { getRequest } = await import("@tanstack/react-start/server");
    const request = getRequest();
    if (
      new URL(data.redirect).origin !== new URL(request.url).origin ||
      data.redirect !== privatePasswordDestination(new URL(request.url).origin)
    )
      throw new Error("Invalid invitation destination.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: invited, error } = await supabaseAdmin.auth.admin.inviteUserByEmail(data.email, {
      redirectTo: privatePasswordDestination(SITE_ORIGIN),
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
      _role: data.role as never,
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
    if (context.userId !== data.id) await protectOwner(data.id);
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
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    const { sendRecovery } = await import("./recovery.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const state = await sendRecovery(supabaseAdmin, profile.data.email, data.id).catch(() => null);
    if (state === "limited")
      throw new Error("Reset request limit reached. Please wait before retrying.");
    if (state !== "accepted")
      throw new Error("Reset mail was not accepted. Check the account and Resend configuration.");
    return { ok: true };
  });
export const updateProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: z.string().uuid(),
      version: z.string().datetime({ offset: true }),
      name: z.string().trim().min(1).max(200),
      designation: z.string().trim().max(120),
      phone: z
        .string()
        .trim()
        .max(40)
        .regex(/^[+0-9 ().-]*$/),
      bio: z.string().trim().max(2000),
      location: z.string().trim().max(160),
      photo: z.string().uuid().nullable(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId, data.id !== context.userId);
    if (data.id !== context.userId) await protectOwner(data.id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: version, error } = await control(supabaseAdmin, "hj_save_profile", {
      _actor: context.userId,
      _target: data.id,
      _version: data.version,
      _name: data.name,
      _designation: data.designation,
      _phone: data.phone,
      _bio: data.bio,
      _location: data.location,
      _photo: data.photo,
    });
    if (error || typeof version !== "string")
      throw new Error(
        error?.code === "40001"
          ? "Someone updated this profile. Reload the latest details before saving."
          : "Check profile permissions and the selected photo.",
      );
    return { version };
  });

export const changePermission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ id: z.string().uuid(), permission: z.enum(optionalRights), allowed: z.boolean() }),
  )
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId, true);
    await protectOwner(data.id);
    const { error } = await (
      await service()
    ).rpc(
      "hj_permission" as never,
      {
        _actor: context.userId,
        _target: data.id,
        _permission: data.permission,
        _allowed: data.allowed,
      } as never,
    );
    if (error) throw new Error("Permission change denied.");
    return { ok: true };
  });

export const roleLabels = {
  super_admin: "Developer",
  admin: "Founder",
  managing_editor: "Managing editor",
  editor: "Editor",
  senior_journalist: "Senior journalist",
  journalist: "Journalist",
  contributor: "Contributor",
} as const;
export type StaffRole = keyof typeof roleLabels;
export const staffRoles = Object.keys(roleLabels) as StaffRole[];
export const dashboardTitles: Record<StaffRole, string> = {
  super_admin: "Platform & publishing",
  admin: "Newsroom operations",
  managing_editor: "Assignments & deadlines",
  editor: "Reviews & decisions",
  senior_journalist: "Reporting & collaboration",
  journalist: "My stories",
  contributor: "My assignments",
};

export function dashboardStages(role: StaffRole) {
  if (canAdminister(role))
    return ["draft", "submitted", "under_review", "approved", "scheduled", "published"] as const;
  if (isReviewer(role))
    return [
      "submitted",
      "resubmitted",
      "under_review",
      "changes_requested",
      "approved",
      role === "editor" ? "published" : "scheduled",
    ] as const;
  return [
    "draft",
    "submitted",
    "changes_requested",
    "resubmitted",
    "approved",
    "published",
  ] as const;
}
export const legacyRoles: StaffRole[] = ["journalist", "editor", "admin", "super_admin"];
export const rights = {
  super_admin: [
    "view",
    "create",
    "edit_own",
    "submit",
    "media_upload",
    "edit_all",
    "assign",
    "analytics",
    "edit_assigned",
    "review",
    "approve",
    "reject",
    "publish",
    "schedule",
    "unpublish",
    "delete",
    "restore",
    "manage_authors",
    "assign_authors",
    "manage_users",
    "manage_roles",
    "manage_media",
    "manage_newsletters",
    "manage_settings",
    "view_audit",
    "system",
  ],
  admin: [
    "view",
    "create",
    "edit_own",
    "submit",
    "media_upload",
    "edit_all",
    "assign",
    "analytics",
    "edit_assigned",
    "review",
    "approve",
    "reject",
    "publish",
    "schedule",
    "unpublish",
    "delete",
    "restore",
    "manage_authors",
    "assign_authors",
    "manage_users",
    "manage_roles",
    "manage_media",
    "manage_newsletters",
    "manage_settings",
    "view_audit",
  ],
  managing_editor: [
    "view",
    "create",
    "edit_own",
    "submit",
    "media_upload",
    "edit_all",
    "assign",
    "analytics",
    "edit_assigned",
    "review",
    "approve",
    "reject",
  ],
  editor: [
    "view",
    "create",
    "edit_own",
    "submit",
    "media_upload",
    "edit_assigned",
    "review",
    "approve",
    "reject",
  ],
  senior_journalist: ["view", "create", "edit_own", "submit", "media_upload"],
  journalist: ["view", "create", "edit_own", "submit", "media_upload"],
  contributor: ["view", "create", "edit_own", "submit", "media_upload"],
} as const;
export type Permission = (typeof rights.super_admin)[number];
export const optionalRights = ["publish", "schedule", "approve", "reject"] as const;
export function hasRight(role: StaffRole, permission: Permission) {
  return (rights[role] as readonly Permission[]).includes(permission);
}
export function canPublish(role: StaffRole) {
  return hasRight(role, "publish");
}
export function isReviewer(role: StaffRole) {
  return hasRight(role, "review");
}
export function canAdminister(role: StaffRole) {
  return role === "admin" || role === "super_admin";
}
export function canAssignRole(
  actor: StaffRole,
  target: StaffRole | null,
  next: StaffRole,
  isSelf: boolean,
  protectedOwner = false,
) {
  if (isSelf || protectedOwner || !staffRoles.includes(next)) return false;
  return (
    actor === "super_admin" ||
    (actor === "admin" && !canAdminister(next) && (!target || !canAdminister(target)))
  );
}
export const mediaLimits = { image: 10 * 1024 * 1024, video: 50 * 1024 * 1024, videoSeconds: 120 };
export function validateMedia(type: "image" | "video", bytes: number, duration = 0) {
  return (
    bytes > 0 &&
    bytes <= mediaLimits[type] &&
    (type !== "video" || duration <= mediaLimits.videoSeconds)
  );
}

/** Super admins must be demoted deliberately before their membership can be removed. */
export function canDeleteStaff(actor: StaffRole, target: StaffRole | null, isSelf: boolean) {
  return !!target && target !== "super_admin" && canAssignRole(actor, target, target, isSelf);
}

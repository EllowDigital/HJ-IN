import { ProfileForm, ProfilePortrait } from "./ProfileForm";
import { TableSkeleton } from "@/components/loading/Loaders";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  staffList,
  inviteStaff,
  changeStaff,
  deleteStaff,
  sendStaffPasswordReset,
} from "@/lib/cms/staff.functions";
import { getStaffAccess } from "@/lib/cms/access.functions";
import { changePermission } from "@/lib/cms/staff.functions";
import {
  canDeleteStaff,
  canAssignRole,
  staffRoles as allRoles,
  legacyRoles,
  optionalRights,
  roleLabels,
  type StaffRole,
} from "@/lib/cms/permissions";
import { emailCooldownSeconds } from "@/lib/cms/auth-recovery";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { LoaderCircle, Mail, Trash2, Search, ShieldAlert, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useWorkspaceLayout } from "@/hooks/useWorkspacePreference";
import { CMSPageHeader, LayoutSwitch } from "@/components/cms/workspace/WorkspaceUI";
export function StaffPage() {
  const [layout, setLayout] = useWorkspaceLayout("staff", "table");
  const remove = useServerFn(deleteStaff);
  const [deleting, setDeleting] = useState<Awaited<ReturnType<typeof staffList>>[number] | null>(
    null,
  );
  const [editing, setEditing] = useState<Awaited<ReturnType<typeof staffList>>[number] | null>(
    null,
  );
  const [profileStatus, setProfileStatus] = useState({ dirty: false, saving: false });
  const [removeError, setRemoveError] = useState("");
  const [query, setQuery] = useState("");
  const list = useServerFn(staffList),
    invite = useServerFn(inviteStaff),
    change = useServerFn(changeStaff),
    resetPassword = useServerFn(sendStaffPasswordReset),
    checkAccess = useServerFn(getStaffAccess);
  const queryClient = useQueryClient();
  const access = useQuery({
    queryKey: ["staff-access"],
    queryFn: () => checkAccess(),
    retry: false,
  });
  const actor = access.data?.role;
  const staffRoles = access.data?.newsroom ? allRoles : legacyRoles;
  const availableRoles = staffRoles.filter(
    (next) => actor && canAssignRole(actor, null, next, false),
  );
  const roleLabel = (value: StaffRole) =>
    access.data?.newsroom
      ? roleLabels[value]
      : value === "admin"
        ? "Admin"
        : value === "super_admin"
          ? "Super Admin"
          : roleLabels[value];
  const staff = useQuery({ queryKey: ["cms-staff"], queryFn: () => list(), retry: false });
  const [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [role, setRole] = useState<StaffRole>("journalist"),
    [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [emailCooldown, setEmailCooldown] = useState(0);
  useEffect(() => {
    if (emailCooldown <= 0) return;
    const timer = window.setTimeout(
      () => setEmailCooldown((value) => Math.max(0, value - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [emailCooldown]);
  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["cms-staff"] }),
      queryClient.invalidateQueries({ queryKey: ["cms-dashboard"] }),
    ]);
  }
  async function confirmDeletion() {
    if (!deleting?.assignment || !deleting.version || !deleting.role || busyId) return;
    setBusyId(deleting.id);
    setRemoveError("");
    try {
      await remove({
        data: {
          id: deleting.id,
          role: deleting.role,
          assignment: deleting.assignment,
          version: deleting.version,
        },
      });
      setDeleting(null);
      setMessage("");
      toast.success("Staff access removed.");
      await refresh();
    } catch (error) {
      setRemoveError(error instanceof Error ? error.message : "Could not remove staff access.");
    } finally {
      setBusyId(null);
    }
  }
  const team = (staff.data ?? []).filter((member) => member.role);
  const seats = team.filter((member) => member.role === "super_admin").length;
  const matches = team.filter((member) =>
    [member.full_name, member.email, member.role, member.designation, member.staff_location]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const unassigned = (staff.data ?? []).filter((member) => !member.role);
  return (
    <div className="staff-page">
      <CMSPageHeader
        icon={Users}
        title="Staff management"
        description="Invite your team, manage trusted roles and send private password reset emails."
      />
      <div className="cms-panel mb-6 p-4 sm:p-6">
        <h2 className="mb-1 text-lg font-semibold">Invite a team member</h2>
        <p className="mb-4 text-xs text-muted-foreground">
          {seats} of 3 Super Admin accounts assigned, including inactive members. Passwords are set
          privately by email.
        </p>
        <form
          className="staff-invite"
          onSubmit={async (e) => {
            e.preventDefault();
            if (pending || emailCooldown > 0) return;
            setPending(true);
            setMessage("");
            setEmailCooldown(emailCooldownSeconds);
            try {
              await invite({
                data: {
                  name,
                  email,
                  role,
                  redirect: `${window.location.origin}/admin/reset-password`,
                },
              });
              setMessage(
                "Invitation sent. The staff member can choose a password privately from their email.",
              );
              setName("");
              setEmail("");
              await refresh();
            } catch (e) {
              setMessage(e instanceof Error ? e.message : "Invitation failed.");
            } finally {
              setPending(false);
            }
          }}
        >
          <Input
            aria-label="Staff name"
            placeholder="Full name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            aria-label="Staff email"
            type="email"
            placeholder="Email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <select
            aria-label="New staff role"
            className="border border-border bg-background p-2"
            value={role}
            onChange={(e) => setRole(e.target.value as StaffRole)}
          >
            {availableRoles.map((r) => (
              <option key={r} value={r} disabled={r === "super_admin" && seats >= 3}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
          <Button
            disabled={
              pending ||
              emailCooldown > 0 ||
              !availableRoles.length ||
              (role === "super_admin" && seats >= 3)
            }
          >
            {pending ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Mail className="size-4" />
            )}
            {pending
              ? "Sending…"
              : emailCooldown > 0
                ? `Send again in ${emailCooldown}s`
                : "Invite staff"}
          </Button>
        </form>
      </div>
      {message && (
        <p role="status" className="my-4">
          {message}
        </p>
      )}
      {staff.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          Staff could not be loaded. Check your administrator access.
          <Button variant="outline" onClick={() => staff.refetch()}>
            Retry
          </Button>
        </div>
      ) : staff.isPending ? (
        <div className="mt-8">
          <TableSkeleton rows={4} />
        </div>
      ) : (
        <div className="cms-panel mt-6 px-4 sm:px-6">
          <div className="staff-directory-heading flex flex-wrap gap-4 items-center justify-between py-5 border-b">
            <h2 className="font-semibold text-lg">Team members ({team.length})</h2>
            <label className="relative min-w-0 w-full sm:max-w-xs">
              <Search aria-hidden className="absolute left-3 top-3 size-4 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Search staff"
                placeholder="Find a name, email or role"
                className="pl-10"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <LayoutSwitch label="Staff layout" value={layout} onChange={setLayout} />
          </div>
          {!matches.length && (
            <p className="py-6 text-muted-foreground" role="status">
              No team members found.
            </p>
          )}
          <div className="staff-directory" data-layout={layout}>
            {matches.map((p) => (
              <div key={p.id} className="staff-row">
                <div className="staff-identity flex min-w-0 items-center gap-3">
                  <ProfilePortrait profile={p} />
                  <div className="min-w-0">
                    <strong className="break-words">{p.full_name || p.email}</strong>
                    {p.protectedOwner && (
                      <p className="text-xs text-primary">Protected Developer</p>
                    )}
                    {access.data?.newsroom &&
                      (p.role === "editor" || p.role === "managing_editor") && (
                        <details>
                          <summary>Permissions</summary>
                          <div className="grid gap-1">
                            {optionalRights.map((permission) => (
                              <label
                                key={permission}
                                className="flex items-center gap-2 capitalize"
                              >
                                <input
                                  type="checkbox"
                                  disabled={!!busyId}
                                  checked={p.permissions.includes(permission)}
                                  onChange={async (e) => {
                                    const allowed = e.target.checked;
                                    if (
                                      !window.confirm(
                                        (allowed ? "Allow " : "Remove ") +
                                          permission +
                                          " for " +
                                          p.full_name +
                                          "?",
                                      )
                                    )
                                      return;
                                    setBusyId(p.id);
                                    try {
                                      await changePermission({
                                        data: { id: p.id, permission, allowed },
                                      });
                                      await queryClient.invalidateQueries({
                                        queryKey: ["cms-staff"],
                                      });
                                      toast.success("Permissions updated.");
                                    } catch {
                                      toast.error("Could not change permissions.");
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                />
                                {permission}
                              </label>
                            ))}
                          </div>
                        </details>
                      )}
                    <p className="break-all text-sm text-muted-foreground">{p.email}</p>
                    <p className="break-words text-sm text-muted-foreground">
                      {[p.designation, p.staff_location, p.contact_phone]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </div>
                <span className="staff-state" data-active={p.is_active}>
                  {p.is_active ? "Active" : p.suspended_at ? "Suspended" : "Inactive"}
                </span>
                <select
                  aria-label={`Role for ${p.full_name}`}
                  value={p.role ?? "journalist"}
                  className="border border-border p-2 bg-background"
                  disabled={
                    Boolean(busyId) ||
                    !actor ||
                    p.id === access.data?.profile.id ||
                    !staffRoles.some((next) =>
                      canAssignRole(actor, p.role, next, false, p.protectedOwner),
                    )
                  }
                  onChange={async (e) => {
                    const nextRole = e.target.value as StaffRole;
                    if (!window.confirm("Change this staff role?")) return;
                    setBusyId(p.id);
                    try {
                      await change({
                        data: {
                          id: p.id,
                          assignment: p.assignment,
                          version: p.version,
                          role: nextRole,
                          active: p.is_active,
                        },
                      });
                      toast.success("Staff role updated.");
                      await refresh();
                    } catch (e) {
                      setMessage(e instanceof Error ? e.message : "Update failed.");
                    } finally {
                      setBusyId(null);
                    }
                  }}
                >
                  {staffRoles.map((r) => (
                    <option
                      key={r}
                      value={r}
                      disabled={
                        r !== p.role &&
                        ((r === "super_admin" && seats >= 3) ||
                          !actor ||
                          !canAssignRole(actor, p.role, r, false, p.protectedOwner))
                      }
                    >
                      {roleLabel(r)}
                    </option>
                  ))}
                </select>
                <div className="staff-actions">
                  <Button
                    variant="outline"
                    disabled={
                      Boolean(busyId) ||
                      !actor ||
                      !canAssignRole(
                        actor,
                        p.role,
                        p.role ?? "journalist",
                        p.id === access.data?.profile.id,
                        p.protectedOwner,
                      )
                    }
                    onClick={async () => {
                      if (!window.confirm("Change staff activation?")) return;
                      setBusyId(p.id);
                      try {
                        await change({
                          data: {
                            id: p.id,
                            assignment: p.assignment,
                            version: p.version,
                            role: p.role ?? "journalist",
                            active: !p.is_active,
                          },
                        });
                        toast.success("Staff access updated.");
                        await refresh();
                      } catch (e) {
                        setMessage(e instanceof Error ? e.message : "Update failed.");
                      } finally {
                        setBusyId(null);
                      }
                    }}
                  >
                    {p.is_active ? "Deactivate" : "Activate"}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={
                      Boolean(busyId) ||
                      emailCooldown > 0 ||
                      !p.is_active ||
                      !actor ||
                      !(
                        p.id === access.data?.profile.id ||
                        (p.role && canAssignRole(actor, p.role, p.role, false, p.protectedOwner))
                      )
                    }
                    onClick={async () => {
                      if (!window.confirm(`Send a private password reset email to ${p.email}?`))
                        return;
                      setBusyId(p.id);
                      setEmailCooldown(emailCooldownSeconds);
                      try {
                        await resetPassword({ data: { id: p.id } });
                        setMessage(
                          "Resend accepted the reset email. The staff member can set a password from the private link.",
                        );
                      } catch (failure) {
                        setMessage(
                          failure instanceof Error
                            ? failure.message
                            : "Reset email could not be sent.",
                        );
                      } finally {
                        setBusyId(null);
                      }
                    }}
                  >
                    <Mail className="size-4" />
                    Send password reset
                  </Button>
                  {actor &&
                    p.role &&
                    (p.id === access.data?.profile.id ||
                      canAssignRole(actor, p.role, p.role, false, p.protectedOwner)) && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setEditing(p);
                          setProfileStatus({ saving: false, dirty: false });
                        }}
                      >
                        Edit profile
                      </Button>
                    )}
                  {actor &&
                    p.role &&
                    p.is_active &&
                    canAssignRole(
                      actor,
                      p.role,
                      p.role,
                      p.id === access.data?.profile.id,
                      p.protectedOwner,
                    ) && (
                      <Button
                        variant="outline"
                        disabled={!!busyId}
                        onClick={async () => {
                          if (
                            !p.role ||
                            !window.confirm(
                              "Suspend " +
                                p.full_name +
                                " and block newsroom access until reactivated?",
                            )
                          )
                            return;
                          setBusyId(p.id);
                          try {
                            await change({
                              data: {
                                id: p.id,
                                role: p.role,
                                assignment: p.assignment,
                                version: p.version,
                                active: false,
                                suspend: true,
                              },
                            });
                            toast.success("Staff access suspended.");
                            await refresh();
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "Could not suspend staff.",
                            );
                          } finally {
                            setBusyId(null);
                          }
                        }}
                      >
                        Suspend
                      </Button>
                    )}
                  {actor &&
                    p.assignment &&
                    p.version &&
                    canDeleteStaff(actor, p.role, p.id === access.data?.profile.id) && (
                      <Button
                        variant="ghost"
                        className="text-destructive hover:bg-red-50"
                        disabled={!!busyId}
                        aria-label={"Delete staff member " + (p.full_name || p.email)}
                        onClick={() => {
                          setRemoveError("");
                          setDeleting(p);
                        }}
                      >
                        <Trash2 aria-hidden />
                        Delete staff
                      </Button>
                    )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {actor === "super_admin" && !!unassigned.length && (
        <details className="cms-panel mt-5 p-5">
          <summary className="cursor-pointer font-semibold">
            Accounts without staff access ({unassigned.length})
          </summary>
          {unassigned.map((p) => (
            <div
              className="flex flex-wrap items-center justify-between gap-3 pt-4 text-sm"
              key={p.id}
            >
              <span>
                {p.full_name} · {p.email}
              </span>
              <Button
                variant="outline"
                disabled={!!busyId || p.id === access.data?.profile.id}
                onClick={async () => {
                  if (!window.confirm("Grant journalist access to " + p.email + "?")) return;
                  setBusyId(p.id);
                  try {
                    await change({
                      data: {
                        id: p.id,
                        assignment: p.assignment,
                        version: p.version,
                        role: "journalist",
                        active: true,
                      },
                    });
                    await refresh();
                    toast.success("Journalist access granted.");
                  } catch {
                    toast.error("Could not grant access.");
                  } finally {
                    setBusyId(null);
                  }
                }}
              >
                Add as journalist
              </Button>
            </div>
          ))}
        </details>
      )}
      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (
            !open &&
            !profileStatus.saving &&
            (!profileStatus.dirty || window.confirm("Discard unsaved profile changes?"))
          )
            setEditing(null);
        }}
      >
        <DialogContent className="cms-controls max-h-[90dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit staff profile</DialogTitle>
            <DialogDescription>
              These details are visible to the staff member and newsroom administrators.
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <ProfileForm
              profile={editing}
              key={editing.id}
              onState={(dirty, saving) => setProfileStatus({ dirty, saving })}
              onSaved={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open && !busyId) setDeleting(null);
        }}
      >
        <DialogContent
          role="alertdialog"
          className="cms-controls"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById("cancel-staff-delete")?.focus();
          }}
        >
          <DialogHeader>
            <ShieldAlert className="mb-2 size-8 text-destructive" aria-hidden />
            <DialogTitle>Delete staff member?</DialogTitle>
            <DialogDescription>
              This removes newsroom access for{" "}
              <strong className="break-all">
                {deleting?.full_name} ({deleting?.email})
              </strong>
              . Their account, published articles, media and activity history will be preserved.
            </DialogDescription>
          </DialogHeader>
          {removeError && (
            <p role="alert" className="text-sm text-destructive">
              {removeError}
            </p>
          )}
          <DialogFooter>
            <Button
              id="cancel-staff-delete"
              variant="outline"
              disabled={!!busyId}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>
            <Button variant="destructive" disabled={!!busyId} onClick={confirmDeletion}>
              {busyId ? "Removing…" : "Delete staff"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

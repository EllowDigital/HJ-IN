import { useBlocker } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { getStaffAccess } from "@/lib/cms/access.functions";
import { updateProfile } from "@/lib/cms/staff.functions";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { MediaPicker } from "@/components/cms/media/MediaPicker";
import { toast } from "sonner";
type Profile = Awaited<ReturnType<typeof getStaffAccess>>["profile"];
export function ProfilePortrait({ profile }: { profile: Profile }) {
  return profile.photo ? (
    <img
      className="size-12 shrink-0 rounded-full object-cover"
      alt=""
      src={profile.photo}
      width={48}
      height={48}
      loading="lazy"
    />
  ) : (
    <span
      aria-hidden
      className="inline-grid size-12 shrink-0 place-items-center rounded-full bg-slate-100 text-lg font-semibold text-slate-700"
    >
      {(profile.full_name || profile.email || "S").trim().slice(0, 1).toUpperCase()}
    </span>
  );
}
const inputs = [
  ["full_name", "Full name", 200],
  ["designation", "Designation", 120],
  ["contact_phone", "Phone", 40],
  ["staff_location", "City or bureau", 160],
] as const;
export function ProfileForm({
  profile,
  onState,
  onSaved,
}: {
  profile: Profile;
  onSaved?: () => void;
  onState?: (dirty: boolean, saving: boolean) => void;
}) {
  const [draft, setDraft] = useState(profile);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  useBlocker({
    shouldBlockFn: () => pending || (dirty && !window.confirm("Discard unsaved profile changes?")),
    enableBeforeUnload: dirty,
  });
  const save = useServerFn(updateProfile);
  const client = useQueryClient();
  function update(patch: Partial<Profile>) {
    setDraft({ ...draft, ...patch });
    setDirty(true);
    setError("");
    onState?.(true, false);
  }
  return (
    <form
      className="space-y-5"
      onSubmit={async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (pending || !dirty || !draft.full_name.trim()) return;
        setPending(true);
        setError("");
        onState?.(true, true);
        try {
          const result = await save({
            data: {
              id: draft.id,
              version: draft.updated_at,
              name: draft.full_name,
              phone: draft.contact_phone,
              location: draft.staff_location,
              designation: draft.designation,
              bio: draft.biography,
              photo: draft.avatar_media_id,
            },
          });
          setDraft({ ...draft, updated_at: result.version, full_name: draft.full_name.trim() });
          setDirty(false);
          onState?.(false, false);
          toast.success("Profile saved.");
          onSaved?.();
          for (const key of [
            "staff-access",
            "cms-staff",
            "cms-dashboard",
            "media-options",
            "cms-media",
          ])
            void client.invalidateQueries({ queryKey: [key] });
        } catch (err) {
          setError(err instanceof Error ? err.message : "Profile could not be saved.");
          onState?.(true, false);
        } finally {
          setPending(false);
        }
      }}
    >
      <fieldset disabled={pending} className="profile-fields">
        <div className="profile-identity">
          <div className="flex flex-wrap items-center gap-4">
            <ProfilePortrait profile={draft} />
            <MediaPicker
              label="Profile photo"
              portrait
              value={draft.avatar_media_id}
              onChange={(asset) =>
                update({ avatar_media_id: asset?.id ?? null, photo: asset?.url ?? null })
              }
            />
          </div>
          <p className="break-all text-sm text-muted-foreground">Sign-in email · {profile.email}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {inputs.map(([key, label, limit]) => (
            <label key={key} className="space-y-1.5 text-sm font-medium">
              <span>{label}</span>
              <Input
                type={key === "contact_phone" ? "tel" : "text"}
                required={key === "full_name"}
                maxLength={limit}
                value={draft[key]}
                onChange={(event) => update({ [key]: event.target.value })}
              />
            </label>
          ))}
        </div>
        <label className="block space-y-1.5 text-sm font-medium">
          <span>Professional biography</span>
          <Textarea
            maxLength={2000}
            rows={4}
            value={draft.biography}
            onChange={(e) => update({ biography: e.target.value })}
          />
        </label>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button disabled={pending || !dirty || !draft.full_name.trim()}>
        {pending ? "Saving…" : "Save profile"}
      </Button>
    </form>
  );
}

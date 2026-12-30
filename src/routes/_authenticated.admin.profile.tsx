import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CMSPageHeader, CMSPanel } from "@/components/cms/WorkspaceUI";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { updateProfile } from "@/lib/cms/staff.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/_authenticated/admin/profile")({
  head: () => adminHead("My profile"),
  component: Profile,
});
function Profile() {
  const { staff } = Route.useRouteContext();
  const [name, setName] = useState(staff.profile.full_name),
    [message, setMessage] = useState("");
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const save = useServerFn(updateProfile);
  return (
    <div className="max-w-2xl w-full min-w-0">
      <CMSPageHeader title="My profile" description="Manage the name shown in the newsroom." />
      <CMSPanel title="Account details">
        <p className="mb-5 text-muted-foreground">
          {staff.profile.email} · {staff.role}
        </p>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (pending || !name.trim()) return;
            setPending(true);
            setMessage("");
            try {
              await save({ data: { name: name.trim() } });
              client.setQueryData(["staff-access"], {
                ...staff,
                profile: { ...staff.profile, full_name: name.trim() },
              });
              void client.invalidateQueries({ queryKey: ["cms-staff"] });
              setMessage("Profile saved.");
            } catch (e) {
              setMessage(e instanceof Error ? e.message : "Save failed.");
            } finally {
              setPending(false);
            }
          }}
        >
          <label htmlFor="profile-name" className="text-sm font-semibold">
            Full name
          </label>
          <Input
            id="profile-name"
            maxLength={200}
            disabled={pending}
            aria-label="Full name"
            required
            value={name}
            onChange={(e) => {
              setMessage("");
              setName(e.target.value);
            }}
          />
          <Button disabled={pending || !name.trim()}>{pending ? "Saving…" : "Save profile"}</Button>
          {message && <p role="status">{message}</p>}
        </form>
      </CMSPanel>
    </div>
  );
}

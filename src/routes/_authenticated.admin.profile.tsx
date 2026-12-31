import { Security } from "@/components/cms/staff/Security";
import { UserRound } from "lucide-react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getStaffAccess } from "@/lib/cms/access.functions";
import { CMSPageHeader, CMSPanel } from "@/components/cms/workspace/WorkspaceUI";
import { ProfileForm } from "@/components/cms/staff/ProfileForm";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/_authenticated/admin/profile")({
  head: () => adminHead("My profile"),
  component: Profile,
});
function Profile() {
  const check = useServerFn(getStaffAccess);
  const { staff } = Route.useRouteContext();
  const access = useQuery({ queryKey: ["staff-access"], queryFn: () => check(), retry: false });
  const record = access.data ?? staff;
  return (
    <div className="profile-page">
      <CMSPageHeader
        icon={UserRound}
        title="My profile"
        description="Your contact details are for the newsroom. Public author profiles are managed separately."
      />
      <CMSPanel title={"Account details · " + record.role.replaceAll("_", " ")}>
        <ProfileForm key={record.profile.id} profile={record.profile} />
      </CMSPanel>
      {record.newsroom && <Security />}
    </div>
  );
}

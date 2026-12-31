import { createFileRoute } from "@tanstack/react-router";
import { adminHead } from "@/lib/cms/metadata";
import { canAdminister } from "@/lib/cms/permissions";
import { MailCentre } from "@/components/cms/mail/MailCentre";
export const Route = createFileRoute("/_authenticated/admin/mail")({
  ssr: false,
  head: () => adminHead("Mailing centre"),
  component: Page,
});
function Page() {
  const { staff } = Route.useRouteContext();
  return staff.newsroom && canAdminister(staff.role) ? (
    <MailCentre />
  ) : (
    <p>Mailing access unavailable.</p>
  );
}

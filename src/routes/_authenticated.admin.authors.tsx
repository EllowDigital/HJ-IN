import { AuthorDirectory } from "@/components/cms/people/AuthorDirectory";
import { createFileRoute } from "@tanstack/react-router";
import { RecordsPage } from "@/components/cms/records/RecordsPage";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/_authenticated/admin/authors")({
  ssr: false,
  head: () => adminHead("Authors"),
  component: Authors,
});
function Authors() {
  const { staff } = Route.useRouteContext();
  return staff.newsroom ? <AuthorDirectory /> : <RecordsPage table="authors" title="Authors" />;
}

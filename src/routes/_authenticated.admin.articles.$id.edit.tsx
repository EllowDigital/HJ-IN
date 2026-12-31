import { createFileRoute } from "@tanstack/react-router";
import { ArticleEditor } from "@/components/cms/articles/ArticleEditor";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/_authenticated/admin/articles/$id/edit")({
  head: () => adminHead("Edit article"),
  component: Edit,
});
function Edit() {
  const { id } = Route.useParams();
  return <ArticleEditor key={id} articleId={id} />;
}

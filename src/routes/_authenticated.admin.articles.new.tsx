import { createFileRoute } from "@tanstack/react-router";
import { ArticleEditor } from "@/components/cms/articles/ArticleEditor";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/_authenticated/admin/articles/new")({
  ssr: false,
  head: () => adminHead("New article"),
  component: ArticleEditor,
});

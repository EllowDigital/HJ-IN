import { z } from "zod";
import { createFileRoute } from "@tanstack/react-router";
import { ArticleEditor } from "@/components/cms/articles/ArticleEditor";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/_authenticated/admin/articles/new")({
  ssr: false,
  head: () => adminHead("New article"),
  validateSearch: z.object({ duplicate: z.string().uuid().optional() }),
  component: NewArticle,
});

function NewArticle() {
  const { duplicate } = Route.useSearch();
  return <ArticleEditor key={duplicate ?? "new"} duplicate={duplicate} />;
}

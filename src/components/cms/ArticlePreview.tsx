import { articleStatusLabels } from "@/lib/cms/listing";
import { coverageSummary, coverageLabels, type CoverageLevel } from "@/lib/cms/classification";
import { FormSkeleton } from "@/components/loading/Loaders";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { getEditorialArticle } from "@/lib/cms/articles.functions";
import { RichEditor } from "./RichEditor";
import type { JSONContent } from "@tiptap/react";
export function ArticlePreview({ id }: { id: string }) {
  const get = useServerFn(getEditorialArticle);
  const query = useQuery({
    queryKey: ["editorial-article", id],
    queryFn: () => get({ data: { id } }),
    retry: false,
  });
  if (query.error) return <p role="alert">ख़बर उपलब्ध नहीं है।</p>;
  if (!query.data) return <FormSkeleton fields={4} />;
  const a = query.data.article;
  const body = a.content as { blocks?: JSONContent[] };
  return (
    <article className="mx-auto w-full min-w-0 max-w-4xl md:py-2">
      <Link to="/admin/articles/$id/edit" params={{ id }} className="text-primary">
        ← संपादन करें
      </Link>
      <p className="my-5 text-muted-foreground">
        निजी पूर्वावलोकन · {articleStatusLabels[a.status]} · #{a.article_number}
      </p>
      <p className="my-3 text-sm text-muted-foreground">
        {coverageLabels[(a.coverage_level ?? "none") as CoverageLevel]} ·{" "}
        {coverageSummary(query.data.locations)}
      </p>
      <h1 className="text-2xl leading-tight sm:text-4xl">{a.title}</h1>
      <p className="my-5 text-xl text-muted-foreground">{a.excerpt}</p>
      <RichEditor
        value={{ type: "doc", content: body.blocks ?? [] }}
        onChange={() => {}}
        readOnly
      />
    </article>
  );
}

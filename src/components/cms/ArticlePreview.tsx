import { articleStatusLabels } from "@/lib/cms/listing";
import {
  coverageSummary,
  editorCoverageLabels,
  type CoverageLevel,
} from "@/lib/cms/classification";
import { FormSkeleton } from "@/components/loading/Loaders";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { getEditorialArticle } from "@/lib/cms/articles.functions";
import { ArticleBody } from "@/components/news/ArticleBody";
import type { ArticleNode } from "@/lib/cms/content";
export function ArticlePreview({ id }: { id: string }) {
  const get = useServerFn(getEditorialArticle);
  const query = useQuery({
    queryKey: ["editorial-article", id],
    queryFn: () => get({ data: { id } }),
    retry: false,
  });
  if (query.error) return <p role="alert">Article unavailable.</p>;
  if (!query.data) return <FormSkeleton fields={4} />;
  const a = query.data.article;
  const body = a.content as { blocks?: ArticleNode[]; summary?: string };
  return (
    <article lang="hi" className="cms-panel story-page mx-auto w-full min-w-0 max-w-4xl p-4 sm:p-8">
      <Link to="/admin/articles/$id/edit" params={{ id }} className="text-primary">
        ← Edit article
      </Link>
      <p className="my-5 text-muted-foreground">
        Private preview · {articleStatusLabels[a.status]} · #{a.article_number}
      </p>
      <p className="my-3 text-sm text-muted-foreground">
        {editorCoverageLabels[(a.coverage_level ?? "none") as CoverageLevel]} ·{" "}
        {coverageSummary(query.data.locations)}
      </p>
      <h1 className="text-2xl leading-tight sm:text-4xl">{a.title}</h1>
      {a.subtitle && <p className="mt-3 text-xl font-semibold">{a.subtitle}</p>}
      <p className="my-5 text-xl text-muted-foreground">{a.excerpt}</p>
      {body.summary && (
        <aside className="mb-5 whitespace-pre-line border-l-4 border-primary p-4">
          {body.summary}
        </aside>
      )}
      {query.data.mediaUnavailable && (
        <p role="alert" lang="en">
          Some media could not be previewed.
        </p>
      )}
      {query.data.videoUrl ? (
        <video
          controls
          preload="metadata"
          poster={query.data.featuredUrl || undefined}
          src={query.data.videoUrl}
          className="aspect-video w-full"
        />
      ) : (
        query.data.featuredUrl && (
          <img
            src={query.data.featuredUrl}
            alt={a.title}
            className="aspect-video w-full object-cover"
          />
        )
      )}
      <div className="story-body space-y-5">
        <ArticleBody blocks={body.blocks ?? []} />
      </div>
    </article>
  );
}

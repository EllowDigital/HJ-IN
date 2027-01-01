import { ArticleStatusBadge } from "@/components/cms/workspace/WorkspaceUI";
import { Button } from "@/components/ui/button";
import { Pencil, LockKeyhole } from "lucide-react";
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
  const coverage = coverageSummary(query.data.locations);
  const body = a.content as { blocks?: ArticleNode[]; summary?: string };
  return (
    <article
      lang={a.language}
      className="cms-panel story-page mx-auto w-full min-w-0 max-w-4xl p-4 sm:p-8"
    >
      <div lang="en" className="private-preview">
        <LockKeyhole aria-hidden size={16} />
        Private preview <span className="story-id">#{a.article_number}</span>
        {query.data.stage ? (
          <span className="capitalize">{query.data.stage.replaceAll("_", " ")}</span>
        ) : (
          <ArticleStatusBadge status={a.status} />
        )}
        <Button asChild variant="outline" size="sm">
          {query.data.stage === "scheduled" ? (
            <Link to="/admin/desk" search={{ story: id }}>
              Review schedule
            </Link>
          ) : (
            <Link to="/admin/articles/$id/edit" params={{ id }}>
              <Pencil />
              Edit article
            </Link>
          )}
        </Button>
      </div>
      <p className="my-3 text-sm text-muted-foreground" lang="en">
        {editorCoverageLabels[(a.coverage_level ?? "none") as CoverageLevel]}
        {coverage && ` · ${coverage}`}
      </p>
      <h1 className="text-2xl leading-tight sm:text-4xl">{a.title}</h1>
      {a.subtitle && <p className="mt-3 text-xl font-semibold">{a.subtitle}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {query.data.credits
          .filter((c) => c.visible)
          .map((c) => {
            const person = query.data.credited.find((o) => o.id === c.id);
            if (!person) return null;
            const name = a.language === "en" ? person.name_en || person.name_hi : person.name_hi;
            return (
              <span key={c.id} className="inline-flex items-center gap-2 text-sm">
                {person.photo ? (
                  <img src={person.photo} alt="" className="size-8 rounded-full object-cover" />
                ) : (
                  <span
                    aria-hidden
                    className="grid size-8 place-items-center rounded-full bg-secondary"
                  >
                    {name[0]}
                  </span>
                )}
                {name} · {c.kind}
              </span>
            );
          })}
      </div>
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
            alt={query.data.editorial.alt || a.title}
            className="aspect-video w-full object-cover"
          />
        )
      )}
      {query.data.editorial.caption && (
        <p className="text-sm text-muted-foreground">{query.data.editorial.caption}</p>
      )}
      <div className="story-body space-y-5">
        <ArticleBody blocks={body.blocks ?? []} />
      </div>
      {query.data.editorial.correction && (
        <aside className="mt-4 border-l-4 border-primary bg-secondary p-4">
          {a.language === "hi" ? "सुधार" : "Correction"} · {query.data.editorial.correction}
        </aside>
      )}
    </article>
  );
}

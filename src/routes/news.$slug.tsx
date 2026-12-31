import { publicPageHeaders } from "@/lib/public-cache";
import { createFileRoute, Link, notFound, redirect } from "@tanstack/react-router";

import { ArticleSkeleton } from "@/components/loading/Loaders";
import { StoryImage } from "@/components/news/StoryImage";
import { CategoryLabel } from "@/components/news/CategoryLabel";
import { NewsCard } from "@/components/news/NewsCard";
import { SectionHeader } from "@/components/news/SectionHeader";
import { TrendingList } from "@/components/news/TrendingList";
import { formatDate, shortPlace, getByCategory, getTrending } from "@/data/news";
import { publicationOptions, usePublication } from "@/data/publication";
import { getPublishedArticle } from "@/data/publication.functions";
import { ArticleBody } from "@/components/news/ArticleBody";
import { useEffect } from "react";
import { ShareButton } from "@/components/news/ShareButton";
import { articleSharePath, canonicalSlug, parseNewsSlug } from "@/lib/share";
import { useServerFn } from "@tanstack/react-start";
import { recordArticleView } from "@/lib/public-submissions.functions";
import { absoluteSiteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/news/$slug")({
  headers: () => publicPageHeaders,
  pendingComponent: ArticleSkeleton,
  loader: async ({ params, context }) => {
    const number = parseNewsSlug(params.slug);
    if (!number) throw notFound();
    const [article] = await Promise.all([
      context.queryClient.fetchQuery({
        queryKey: ["story", number],
        queryFn: () => getPublishedArticle({ data: { number } }),
        staleTime: 0,
        retry: false,
      }),
      context.queryClient.fetchQuery(publicationOptions()),
    ]);
    if (!article) {
      context.queryClient.removeQueries({ queryKey: ["story", number] });
      throw notFound();
    }
    const slug = canonicalSlug(article);
    if (slug !== params.slug)
      throw redirect({ to: "/news/$slug", params: { slug }, statusCode: 301 });
    return { article };
  },
  head: ({ loaderData }) => {
    const a = loaderData?.article;
    const title = a ? a.seoTitle || a.title : "ख़बर उपलब्ध नहीं है";
    return {
      meta: [
        { title: `${title} — हिन्दुस्तान जनमत` },
        { name: "description", content: a?.seoDescription || a?.excerpt || "हिन्दुस्तान जनमत" },
        { property: "og:title", content: title },
        {
          property: "og:description",
          content: a?.seoDescription || a?.excerpt || "हिन्दुस्तान जनमत",
        },
        { property: "og:type", content: "article" },
        ...(a
          ? [
              {
                property: "og:url",
                content: absoluteSiteUrl(`/news/${encodeURIComponent(canonicalSlug(a))}`),
              },
            ]
          : []),
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: a?.seoDescription || a?.excerpt || title },
        { name: "twitter:card", content: "summary_large_image" },
        ...(a && (a.socialImage || a.image).startsWith("https://")
          ? [
              { property: "og:image", content: a.socialImage || a.image },
              { name: "twitter:image", content: a.socialImage || a.image },
            ]
          : []),
        ...(a
          ? [
              { property: "article:published_time", content: a.publishedAt },
              { property: "article:modified_time", content: a.updatedAt || a.publishedAt },
            ]
          : [{ name: "robots", content: "noindex" }]),
      ],
      ...(a
        ? {
            links: [
              {
                rel: "canonical",
                href: absoluteSiteUrl(`/news/${encodeURIComponent(canonicalSlug(a))}`),
              },
            ],
          }
        : {}),
      ...(a
        ? {
            scripts: [
              {
                type: "application/ld+json",
                children: JSON.stringify({
                  "@context": "https://schema.org",
                  "@type": "NewsArticle",
                  headline: a.title,
                  description: a.excerpt,
                  inLanguage: "hi-IN",
                  mainEntityOfPage: absoluteSiteUrl(
                    `/news/${encodeURIComponent(canonicalSlug(a))}`,
                  ),
                  datePublished: a.publishedAt,
                  dateModified: a.updatedAt || a.publishedAt,
                  ...(a.image.startsWith("https://") ? { image: [a.image] } : {}),
                  ...(a.author ? { author: [{ "@type": "Person", name: a.author }] } : {}),
                  publisher: {
                    "@type": "NewsMediaOrganization",
                    name: "हिन्दुस्तान जनमत",
                    url: absoluteSiteUrl("/"),
                  },
                }).replace(/</g, "\\u003c"),
              },
            ],
          }
        : {}),
    };
  },
  component: ArticlePage,
});

function ArticlePage() {
  const { article: a } = Route.useLoaderData();
  const { articles } = usePublication();
  const record = useServerFn(recordArticleView);
  useEffect(() => {
    const key = `hj-view-${a.id}-${new Date().toISOString().slice(0, 10)}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
      void record({ data: { id: a.id } }).catch(() => {});
    } catch {
      /* Storage may be disabled; do not count repeatedly. */
    }
  }, [a.id, record]);
  const related = getByCategory(a.category, 8, articles)
    .filter((x) => x.id !== a.id)
    .slice(0, 3);
  return (
    <div className="container-news py-8">
      <nav
        aria-label="ख़बर का स्थान"
        className="mb-6 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
      >
        <Link to="/" className="hover:text-primary">
          होम
        </Link>
        <span aria-hidden>/</span>
        <CategoryLabel slug={a.category} />
        <span aria-hidden>/</span>
        <span>समाचार</span>
      </nav>
      <div className="grid gap-10 lg:grid-cols-12">
        <article className="story-page lg:col-span-8">
          <div className="flex flex-wrap items-center gap-3">
            {(a.categories ?? [a.category]).map((slug) => (
              <CategoryLabel key={slug} slug={slug} variant="solid" />
            ))}
          </div>
          <h1>{a.title}</h1>
          {a.subtitle && <p className="mt-3 text-xl font-semibold">{a.subtitle}</p>}
          {a.excerpt && a.excerpt !== a.subtitle && (
            <p className="mt-4 text-xl leading-relaxed text-muted-foreground">{a.excerpt}</p>
          )}
          {a.summary && a.summary !== a.excerpt && (
            <aside className="mt-4 border-l-4 border-primary bg-secondary p-4">
              <h2 className="font-semibold">समाचार का सारांश</h2>
              <p className="whitespace-pre-line">{a.summary}</p>
            </aside>
          )}
          <p className="mt-4 border-y border-border py-3 text-sm text-muted-foreground">
            {[a.author, shortPlace(a.location)].filter(Boolean).map((part) => (
              <span key={part}>
                <span className="font-semibold text-foreground">{part}</span> ·{" "}
              </span>
            ))}
            {formatDate(a.publishedAt)} · {a.readMins} {"मिनट पढ़ें"}
          </p>
          <ShareButton
            variant="bar"
            path={articleSharePath(a.articleNumber)}
            title={a.title}
            className="mt-4"
          />
          {a.videoUrl ? (
            <video
              controls
              preload="none"
              poster={a.image || undefined}
              src={a.videoUrl}
              className="mt-6 aspect-video w-full bg-navy"
              aria-label={a.title}
            />
          ) : (
            a.image && (
              <figure className="mt-6">
                <div className="relative">
                  <StoryImage
                    priority
                    story={a}
                    sizes="(min-width: 1280px) 835px, (min-width: 1024px) 64vw, 96vw"
                    className="aspect-video w-full object-cover"
                  />
                </div>
                <figcaption className="mt-2 text-xs text-muted-foreground">
                  {a.imageCaption || a.imageAlt}
                  {a.imageCredit ? ` · ${a.imageCredit}` : ""}
                </figcaption>
              </figure>
            )
          )}
          <div className="story-body space-y-5">
            {a.structuredBody ? (
              <ArticleBody blocks={a.structuredBody} />
            ) : (
              a.body.map((p, i) => <p key={i}>{p}</p>)
            )}
          </div>

          <ShareButton
            variant="bar"
            path={articleSharePath(a.articleNumber)}
            title={a.title}
            className="mt-8 border-t border-border pt-5"
          />
          <Link
            to="/"
            className="mt-6 inline-block font-semibold text-primary hover:text-primary-deep"
          >
            ← {"होम पर लौटें"}
          </Link>
          {related.length > 0 && (
            <section className="mt-12">
              <SectionHeader title={"संबंधित ख़बरें"} slug={a.category} />
              <div className="grid gap-6 sm:grid-cols-3">
                {related.map((r) => (
                  <NewsCard key={r.id} article={r} variant="compact" />
                ))}
              </div>
            </section>
          )}
        </article>
        <div className="lg:col-span-4">
          <div className="lg:sticky lg:top-6">
            <TrendingList
              articles={getTrending(
                6,
                articles.filter((story) => story.id !== a.id),
              )}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

import { PublicationImage } from "@/components/news/PublicationImage";
import { AuthorPhoto } from "@/components/news/AuthorPhoto";
import { publicPageHeaders } from "@/lib/public-cache";
import { createFileRoute, Link, notFound, redirect } from "@tanstack/react-router";

import { ArticleSkeleton } from "@/components/loading/Loaders";
import { StoryImage } from "@/components/news/StoryImage";
import { CategoryLabel } from "@/components/news/CategoryLabel";
import { NewsCard } from "@/components/news/NewsCard";
import { SectionHeader } from "@/components/news/SectionHeader";
import { StoryPicks } from "@/components/news/StoryPicks";
import { storyPicks } from "@/data/recommendations";
import { termLanguage } from "@/lib/cms/taxonomy";
import { formatDate, shortPlace } from "@/data/news";
import { publicationOptions, publishedListOptions, usePublication } from "@/data/publication";
import { getPublishedArticle, getRelatedStories } from "@/data/publication.functions";
import { ArticleBody } from "@/components/news/ArticleBody";
import { useEffect } from "react";
import { ShareButton } from "@/components/news/ShareButton";
import {
  articleSharePath,
  articleCanonical,
  previewUrl,
  canonicalSlug,
  parseNewsSlug,
} from "@/lib/share";
import { useServerFn } from "@tanstack/react-start";
import { recordArticleView } from "@/lib/public-submissions.functions";
import { absoluteSiteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/news/$slug")({
  headers: () => publicPageHeaders,
  pendingComponent: ArticleSkeleton,
  loader: async ({ params, context }) => {
    const number = parseNewsSlug(params.slug);
    if (!number) throw notFound();
    const article = await context.queryClient.fetchQuery({
      queryKey: ["story", number],
      queryFn: () => getPublishedArticle({ data: { number } }),
      staleTime: 0,
      retry: false,
    });
    if (!article) {
      context.queryClient.removeQueries({ queryKey: ["story", number] });
      throw notFound();
    }
    const slug = canonicalSlug(article);
    if (slug !== params.slug)
      throw redirect({ to: "/news/$slug", params: { slug }, statusCode: 301 });
    const home = await context.queryClient.fetchQuery(
      publicationOptions(article.language === "en"),
    );
    // Selected links can point beyond the homepage's most recent stories.
    const numbers = [...new Set(article.related ?? [])]
      .filter((n) => n !== number && !home.articles.some((a) => a.articleNumber === n))
      .slice(0, 10);
    // Older topics may be absent from the recent edition. Limit the fallback to
    // one cached public query and keep the story readable if it fails.
    const topic = article.topics?.[0]?.slug;
    const needsArchive = home.truncated && storyPicks(article, home.articles).related.length < 3;
    const [selected, archive] = await Promise.all([
      numbers.length
        ? getRelatedStories({
            data: { numbers, lang: article.language === "en" ? "en" : "hi" },
          }).catch(() => [])
        : [],
      needsArchive
        ? context.queryClient
            .fetchQuery(
              publishedListOptions({
                lang: article.language === "en" ? "en" : "hi",
                page: 1,
                ...(topic ? { tag: topic } : { category: article.category }),
              }),
            )
            .then((result) => result.articles)
            .catch(() => [])
        : [],
    ]);
    return { article, selected: [...selected, ...archive] };
  },
  head: ({ loaderData }) => {
    const a = loaderData?.article;
    const canonical = a ? articleCanonical(a) : "";
    const preview = a ? previewUrl(a.articleNumber, a.updatedAt || a.publishedAt) : "";
    const description =
      a?.seoDescription?.trim() || a?.excerpt?.trim() || a?.title || "हिन्दुस्तान जनमत";
    const title = a ? a.seoTitle || a.title : "ख़बर उपलब्ध नहीं है";
    return {
      meta: [
        { title: title + " — " + (a?.language === "en" ? "Hindustan Janmat" : "हिन्दुस्तान जनमत") },
        { property: "og:locale", content: a?.language === "en" ? "en_IN" : "hi_IN" },
        { name: "description", content: description },
        { property: "og:title", content: title },
        {
          property: "og:description",
          content: description,
        },
        { property: "og:type", content: "article" },
        ...(a
          ? [
              {
                property: "og:url",
                content: canonical,
              },
            ]
          : []),
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:card", content: "summary_large_image" },
        ...(a
          ? [
              { property: "og:image", content: preview },
              { property: "og:image:secure_url", content: preview },
              { property: "og:image:type", content: "image/jpeg" },
              { property: "og:image:width", content: "1200" },
              { property: "og:image:height", content: "630" },
              {
                property: "og:image:alt",
                content: a.socialImage ? a.title : a.imageAlt || a.title,
              },
              { name: "twitter:image", content: preview },
              {
                name: "twitter:image:alt",
                content: a.socialImage ? a.title : a.imageAlt || a.title,
              },
              { property: "article:section", content: a.category },
              ...(a.translation
                ? [
                    {
                      property: "og:locale:alternate",
                      content: a.translation.language === "hi" ? "hi_IN" : "en_IN",
                    },
                  ]
                : []),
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
              ...(a.translation
                ? [
                    { rel: "alternate", hrefLang: a.language ?? "hi", href: canonical },
                    {
                      rel: "alternate",
                      hrefLang: a.translation.language,
                      href: absoluteSiteUrl(
                        "/news/" + encodeURIComponent(canonicalSlug(a.translation)),
                      ),
                    },
                  ]
                : []),
              {
                rel: "canonical",
                href: canonical,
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
                  "@type": "BreadcrumbList",
                  itemListElement: [
                    {
                      "@type": "ListItem",
                      position: 1,
                      name: "Hindustan Janmat",
                      item: absoluteSiteUrl(a.language === "en" ? "/?lang=en" : "/"),
                    },
                    {
                      "@type": "ListItem",
                      position: 2,
                      name: a.category,
                      item: absoluteSiteUrl(
                        "/category/" +
                          encodeURIComponent(a.category) +
                          (a.language === "en" ? "?lang=en" : ""),
                      ),
                    },
                    { "@type": "ListItem", position: 3, name: a.title, item: canonical },
                  ],
                }).replace(/</g, "\\u003c"),
              },
              {
                type: "application/ld+json",
                children: JSON.stringify({
                  "@context": "https://schema.org",
                  "@type": "NewsArticle",
                  headline: a.title,
                  description,
                  inLanguage: a.language === "en" ? "en-IN" : "hi-IN",
                  mainEntityOfPage: canonical,
                  datePublished: a.publishedAt,
                  dateModified: a.updatedAt || a.publishedAt,
                  image: [preview],
                  url: canonical,
                  ...(a.credits?.length
                    ? {
                        author: a.credits
                          .filter((c) =>
                            [
                              "primary",
                              "coauthor",
                              "agency",
                              "translation",
                              "reporting",
                              "contributor",
                            ].includes(c.kind),
                          )
                          .map((c) => ({
                            "@type": c.kind === "agency" ? "Organization" : "Person",
                            name: c.name,
                            ...(c.photo ? { image: c.photo } : {}),
                            url: absoluteSiteUrl(
                              "/author/" +
                                encodeURIComponent(c.slug) +
                                (a.language === "en" ? "?lang=en" : ""),
                            ),
                          })),
                      }
                    : a.author
                      ? {
                          author: [
                            {
                              "@type": "Person",
                              name: a.author,
                              ...(a.authorPhoto ? { image: a.authorPhoto } : {}),
                            },
                          ],
                        }
                      : {}),
                  publisher: {
                    "@type": "NewsMediaOrganization",
                    name: "हिन्दुस्तान जनमत",
                    logo: absoluteSiteUrl("/web-app-manifest-512x512.png"),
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

const hindiCredits: Record<string, string> = {
  contributor: "सहयोग",
  reporting: "रिपोर्टिंग",
  editorial: "संपादन",
  photo: "फोटो",
  video: "वीडियो",
  agency: "एजेंसी",
  translation: "अनुवाद",
};
function ArticlePage() {
  const { article: a, selected } = Route.useLoaderData();
  const english = a.language === "en";
  const { articles: recent } = usePublication(english);
  const articles = [...selected, ...recent];
  const names = a.credits?.filter((c) => ["primary", "coauthor"].includes(c.kind)) ?? [];
  const team = a.credits?.filter((c) => !["primary", "coauthor"].includes(c.kind)) ?? [];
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
  const { related, latest, popular, more } = storyPicks(a, articles);
  const first = related.length ? related : latest;
  const columns = Number(first.length > 0) + Number(popular.length > 0);
  return (
    <div lang={a.language ?? "hi"} className="container-news edition-page py-6">
      <nav
        aria-label={english ? "Breadcrumb" : "ख़बर का स्थान"}
        className="mb-6 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
      >
        <Link to="/" search={english ? { lang: "en" } : {}} className="hover:text-primary">
          {english ? "Home" : "होम"}
        </Link>
        <span aria-hidden>/</span>
        <CategoryLabel language={a.language} slug={a.category} />
        <span aria-hidden>/</span>
        <span>{english ? "News" : "समाचार"}</span>
        {a.translation && (
          <Link
            className="ml-auto font-semibold text-primary"
            to="/news/$slug"
            params={{ slug: canonicalSlug(a.translation) }}
          >
            {english ? "हिन्दी में पढ़ें" : "Read in English"} →
          </Link>
        )}
      </nav>
      <div className="reader-layout" data-rails={columns}>
        <article className="story-page">
          <div className="flex flex-wrap items-center gap-3">
            {(a.categories ?? [a.category]).map((slug) => (
              <CategoryLabel language={a.language} key={slug} slug={slug} variant="solid" />
            ))}
          </div>
          {!!a.labels?.length && (
            <p className="mt-3 font-semibold text-primary">{a.labels.join(" · ")}</p>
          )}
          <h1>{a.title}</h1>
          {a.subtitle && <p className="mt-3 text-xl font-semibold">{a.subtitle}</p>}
          {a.excerpt && a.excerpt !== a.subtitle && (
            <p className="mt-4 text-xl leading-relaxed text-muted-foreground">{a.excerpt}</p>
          )}
          {a.summary && a.summary !== a.excerpt && (
            <aside className="mt-4 border-l-4 border-primary bg-secondary p-4">
              <h2 className="font-semibold">{english ? "Summary" : "समाचार का सारांश"}</h2>
              <p className="whitespace-pre-line">{a.summary}</p>
            </aside>
          )}
          {!names.length && a.author && (
            <div className="mt-4 flex items-center gap-2 text-sm">
              {english ? "By" : "लेखक"} <AuthorPhoto name={a.author} photo={a.authorPhoto} />
              <strong>{a.author}</strong>
            </div>
          )}
          {!!names.length && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
              {english ? "By" : "लेखक"}
              {names.map((c, i) => (
                <span className="inline-flex items-center gap-2" key={c.slug}>
                  {i ? (i === names.length - 1 ? (english ? "and" : "और") : ",") : ""}
                  <Link
                    to="/author/$slug"
                    params={{ slug: c.slug }}
                    search={english ? { lang: "en" } : {}}
                    className="inline-flex items-center gap-2 font-semibold text-primary hover:underline"
                  >
                    <AuthorPhoto name={c.name} photo={c.photo} />
                    {c.name}
                  </Link>
                </span>
              ))}
            </div>
          )}
          <p className="mt-4 border-y border-border py-3 text-sm text-muted-foreground">
            {[shortPlace(a.location)].filter(Boolean).map((part) => (
              <span key={part}>
                <span className="font-semibold text-foreground">{part}</span> ·{" "}
              </span>
            ))}
            {english
              ? new Date(a.publishedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })
              : formatDate(a.publishedAt)}{" "}
            {a.updatedAt && Date.parse(a.updatedAt) > Date.parse(a.publishedAt) + 60000 && (
              <time dateTime={a.updatedAt}>
                {" "}
                · {english ? "Updated" : "अपडेट"}{" "}
                {new Date(a.updatedAt).toLocaleString(english ? "en-IN" : "hi-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Asia/Kolkata",
                })}{" "}
              </time>
            )}
            · {a.readMins} {english ? "min read" : "मिनट पढ़ें"}
          </p>
          <ShareButton
            variant="bar"
            path={articleSharePath(a)}
            english={english}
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
                    sizes="(min-width: 1440px) 848px, (min-width: 1024px) 65vw, 96vw"
                    className="aspect-video w-full object-cover"
                  />
                </div>
                <figcaption className="mt-2 text-xs text-muted-foreground whitespace-pre-line">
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
          {!!a.gallery?.length && (
            <section className="grid gap-4 sm:grid-cols-2 my-6">
              {a.gallery.map((m) => (
                <figure key={m.src}>
                  <PublicationImage
                    loading="lazy"
                    src={m.src}
                    alt={m.alt}
                    className="w-full rounded-md"
                  />
                  <figcaption className="text-sm whitespace-pre-line">
                    {[m.caption, m.credit].filter(Boolean).join(" · ")}
                  </figcaption>
                </figure>
              ))}
            </section>
          )}
          {!!a.topics?.length && (
            <nav
              className="my-6 flex flex-wrap items-center gap-2 border-t pt-4"
              aria-label={english ? "Article tags" : "समाचार टैग"}
            >
              <strong className="text-sm">{english ? "Topics" : "समाचार टैग"}</strong>
              {a.topics.map((t) => (
                <Link
                  key={t.slug}
                  to="/tag/$slug"
                  params={{ slug: t.slug }}
                  search={english ? { lang: "en" } : {}}
                  lang={termLanguage(t.name_hi)}
                  className="rounded-full border border-primary/20 px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary/5"
                >
                  {t.name_hi}
                </Link>
              ))}
            </nav>
          )}
          {a.source && (
            <p className="mt-6 text-sm">
              {english ? "Source" : "स्रोत"} · {a.source}
            </p>
          )}
          {team.map((c) => (
            <p key={c.slug} className="flex flex-wrap gap-2 items-center text-sm mt-2 capitalize">
              {english ? c.kind : (hindiCredits[c.kind] ?? c.kind)} ·{" "}
              <Link
                to="/author/$slug"
                params={{ slug: c.slug }}
                search={english ? { lang: "en" } : {}}
                className="inline-flex items-center gap-2 underline"
              >
                <AuthorPhoto name={c.name} photo={c.photo} />
                {c.name}
              </Link>
            </p>
          ))}
          {a.correction && (
            <aside className="my-4 border-l-4 border-primary bg-secondary p-4">
              <strong>{english ? "Correction" : "सुधार"}</strong> · {a.correction}
            </aside>
          )}
          <ShareButton
            variant="bar"
            path={articleSharePath(a)}
            english={english}
            title={a.title}
            className="mt-8 border-t border-border pt-5"
          />
          <Link
            to="/"
            search={english ? { lang: "en" } : {}}
            className="mt-6 inline-block font-semibold text-primary hover:text-primary-deep"
          >
            ← {english ? "Back to home" : "होम पर लौटें"}
          </Link>
        </article>
        {columns > 0 && (
          <div className="reader-rails">
            <StoryPicks
              kind={related.length ? "related" : "latest"}
              stories={first}
              section={a.category}
            />
            <StoryPicks kind="popular" stories={popular} />
          </div>
        )}
      </div>
      {!!more.length && (
        <section className="mt-10">
          <SectionHeader
            title={english ? "More from Hindustan Janmat" : "और ख़बरें"}
            english={english}
            slug="latest"
          />
          <div className="story-deck" data-count={more.length}>
            {more.map((r) => (
              <NewsCard key={r.id} article={r} variant="compact" />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

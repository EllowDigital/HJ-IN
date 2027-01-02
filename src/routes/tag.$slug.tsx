import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { NewsCard } from "@/components/news/NewsCard";
import { editionLinks } from "@/data/edition-links";
import { publicFilters } from "@/data/public-filters";
import { publishedListOptions, publicationOptions } from "@/data/publication";
import { listPublicTags } from "@/data/search.functions";
import { publicPageHeaders } from "@/lib/public-cache";

export const Route = createFileRoute("/tag/$slug")({
  validateSearch: publicFilters,
  loaderDeps: ({ search }) => ({ lang: search.lang, page: search.page ?? 1 }),
  loader: async ({ params, context, deps }) => {
    const { slug } = params;
    if (slug.length > 300 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw notFound();
    const [topics, result, publication] = await Promise.all([
      context.queryClient.fetchQuery({
        queryKey: ["published-list", "tags", slug, ""],
        queryFn: () => listPublicTags({ data: { slug } }),
        staleTime: 30000,
      }),
      context.queryClient.fetchQuery(publishedListOptions({ ...deps, tag: slug })),
      context.queryClient.fetchQuery(publicationOptions(deps.lang === "en")),
    ]);
    if (!topics[0]) throw notFound();
    return {
      ...result,
      topic: topics[0],
      page: deps.page,
      english: deps.lang === "en",
      upgraded: publication.upgraded,
    };
  },
  headers: () => publicPageHeaders,
  head: ({ loaderData: data, params }) => ({
    meta: [
      { property: "og:locale", content: data?.english ? "en_IN" : "hi_IN" },
      {
        title:
          (data?.topic.name_hi ?? "") +
          (data?.english ? " News — Hindustan Janmat" : " की ख़बरें — हिन्दुस्तान जनमत"),
      },
      {
        name: "description",
        content: data?.english
          ? "Stories tagged " + data.topic.name_hi + " from Hindustan Janmat."
          : (data?.topic.name_hi ?? "") + " से जुड़ी ख़बरें पढ़ें।",
      },
    ],
    links: editionLinks(
      "/tag/" + encodeURIComponent(params.slug),
      !!data?.english,
      !!data?.upgraded,
      { page: data?.page ?? 1 },
    ),
  }),
  component: TagArchive,
});

function TagArchive() {
  const { articles, topic, english, page, pageSize, total } = Route.useLoaderData();
  const edition = english ? { lang: "en" as const } : {};
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <section className="container-news py-8" lang={english ? "en" : "hi"}>
      <div className="section-rule mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold leading-relaxed sm:text-3xl" lang="hi">
          {topic.name_hi}
        </h1>
        <Link
          className="text-sm font-semibold text-primary hover:underline"
          to="/search"
          search={{ ...edition, tag: topic.slug }}
        >
          {english ? "Search this topic" : "इस टैग में खोजें"}
        </Link>
      </div>
      <p className="mb-5 text-sm text-muted-foreground">
        {total} {english ? "stories" : "ख़बरें"}
      </p>
      {articles.length ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {articles.map((a, i) => (
            <NewsCard key={a.id} article={a} showExcerpt priority={i === 0} />
          ))}
        </div>
      ) : (
        <p>
          {english
            ? "No published English stories on this page."
            : "इस पन्ने पर अभी कोई प्रकाशित ख़बर नहीं है।"}
        </p>
      )}
      {(pages > 1 || page > 1) && (
        <nav
          aria-label={english ? "Archive pages" : "टैग के पन्ने"}
          className="my-8 flex items-center justify-center gap-4 text-sm"
        >
          {page > 1 && (
            <Link
              to="/tag/$slug"
              params={{ slug: topic.slug }}
              search={{ ...edition, page: Math.min(pages, page - 1) }}
              className="border px-3 py-2"
            >
              ← {english ? "Previous" : "पिछला"}
            </Link>
          )}
          <span>
            {page} / {pages}
          </span>
          {page < pages && (
            <Link
              to="/tag/$slug"
              params={{ slug: topic.slug }}
              search={{ ...edition, page: page + 1 }}
              className="border px-3 py-2"
            >
              {english ? "Next" : "अगला"} →
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}

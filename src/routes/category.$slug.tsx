import { publicFilters } from "@/data/public-filters";
import { cleanGeographicFilter } from "@/lib/cms/classification";
import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { NewsCard } from "@/components/news/NewsCard";
import { ShareButton } from "@/components/news/ShareButton";
import { editionLinks, editionPath, regionTitle } from "@/data/edition-links";
import { TrendingList } from "@/components/news/TrendingList";
import { getTrending } from "@/data/news";
import { publicationOptions, usePublication } from "@/data/publication";
import { LocationFilter } from "@/components/news/LocationFilter";

import { publishedListOptions } from "@/data/publication";
import { publicPageHeaders } from "@/lib/public-cache";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { absoluteSiteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/category/$slug")({
  validateSearch: publicFilters,
  loaderDeps: ({ search }) => ({
    lang: search.lang,
    page: search.page ?? 1,
    ...cleanGeographicFilter(search),
  }),
  loader: async ({ params, context, deps }) => {
    if (params.slug.length > 300) throw notFound();
    const [publication, result] = await Promise.all([
      context.queryClient.fetchQuery(publicationOptions(deps.lang === "en")),
      context.queryClient.fetchQuery(
        publishedListOptions({
          lang: deps.lang,
          category: params.slug,
          page: Math.max(1, Math.floor(deps.page)),
          ...cleanGeographicFilter(deps),
        }),
      ),
    ]);
    const category = publication.categories.find((c) => c.slug === params.slug);
    if (params.slug !== "latest" && !category) throw notFound();
    return {
      selection: { ...cleanGeographicFilter(deps), page: deps.page },
      upgraded: publication.upgraded,
      english: deps.lang === "en",
      slug: params.slug,
      category,
      ...result,
    };
  },
  headers: () => publicPageHeaders,
  head: ({ params, loaderData }) => {
    const path = "/category/" + encodeURIComponent(params.slug);
    const english = !!loaderData?.english;
    const location = regionTitle(loaderData?.selection ?? {}, english);
    const categoryTitle = loaderData?.english
      ? loaderData.category?.name_en || loaderData.category?.name_hi || "Latest English news"
      : params.slug === "latest"
        ? "ताज़ा ख़बरें"
        : loaderData?.category
          ? loaderData.category.name_hi
          : "समाचार खंड";
    const label = location ? location + " · " + categoryTitle : categoryTitle;
    return {
      meta: [
        { property: "og:type", content: "website" },
        { property: "og:locale", content: english ? "en_IN" : "hi_IN" },
        { name: "twitter:card", content: "summary_large_image" },
        { title: loaderData?.english ? label + " — Hindustan Janmat" : label + " — हिन्दुस्तान जनमत" },
        {
          name: "description",
          content: loaderData?.english
            ? "Read " + label + " from Hindustan Janmat."
            : `${label} — हिन्दुस्तान जनमत का समाचार खंड।`,
        },
        {
          property: "og:title",
          content: loaderData?.english ? label + " — Hindustan Janmat" : label + " — हिन्दुस्तान जनमत",
        },
        {
          property: "og:description",
          content: loaderData?.english
            ? "Read " + label + " from Hindustan Janmat."
            : `${label} की ख़बरें पढ़ें।`,
        },
        {
          property: "og:url",
          content: absoluteSiteUrl(editionPath(path, english, loaderData?.selection)),
        },
      ],
      links: editionLinks(path, english, !!loaderData?.upgraded, loaderData?.selection),
    };
  },
  component: CategoryPage,
});

function CategoryPage() {
  const { slug, category, english, ...initial } = Route.useLoaderData();
  const {
    page = 1,
    state = "",
    city = "",
    country = "",
    district = "",
    coverage = "",
  } = Route.useSearch();
  const { articles: list, total, pageSize } = initial;
  const navigate = useNavigate();
  const { articles } = usePublication(english);

  const categoryTitle = english
    ? category?.name_en || category?.name_hi || "Latest English news"
    : slug === "latest"
      ? "ताज़ा ख़बरें"
      : category
        ? category.name_hi
        : slug;
  const location = regionTitle(initial.selection, english);
  const title = location ? location + " · " + categoryTitle : categoryTitle;
  const [lead, ...rest] = list;

  return (
    <div lang={english ? "en" : "hi"} className="container-news py-8">
      <div className="section-rule mb-6 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <h1 className="text-2xl font-extrabold leading-relaxed sm:text-3xl">{title}</h1>
        <ShareButton
          path={editionPath("/category/" + encodeURIComponent(slug), english, initial.selection)}
          title={title}
        />
      </div>
      <p className="-mt-3 mb-6 text-sm text-muted-foreground">
        {total} {english ? "stories" : "ख़बरें"}
      </p>
      <LocationFilter
        english={english}
        state={state}
        city={city}
        country={country}
        district={district}
        coverage={coverage}
        onChange={(next) =>
          navigate({
            to: "/category/$slug",
            params: { slug },
            search: { lang: english ? "en" : undefined, page: 1, ...cleanGeographicFilter(next) },
          })
        }
      />
      {!lead ? (
        <p className="py-16 text-center text-muted-foreground">
          {english
            ? "There are no published English stories in this section yet."
            : "इस खंड में अभी कोई ख़बर नहीं है।"}
        </p>
      ) : (
        <div className="grid gap-10 lg:grid-cols-12">
          <div className={english ? "lg:col-span-12" : "lg:col-span-8"}>
            <NewsCard article={lead} showExcerpt priority />
            <div className="mt-10 grid gap-x-6 gap-y-8 sm:grid-cols-2">
              {rest.map((a) => (
                <NewsCard key={a.id} article={a} variant="compact" showExcerpt />
              ))}
            </div>
          </div>
          {!english && (
            <div className="lg:col-span-4 lg:border-l lg:border-border lg:pl-8">
              <TrendingList
                articles={getTrending(
                  6,
                  articles.filter((a) => !list.some((story) => story.id === a.id)),
                )}
              />
            </div>
          )}
        </div>
      )}
      <nav
        aria-label={english ? "Story pages" : "समाचार के पन्ने"}
        className="mt-8 flex items-center justify-between gap-4"
      >
        <Button
          variant="outline"
          disabled={page <= 1}
          onClick={() =>
            navigate({
              to: "/category/$slug",
              params: { slug },
              search: {
                lang: english ? "en" : undefined,
                country: country || undefined,
                district: district || undefined,
                coverage: coverage || undefined,
                state: state || undefined,
                city: city || undefined,
                page: Math.max(1, Math.floor(page)) - 1,
              },
            })
          }
        >
          <ChevronLeft />
          {english ? "Previous" : "पिछला"}
        </Button>
        <span className="text-sm">
          {Math.max(1, Math.floor(page))} / {Math.max(1, Math.ceil(total / pageSize))}
        </span>
        <Button
          variant="outline"
          disabled={page * pageSize >= total}
          onClick={() =>
            navigate({
              to: "/category/$slug",
              params: { slug },
              search: {
                lang: english ? "en" : undefined,
                country: country || undefined,
                district: district || undefined,
                coverage: coverage || undefined,
                state: state || undefined,
                city: city || undefined,
                page: Math.max(1, Math.floor(page)) + 1,
              },
            })
          }
        >
          {english ? "Next" : "अगला"}
          <ChevronRight />
        </Button>
      </nav>
    </div>
  );
}

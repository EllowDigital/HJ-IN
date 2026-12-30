import { cleanGeographicFilter } from "@/lib/cms/classification";
import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { NewsCard } from "@/components/news/NewsCard";
import { SectionHeader } from "@/components/news/SectionHeader";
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
  validateSearch: (
    s: Record<string, unknown>,
  ): {
    page?: number;
    country?: string | undefined;
    district?: string | undefined;
    coverage?: string | undefined;
    category?: string | undefined;
    state?: string | undefined;
    city?: string | undefined;
  } => ({
    ...cleanGeographicFilter(s),
    ...(typeof s["category"] === "string" && s["category"]
      ? { category: s["category"].slice(0, 300) }
      : {}),
    ...(typeof s["state"] === "string" && s["state"] ? { state: s["state"].slice(0, 80) } : {}),
    ...(typeof s["city"] === "string" && s["city"] ? { city: s["city"].slice(0, 80) } : {}),
    page: Math.max(1, Math.min(10001, Math.floor(Number(s["page"]) || 1))),
  }),
  loaderDeps: ({ search }) => ({ page: search.page ?? 1, ...cleanGeographicFilter(search) }),
  loader: async ({ params, context, deps }) => {
    const [publication,result]=await Promise.all([
      context.queryClient.ensureQueryData(publicationOptions()),
      context.queryClient.fetchQuery(publishedListOptions({
        category:params.slug,
        page:Math.max(1,Math.floor(deps.page)),
        ...cleanGeographicFilter(deps)
      }))
    ]);
    const category = publication.categories.find((c) => c.slug === params.slug);
    if (params.slug !== "latest" && !category) throw notFound();
    return { slug: params.slug, category, ...result };
  },
  headers:()=>publicPageHeaders,
  head: ({ params, loaderData }) => {
    const label =
      params.slug === "latest"
        ? "ताज़ा ख़बरें"
        : loaderData?.category
          ? loaderData.category.name_hi
          : "समाचार खंड";
    return {
      meta: [
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
        { title: `${label} — हिन्दुस्तान जनमत` },
        { name: "description", content: `${label} — हिन्दुस्तान जनमत का समाचार खंड।` },
        { property: "og:title", content: `${label} — हिन्दुस्तान जनमत` },
        { property: "og:description", content: `${label} की ख़बरें पढ़ें।` },
        {
          property: "og:url",
          content: absoluteSiteUrl(`/category/${encodeURIComponent(params.slug)}`),
        },
      ],
      links: [
        { rel: "canonical", href: absoluteSiteUrl(`/category/${encodeURIComponent(params.slug)}`) },
      ],
    };
  },
  component: CategoryPage,
});

function CategoryPage() {
  const { slug, category, ...initial } = Route.useLoaderData();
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
  const { articles } = usePublication();

  const title = slug === "latest" ? "ताज़ा ख़बरें" : category ? category.name_hi : slug;
  const [lead, ...rest] = list;

  return (
    <div className="container-news py-8">
      <SectionHeader title={title} slug={slug} share viewAll={false} />
      <p className="-mt-3 mb-6 text-sm text-muted-foreground">
        {total} {"ख़बरें"}
      </p>
      <LocationFilter
        state={state}
        city={city}
        country={country}
        district={district}
        coverage={coverage}
        onChange={(next) =>
          navigate({
            to: "/category/$slug",
            params: { slug },
            search: {
              page: 1,
              ...cleanGeographicFilter(next),
            },
          })
        }
      />
      {!lead ? (
        <p className="py-16 text-center text-muted-foreground">{"इस खंड में अभी कोई ख़बर नहीं है।"}</p>
      ) : (
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <NewsCard article={lead} showExcerpt priority />
            <div className="mt-10 grid gap-x-6 gap-y-8 sm:grid-cols-2">
              {rest.map((a) => (
                <NewsCard key={a.id} article={a} variant="compact" showExcerpt />
              ))}
            </div>
          </div>
          <div className="lg:col-span-4">
            <TrendingList articles={getTrending(6, articles.filter(a=>!list.some(story=>story.id===a.id)))} />
          </div>
        </div>
      )}
      <nav aria-label="समाचार के पन्ने" className="mt-8 flex items-center justify-between gap-4">
        <Button
          variant="outline"
          disabled={page <= 1}
          onClick={() =>
            navigate({
              to: "/category/$slug",
              params: { slug },
              search: {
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
          {"पिछला"}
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
          {"अगला"}
          <ChevronRight />
        </Button>
      </nav>
    </div>
  );
}

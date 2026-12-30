import { cleanGeographicFilter } from "@/lib/cms/classification";
import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { NewsCard } from "@/components/news/NewsCard";
import { SectionHeader } from "@/components/news/SectionHeader";
import { publishedListOptions } from "@/data/publication";
import { useServerFn } from "@tanstack/react-start";
import { recordSearch } from "@/lib/public-submissions.functions";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { publicationOptions, usePublication } from "@/data/publication";
import { LocationFilter } from "@/components/news/LocationFilter";
import { Button } from "@/components/ui/button";
import { absoluteSiteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/search")({
  validateSearch: (
    s: Record<string, unknown>,
  ): {
    q?: string;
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
    q:
      typeof s["q"] === "string"
        ? s["q"].slice(0, 120)
        : Number.isSafeInteger(s["q"])
          ? String(s["q"])
          : "",
    page: Math.max(1, Math.min(10001, Math.floor(Number(s["page"]) || 1))),
  }),
  loaderDeps: ({ search }) => ({
    q: search.q ?? "",
    page: search.page ?? 1,
    country: search.country,
    district: search.district,
    coverage: search.coverage,
    category: search.category,
    state: search.state,
    city: search.city,
  }),
  loader: async ({ context, deps }) => {
    const [,results]=await Promise.all([
      context.queryClient.ensureQueryData(publicationOptions()),
      context.queryClient.fetchQuery(publishedListOptions({
        q:deps.q.trim().slice(0,120),
        page:Math.max(1,Math.floor(deps.page)),
        ...cleanGeographicFilter(deps),
        ...(deps.category?{category:deps.category}:{})
      }))
    ]);
    return results;
  },
  head: () => ({
    meta: [
      { name: "robots", content: "noindex,follow" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "खोजें — हिन्दुस्तान जनमत" },
      { name: "description", content: "हिन्दुस्तान जनमत की ख़बरें खोजें।" },
      { property: "og:title", content: "खोजें — हिन्दुस्तान जनमत" },
      { property: "og:description", content: "हिन्दुस्तान जनमत की ख़बरें खोजें।" },
      { property: "og:url", content: absoluteSiteUrl("/search") },
    ],
    links: [{ rel: "canonical", href: absoluteSiteUrl("/search") }],
  }),
  component: SearchPage,
});

function SearchPage() {
  const {
    q = "",
    page = 1,
    state = "",
    city = "",
    country = "",
    district = "",
    coverage = "",
    category = "",
  } = Route.useSearch();
  const { categories } = usePublication();
  const result = Route.useLoaderData();
  const record = useServerFn(recordSearch);
  const navigate = useNavigate();
  const [value, setValue] = useState(q);
  useEffect(() => setValue(q), [q]);
  const results = result.articles;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) {
      void record().catch(() => {});
    }
    navigate({
      to: "/search",
      search: {
        q: value.trim().slice(0, 120),
        page: 1,
        country: country || undefined,
        district: district || undefined,
        coverage: coverage || undefined,
        category: category || undefined,
        state: state || undefined,
        city: city || undefined,
      },
    });
  };
  return (
    <div className="container-news py-8">
      <SectionHeader title={"खोज परिणाम"} />
      <form onSubmit={submit} className="reader-search">
        <input
          maxLength={120}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={"ख़बरें, शहर या विषय खोजें…"}
          aria-label={"खोजें"}
          className="min-w-0 flex-1 bg-transparent px-4 py-3 outline-none"
        />
        <Button type="submit" className="h-auto shrink-0 px-4">
          <Search className="h-4 w-4" />
          {"खोजें"}
        </Button>
      </form>
      <label className="mb-4 grid max-w-xl gap-2 text-sm font-semibold">
        {"श्रेणी"}
        <select
          className="min-w-0 border border-input bg-background p-2"
          value={category}
          onChange={(e) =>
            navigate({
              to: "/search",
              search: {
                q,
                page: 1,
                ...cleanGeographicFilter({ state, city, country, district, coverage }),
                category: e.target.value || undefined,
              },
            })
          }
        >
          <option value="">{"सभी श्रेणियाँ"}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name_hi}
            </option>
          ))}
        </select>
      </label>
      <LocationFilter
        state={state}
        city={city}
        country={country}
        district={district}
        coverage={coverage}
        onChange={(next) =>
          navigate({
            to: "/search",
            search: {
              q,
              page: 1,
              category: category || undefined,
              state: next.state || undefined,
              city: next.city || undefined,
              country: next.country || undefined,
              district: next.district || undefined,
              coverage: next.coverage || undefined,
            },
          })
        }
      />
      {(q || state || city || district || country || coverage || category) &&
        results.length === 0 && (
          <p className="text-muted-foreground">{"कोई परिणाम नहीं मिला। दूसरा शब्द आज़माएँ।"}</p>
        )}
      {(q || state || city || district || country || coverage || category) && (
        <p className="mb-5 text-sm text-muted-foreground">
          {result.total} {"ख़बरें"}
        </p>
      )}
      <div className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
        {results.map((a,i) => (
          <NewsCard key={a.id} article={a} priority={i===0} variant="compact" showExcerpt />
        ))}
      </div>
      <nav aria-label="खोज परिणाम के पन्ने" className="mt-8 flex items-center justify-between gap-4">
        <Button
          variant="outline"
          disabled={page <= 1}
          onClick={() =>
            navigate({
              to: "/search",
              search: {
                q,
                country: country || undefined,
                district: district || undefined,
                coverage: coverage || undefined,
                category: category || undefined,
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
          {Math.max(1, Math.floor(page))} / {Math.max(1, Math.ceil(result.total / result.pageSize))}
        </span>
        <Button
          variant="outline"
          disabled={page * result.pageSize >= result.total}
          onClick={() =>
            navigate({
              to: "/search",
              search: {
                q,
                country: country || undefined,
                district: district || undefined,
                coverage: coverage || undefined,
                category: category || undefined,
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

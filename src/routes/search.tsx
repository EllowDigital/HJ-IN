import { publicPageHeaders } from "@/lib/public-cache";
import { searchFilters } from "@/data/public-filters";
import { cleanGeographicFilter } from "@/lib/cms/classification";
import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { TagFilter } from "@/components/news/TagFilter";
import { AuthorFilter } from "@/components/news/AuthorFilter";
import { NewsCard } from "@/components/news/NewsCard";
import { publishedListOptions } from "@/data/publication";
import { useServerFn } from "@tanstack/react-start";
import { recordSearch } from "@/lib/public-submissions.functions";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { publicationOptions, usePublication } from "@/data/publication";
import { LocationFilter } from "@/components/news/LocationFilter";
import { Button } from "@/components/ui/button";
import { absoluteSiteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/search")({
  headers: () => publicPageHeaders,
  validateSearch: searchFilters,
  loaderDeps: ({ search }) => ({
    lang: search.lang,
    from: search.from,
    until: search.until,
    author: search.author,
    sort: search.sort,
    q: String(search.q ?? ""),
    page: search.page ?? 1,
    country: search.country,
    district: search.district,
    coverage: search.coverage,
    category: search.category,
    tag: search.tag,
    state: search.state,
    city: search.city,
  }),
  loader: async ({ context, deps }) => {
    const [, results] = await Promise.all([
      context.queryClient.fetchQuery(publicationOptions(deps.lang === "en")),
      context.queryClient.fetchQuery(
        publishedListOptions({
          lang: deps.lang,
          from: deps.from,
          until: deps.until,
          author: deps.author,
          sort: deps.sort,
          q: deps.q.trim().slice(0, 120),
          page: Math.max(1, Math.floor(deps.page)),
          ...cleanGeographicFilter(deps),
          ...(deps.tag ? { tag: deps.tag } : {}),
          ...(deps.category ? { category: deps.category } : {}),
        }),
      ),
    ]);
    return { ...results, english: deps.lang === "en" };
  },
  head: ({ loaderData }) => {
    const en = loaderData?.english;
    const title = en ? "Search — Hindustan Janmat" : "खोजें — हिन्दुस्तान जनमत";
    const description = en ? "Search news from Hindustan Janmat." : "हिन्दुस्तान जनमत की ख़बरें खोजें।";
    const href = absoluteSiteUrl(en ? "/search?lang=en" : "/search");
    return {
      meta: [
        { name: "robots", content: "noindex,follow" },
        { property: "og:type", content: "website" },
        { property: "og:locale", content: en ? "en_IN" : "hi_IN" },
        { name: "twitter:card", content: "summary_large_image" },
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: href },
      ],
      links: [{ rel: "canonical", href }],
    };
  },
  component: SearchPage,
});

function SearchPage() {
  const {
    q: rawTerm = "",
    page = 1,
    state = "",
    city = "",
    country = "",
    district = "",
    coverage = "",
    category = "",
  } = Route.useSearch();
  const current = Route.useSearch();
  const { lang, from, until, author, sort, tag } = current;
  const english = lang === "en";
  const q = String(rawTerm);
  const { categories, upgraded } = usePublication(english);
  const result = Route.useLoaderData();
  const record = useServerFn(recordSearch);
  const navigate = useNavigate();
  const [value, setValue] = useState(q);
  useEffect(() => setValue(q), [q]);
  const results = result.articles;
  const filtered = !!(
    q ||
    state ||
    city ||
    district ||
    country ||
    coverage ||
    category ||
    tag ||
    author ||
    from ||
    until
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) {
      void record().catch(() => {});
    }
    navigate({
      to: "/search",
      search: {
        lang,
        from,
        until,
        author,
        sort,
        q: value.trim().slice(0, 120),
        page: 1,
        country: country || undefined,
        district: district || undefined,
        coverage: coverage || undefined,
        tag,
        category: category || undefined,
        state: state || undefined,
        city: city || undefined,
      },
    });
  };
  return (
    <div className="container-news edition-page py-6">
      <h1 className="section-rule mb-6 text-2xl font-extrabold leading-relaxed sm:text-3xl">
        {english ? "Search results" : "खोज परिणाम"}
      </h1>
      <form onSubmit={submit} className="reader-search">
        <input
          maxLength={120}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={english ? "Search news, cities or topics…" : "ख़बरें, शहर या विषय खोजें…"}
          aria-label={english ? "Search" : "खोजें"}
          className="min-w-0 flex-1 bg-transparent px-4 py-3 outline-hidden"
        />
        <Button type="submit" className="h-auto shrink-0 px-4">
          <Search className="h-4 w-4" />
          {english ? "Search" : "खोजें"}
        </Button>
      </form>
      {upgraded && (
        <div className="hj-tools mb-4 border rounded">
          <select
            aria-label={english ? "Edition" : "भाषा"}
            value={lang ?? "hi"}
            onChange={(e) =>
              navigate({
                to: "/search",
                search: { ...current, lang: e.target.value === "en" ? "en" : undefined, page: 1 },
              })
            }
          >
            <option value="hi">हिन्दी</option>
            <option value="en">English</option>
          </select>
          {q && !tag && (
            <select
              aria-label={english ? "Sort results" : "क्रम बदलें"}
              value={sort ?? "latest"}
              onChange={(e) =>
                navigate({
                  to: "/search",
                  search: {
                    ...current,
                    sort: e.target.value === "relevance" ? "relevance" : undefined,
                    page: 1,
                  },
                })
              }
            >
              <option value="latest">{english ? "Latest" : "नवीनतम"}</option>
              <option value="relevance">{english ? "Relevance" : "प्रासंगिकता"}</option>
            </select>
          )}
          {(["from", "until"] as const).map((key) => (
            <label key={key}>
              {key === "from" ? (english ? "From" : "इस दिन से") : english ? "Through" : "इस दिन तक"}{" "}
              <input
                type="date"
                min={key === "until" ? from : undefined}
                max={key === "from" ? until : undefined}
                value={current[key] ?? ""}
                onChange={(e) =>
                  navigate({
                    to: "/search",
                    search: { ...current, [key]: e.target.value || undefined, page: 1 },
                  })
                }
              />
            </label>
          ))}
          {author && (
            <Button
              variant="outline"
              onClick={() =>
                navigate({ to: "/search", search: { ...current, author: undefined, page: 1 } })
              }
            >
              {english ? "Remove author filter" : "लेखक फ़िल्टर हटाएँ"}
            </Button>
          )}
        </div>
      )}
      {upgraded && (
        <AuthorFilter
          key={lang ?? "hi"}
          selected={author}
          english={english}
          onChange={(id) =>
            navigate({ to: "/search", search: { ...current, author: id, page: 1 } })
          }
        />
      )}
      <label className="mb-4 grid max-w-xl gap-2 text-sm font-semibold">
        {english ? "Category" : "श्रेणी"}
        <select
          className="min-w-0 border border-input bg-background p-2"
          value={category}
          onChange={(e) =>
            navigate({
              to: "/search",
              search: {
                lang,
                from,
                until,
                author,
                sort,
                q,
                page: 1,
                ...cleanGeographicFilter({ state, city, country, district, coverage }),
                tag,
                category: e.target.value || undefined,
              },
            })
          }
        >
          <option value="">{english ? "All categories" : "सभी श्रेणियाँ"}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {english ? c.name_en || c.name_hi : c.name_hi}
            </option>
          ))}
        </select>
      </label>
      <TagFilter
        english={english}
        selected={tag}
        onPick={(slug) =>
          navigate({ to: "/search", search: { ...current, tag: slug, sort: undefined, page: 1 } })
        }
      />
      <LocationFilter
        english={english}
        state={state}
        city={city}
        country={country}
        district={district}
        coverage={coverage}
        onChange={(next) =>
          navigate({
            to: "/search",
            search: {
              lang,
              from,
              until,
              author,
              sort,
              q,
              page: 1,
              tag,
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
      {filtered && results.length === 0 && (
        <p className="text-muted-foreground">
          {english
            ? "No published stories match your search."
            : "कोई परिणाम नहीं मिला। दूसरा शब्द आज़माएँ।"}
        </p>
      )}
      {filtered && (
        <p className="mb-5 text-sm text-muted-foreground">
          {result.total} {english ? "stories" : "ख़बरें"}
        </p>
      )}
      <div className="story-deck" data-count={results.length}>
        {results.map((a, i) => (
          <NewsCard key={a.id} article={a} priority={i === 0} variant="compact" showExcerpt />
        ))}
      </div>
      <nav
        aria-label={english ? "Search pages" : "खोज परिणाम के पन्ने"}
        className="mt-8 flex items-center justify-between gap-4"
      >
        <Button
          variant="outline"
          disabled={page <= 1}
          onClick={() =>
            navigate({
              to: "/search",
              search: {
                lang,
                from,
                until,
                author,
                sort,
                q,
                country: country || undefined,
                district: district || undefined,
                coverage: coverage || undefined,
                tag,
                category: category || undefined,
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
          {Math.max(1, Math.floor(page))} / {Math.max(1, Math.ceil(result.total / result.pageSize))}
        </span>
        <Button
          variant="outline"
          disabled={page * result.pageSize >= result.total}
          onClick={() =>
            navigate({
              to: "/search",
              search: {
                lang,
                from,
                until,
                author,
                sort,
                q,
                country: country || undefined,
                district: district || undefined,
                coverage: coverage || undefined,
                tag,
                category: category || undefined,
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

import { createFileRoute, notFound, Link, redirect } from "@tanstack/react-router";
import { authorPage } from "@/data/authors.functions";
import { publicPageHeaders } from "@/lib/public-cache";
import { editionLinks } from "@/data/edition-links";
import { publicFilters } from "@/data/public-filters";
import { NewsCard } from "@/components/news/NewsCard";
import { CheckCircle2 } from "lucide-react";
export const Route = createFileRoute("/author/$slug")({
  headers: () => publicPageHeaders,
  validateSearch: publicFilters,
  loaderDeps: ({ search }) => ({
    lang: search.lang,
    category: search.category,
    page: search.page ?? 1,
  }),
  loader: async ({ params, deps }) => {
    const a = await authorPage({ data: { slug: params.slug, ...deps } });
    if (!a) throw notFound();
    if (params.slug !== a.slug)
      throw redirect({
        to: "/author/$slug",
        params: { slug: a.slug },
        search: deps,
        statusCode: 301,
      });
    const links = editionLinks("/author/" + encodeURIComponent(a.slug), deps.lang === "en", true, {
      category: deps.category,
      page: deps.page,
    });
    return { ...a, links, english: deps.lang === "en" };
  },
  head: ({ loaderData: a }) =>
    a
      ? {
          meta: [
            { title: a.name + " — Hindustan Janmat" },
            { property: "og:type", content: "profile" },
            { property: "og:locale", content: a.english ? "en_IN" : "hi_IN" },
            { property: "og:title", content: a.name + " — Hindustan Janmat" },
            { property: "og:url", content: a.links[0]!.href },
            ...(a.photo ? [{ property: "og:image", content: a.photo }] : []),
            { name: "description", content: a.fields.intro || a.bio?.slice(0, 160) || a.name },
          ],
          links: a.links,
          scripts: [
            {
              type: "application/ld+json",
              children: JSON.stringify({
                "@context": "https://schema.org",
                "@type": "Person",
                name: a.name,
                jobTitle: a.designation,
                image: a.photo || undefined,
                sameAs: a.fields.social,
                description: a.fields.intro,
                knowsAbout: a.fields.expertise,
                url: a.links[0]!.href,
              }).replace(/</g, "\\u003c"),
            },
          ],
        }
      : {},
  component: Profile,
});
function Profile() {
  const a = Route.useLoaderData(),
    s = Route.useSearch(),
    navigate = Route.useNavigate();
  const page = s.page ?? 1,
    en = s.lang === "en";
  const f = a.fields;
  return (
    <div lang={s.lang ?? "hi"} className="container-news py-8">
      <section className="grid sm:grid-cols-[auto_minmax(0,1fr)] gap-6 border-b-2 pb-6">
        {a.photo ? (
          <img
            src={a.photo}
            alt=""
            width="124"
            height="124"
            className="size-32 object-cover rounded-full"
          />
        ) : (
          <span className="size-24 grid place-items-center bg-secondary rounded-full text-4xl">
            {a.name[0]}
          </span>
        )}
        <div className="space-y-3 max-w-3xl break-words">
          <h1 className="text-3xl font-bold">
            {a.name}{" "}
            {a.verified && <CheckCircle2 className="inline text-primary" aria-label="Verified" />}
          </h1>
          <p className="text-primary font-semibold">
            {[a.designation, f.city, f.district, f.state].filter(Boolean).join(" · ")}
          </p>
          <strong>{f.intro}</strong>
          <p className="whitespace-pre-wrap leading-8">{a.bio}</p>
          <p>{[f.expertise, f.beats, f.languages].filter(Boolean).join(" · ")}</p>
          <div className="flex gap-4 flex-wrap">
            {f.email && <a href={"mailto:" + f.email}>{f.email}</a>}
            {f.social.map((url) => (
              <a key={url} className="underline" href={url} rel="me noreferrer">
                {new URL(url).hostname}
              </a>
            ))}
          </div>
        </div>
      </section>
      <div className="hj-tools mb-6">
        <h2 className="font-bold text-xl mr-auto">
          {en ? "Published stories" : "प्रकाशित ख़बरें"} · {a.total}
        </h2>
        <select
          aria-label="Edition"
          value={s.lang ?? "hi"}
          onChange={(e) =>
            navigate({
              search: { ...s, page: 1, lang: e.target.value === "en" ? "en" : undefined },
            })
          }
        >
          <option value="hi">हिन्दी</option>
          <option value="en">English</option>
        </select>
        <select
          aria-label="Category"
          value={s.category ?? ""}
          onChange={(e) =>
            navigate({ search: { ...s, page: 1, category: e.target.value || undefined } })
          }
        >
          <option value="">{en ? "All categories" : "सभी श्रेणियाँ"}</option>
          {a.categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {en ? c.name_en : c.name_hi}
            </option>
          ))}
        </select>
        <Link to="/search" search={{ author: a.id, lang: s.lang }} className="underline">
          {en ? "Search stories" : "लेख खोजें"}
        </Link>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {a.articles.map((x) => (
          <NewsCard key={x.id} article={x} variant="compact" />
        ))}
      </div>
      {!a.articles.length && (
        <p>{en ? "No published stories for this selection." : "इस चयन में कोई प्रकाशित खबर नहीं है।"}</p>
      )}
      <div className="flex justify-between my-6">
        <button
          disabled={page === 1}
          onClick={() => navigate({ search: { ...s, page: page - 1 } })}
        >
          ← {en ? "Previous" : "पिछला"}
        </button>
        {page}
        <button
          disabled={page * 12 >= a.total}
          onClick={() => navigate({ search: { ...s, page: page + 1 } })}
        >
          {en ? "Next" : "अगला"} →
        </button>
      </div>
    </div>
  );
}

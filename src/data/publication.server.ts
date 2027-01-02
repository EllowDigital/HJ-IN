import { readDirectory } from "@/lib/read-directory.server";
import { subscriptionsReady } from "@/lib/cms/mail.server";
import { newsroomEnabled } from "@/lib/cms/desk.server";
import type { Editorial } from "@/lib/cms/desk";
import { withPhotos } from "@/lib/cms/profiles.server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { placeLabel, placeKey } from "./locations";
import { isArticleNumber } from "@/lib/share";
import type { Article } from "./news";
import { hindiPublicationFields, publicationSchema } from "@/lib/publication-settings";
import { mediaDeliveryUrl } from "@/lib/cms/cloudinary.server";
import {
  categoryDescendants,
  categoryAncestorIds,
  coverageSummary,
} from "@/lib/cms/classification";
import type { ArticleNode } from "@/lib/cms/content";
/** Anonymous, session-less client: public reads only see what row-level security allows. */
export function publicDb() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("समाचार सेवा से संपर्क नहीं हो सका।");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`)
          headers.delete("Authorization");
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}
/** Resolves a permanent story id to its current public address, or null when it is not published. */
export async function resolvePublishedId(id: string, legacy = false) {
  const db = publicDb();
  async function by(field: "id" | "article_number", value: string) {
    const select = db.from("articles").select("slug,article_number");
    const { data, error } = await (newsroomEnabled() ? select : select.eq("language", "hi"))
      .eq("status", "published")
      .lte("published_at", new Date().toISOString())
      .eq(field, value)
      .maybeSingle();
    if (error) throw new Error("ख़बर का पता नहीं मिला।");
    return data ? { slug: data.slug, articleNumber: data.article_number } : null;
  }
  if (!legacy) {
    if (isArticleNumber(id)) return by("article_number", id);
    const direct = await by("id", id);
    if (direct) return direct;
  }
  const { data, error } = await db
    .from("article_aliases")
    .select("article_id")
    .eq("kind", legacy ? "slug" : "uuid")
    .eq("alias", legacy ? id : id.toLowerCase())
    .maybeSingle();
  if (error) throw new Error("ख़बर का पता नहीं मिला।");
  return data ? by("id", data.article_id) : null;
}
export async function readPublication(
  filter: {
    number?: number;
    numbers?: number[];
    lang?: "hi" | "en" | undefined;
    author?: string | undefined;
    authorIds?: string[];
    from?: string | undefined;
    until?: string | undefined;
    sort?: "latest" | "relevance" | undefined;
    state?: string;
    city?: string;
    country?: string;
    district?: string;
    coverage?: string;
    q?: string;
    category?: string;
    tag?: string;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const db = publicDb();
  const upgraded = newsroomEnabled();
  const english = filter.lang === "en";
  const home = !filter.pageSize && !filter.number;
  const pageSize = filter.pageSize ?? 60;
  const from = ((filter.page ?? 1) - 1) * pageSize;
  const byCategory = Boolean(filter.category && filter.category !== "latest");
  const categoryQuery = () =>
    readDirectory(
      (first, last) =>
        db
          .from("categories")
          .select("id,slug,name_hi,name_en,parent_id")
          .eq("is_active", true)
          .order("display_order")
          .order("id")
          .range(first, last),
      "श्रेणियाँ उपलब्ध नहीं हैं।",
    );
  // Only a section filter needs the category tree before the story query can be written.
  const tree = byCategory ? await categoryQuery() : null;
  const category = tree?.find((c) => c.slug === filter.category);
  if (tree && !category)
    return {
      articles: [] as Article[],
      upgraded,
      acceptingSubscriptions: subscriptionsReady(),
      categories: tree,
      settings: null,
      breaking: [],
      truncated: false,
      total: 0,
    };
  const geo = Boolean(filter.country || filter.state || filter.district || filter.city);
  const multi = upgraded && !!filter.number;
  const byAuthor = upgraded && !!(filter.author || filter.authorIds?.length);
  const columns =
    "section:categories!articles_category_id_fkey!inner(is_active),id,language,slug,article_number,title,subtitle,excerpt,category_id,author_id,featured_media_id,location_scope,location_state,location_city,coverage_level,published_at,updated_at,is_featured,is_breaking,article_popularity(views),article_categories(category_id),article_locations(country,state,district,city),article_media(media_asset_id,purpose)" +
    (multi ? ",translation_group_id,editorial,article_authors(author_id,position,credit)" : "") +
    (byAuthor ? ",matches_author:article_authors!inner(author_id)" : "") +
    (filter.number ? ",content,social_media_id,seo_title,seo_description" : "") +
    (home || filter.number || filter.tag || filter.category
      ? ",article_tags(tags(name_hi,slug,is_active))"
      : "") +
    (filter.tag ? ",matches_tags:article_tags!inner(tags!inner(slug,is_active))" : "") +
    (category ? ",matches_categories:article_categories!inner(category_id)" : "") +
    (geo ? ",matches_locations:article_locations!inner(country,state,district,city)" : "");
  type PublicationRow = Database["public"]["Tables"]["articles"]["Row"] & {
    editorial?: Partial<Editorial>;
    article_authors?: { author_id: string; position: number; credit: string }[];
    article_popularity?: { views: number } | null;
    article_tags?: { tags: { name_hi: string; slug: string; is_active: boolean } | null }[];
    article_categories?: { category_id: string }[];
    article_media?: { media_asset_id: string; purpose: string }[];
    article_locations?: {
      country: string;
      state: string | null;
      district: string | null;
      city: string | null;
    }[];
  };
  let articleQuery = db
    .from("articles")
    .select(columns, { count: "exact" })
    .eq("section.is_active", true)
    .eq("status", "published")
    .lte("published_at", new Date().toISOString())
    .order("published_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + pageSize - 1);
  if (upgraded) articleQuery = articleQuery.or("language.eq.hi,edition_ready.eq.true");
  if (!filter.number || !upgraded)
    articleQuery = articleQuery.eq("language", english && upgraded ? "en" : "hi");
  if (!upgraded && english) articleQuery = articleQuery.eq("article_number", -1);
  if (!upgraded && (filter.author || filter.authorIds?.length))
    articleQuery = articleQuery.in("author_id", filter.authorIds ?? [filter.author!]);
  if (byAuthor)
    articleQuery = articleQuery.in(
      "matches_author.author_id",
      filter.authorIds ?? [filter.author!],
    );
  if (filter.tag)
    articleQuery = articleQuery
      .eq("matches_tags.tags.slug", filter.tag)
      .eq("matches_tags.tags.is_active", true);
  if (filter.from) articleQuery = articleQuery.gte("published_at", filter.from + "T00:00:00+05:30");
  if (filter.until)
    articleQuery = articleQuery.lt(
      "published_at",
      new Date(Date.parse(filter.until + "T00:00:00+05:30") + 86400000).toISOString(),
    );
  if (filter.numbers?.length) articleQuery = articleQuery.in("article_number", filter.numbers);
  if (filter.number) articleQuery = articleQuery.eq("article_number", filter.number);
  for (const field of ["country", "state", "district", "city"] as const)
    if (filter[field])
      articleQuery = articleQuery.eq(`matches_locations.${field}`, placeKey(filter[field]));
  if (filter.coverage === "local" || filter.coverage === "state")
    articleQuery = articleQuery.or(
      `coverage_level.eq.${filter.coverage},and(coverage_level.eq.none,location_scope.eq.${filter.coverage === "local" ? "city" : "state"})`,
    );
  else if (filter.coverage) {
    articleQuery = articleQuery.eq("coverage_level", filter.coverage);
    if (filter.coverage === "none") articleQuery = articleQuery.eq("location_scope", "none");
  }
  if (category && tree)
    articleQuery = articleQuery.in(
      "matches_categories.category_id",
      categoryDescendants(tree, category.id),
    );
  if (filter.q && isArticleNumber(filter.q.trim()))
    articleQuery = articleQuery.eq("article_number", Number(filter.q.trim()));
  else if (filter.q?.trim())
    articleQuery = articleQuery.textSearch("search_vector", filter.q.trim(), {
      config: "simple",
      type: "plain",
    });
  let ranked: { total: number; ids: string[] } | null = null;
  if (
    upgraded &&
    !filter.tag &&
    filter.sort === "relevance" &&
    filter.q?.trim() &&
    !isArticleNumber(filter.q.trim())
  ) {
    const location: Record<string, string> = {};
    for (const key of ["country", "state", "district", "city"] as const)
      if (filter[key]) location[key] = placeKey(filter[key]);
    if (filter.coverage) location["coverage"] = filter.coverage;
    const order: { data: unknown; error: unknown } = await db.rpc(
      "hj_rank" as never,
      {
        _q: filter.q.trim(),
        _lang: english ? "en" : "hi",
        _author: filter.author ?? null,
        _geo: location,
        _categories: category && tree ? categoryDescendants(tree, category.id) : null,
        _offset: from,
        _limit: pageSize,
        _from: filter.from ? filter.from + "T00:00:00+05:30" : null,
        _until: filter.until
          ? new Date(Date.parse(filter.until + "T00:00:00+05:30") + 86400000).toISOString()
          : null,
      } as never,
    );
    if (order.error || !order.data) throw new Error("Search unavailable.");
    ranked = order.data as { total: number; ids: string[] };
    articleQuery = articleQuery.in("id", ranked.ids).range(0, pageSize - 1);
  }
  const [initialArticles, breaking, settings, categories] = await Promise.all([
    articleQuery.returns<PublicationRow[]>(),
    home && !english
      ? db
          .from("breaking_news")
          .select("id,text_hi,link,starts_at,expires_at,display_order")
          .eq("is_active", true)
          .lte("starts_at", new Date().toISOString())
          .order("display_order")
          .limit(20)
      : { data: [], error: null },
    home
      ? db
          .from("site_settings")
          .select("setting_value,logo_media_id,favicon_media_id")
          .eq("setting_key", "publication")
          .maybeSingle()
      : { data: null, error: null },
    tree ?? categoryQuery(),
  ]);
  let articles = initialArticles;
  if (initialArticles.error?.code === "PGRST103") {
    const first = await articleQuery.range(0, 0).returns<PublicationRow[]>();
    if (first.error) throw new Error("ख़बरें लोड नहीं हो सकीं।");
    articles = { ...first, data: [] };
  }
  if (articles.error || breaking.error || settings.error) throw new Error("ख़बरें लोड नहीं हो सकीं।");
  if (ranked) {
    const order = ranked.ids;
    articles.count = ranked.total;
    articles.data.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }
  const authorIds = [
    ...new Set(
      articles.data.flatMap((a) => [
        ...(a.author_id ? [a.author_id] : []),
        ...(a.article_authors ?? []).map((c) => c.author_id),
      ]),
    ),
  ];
  const first = articles.data[0];
  const [authors, other] = await Promise.all([
    authorIds.length
      ? db.from("authors").select("id,name_hi,name_en,slug,avatar_media_id").in("id", authorIds)
      : { data: [], error: null },
    multi && first
      ? db
          .from("articles")
          .select(
            "language,slug,article_number,section:categories!articles_category_id_fkey!inner(is_active)",
          )
          .eq("section.is_active", true)
          .or("language.eq.hi,edition_ready.eq.true")
          .eq("translation_group_id", first.translation_group_id)
          .neq("id", first.id)
          .eq("status", "published")
          .lte("published_at", new Date().toISOString())
          .maybeSingle()
      : { data: null, error: null },
  ]);
  if (authors.error || other.error) throw new Error("Cannot load public credits.");
  const references = articles.data.flatMap((a) =>
    (a.article_media ?? [])
      .filter(
        (m) => m.purpose === "video" || (filter.number && ["body", "gallery"].includes(m.purpose)),
      )
      .map((m) => ({ ...m, article_id: a.id })),
  );
  const configuration = settings.data
    ? publicationSchema.safeParse({
        ...hindiPublicationFields(settings.data.setting_value),
        logo_media_id: settings.data.logo_media_id,
        favicon_media_id: settings.data.favicon_media_id,
      })
    : null;
  const branding = configuration?.success ? configuration.data : null;
  const ids = [
    ...new Set([
      ...articles.data.flatMap((a) =>
        [a.featured_media_id, filter.number ? a.social_media_id : null].filter((id): id is string =>
          Boolean(id),
        ),
      ),
      ...references.map((a) => a.media_asset_id),
      ...[branding?.logo_media_id, branding?.favicon_media_id].filter((id): id is string =>
        Boolean(id),
      ),
    ]),
  ];
  const media = ids.length
    ? await db
        .from("media_assets")
        .select("id,secure_url,alt_text_hi,caption_hi,credit,resource_type,duration")
        .in("id", ids)
        .limit(1000)
    : { data: [], error: null };
  if (media.error) throw new Error("समाचार का मीडिया उपलब्ध नहीं है।");
  const categoriesById = new Map(categories.map((c) => [c.id, c]));
  const authorsById = new Map(
    (filter.number
      ? await withPhotos(db, authors.data)
      : authors.data.map((x) => ({ ...x, photo: null }))
    ).map((p) => [p.id, p]),
  );
  const assets = new Map(media.data.map((a) => [a.id, a]));
  const videos = new Map(
    references.filter((v) => v.purpose === "video").map((v) => [v.article_id, v.media_asset_id]),
  );
  const featured = new Set(articles.data.map((a) => a.featured_media_id));
  const delivery = new Map<string, string>();
  const imageSets = new Map<string, string>();
  const lead = articles.data.find((a) => a.is_featured) ?? articles.data[0];
  await Promise.all(
    media.data.map(async (asset) => {
      const identity = [branding?.logo_media_id, branding?.favicon_media_id].includes(asset.id);
      const isFeatured = featured.has(asset.id);
      const main = filter.number ? 1200 : identity && !isFeatured ? 240 : 780;
      const mainUrl = await mediaDeliveryUrl(asset, main).catch(() => {
        console.warn("Unavailable public media identity", asset.id);
        return "";
      });
      if (!mainUrl) return;
      delivery.set(asset.id, mainUrl);
      if (!isFeatured || asset.resource_type !== "image") return;
      const widths =
        filter.number || asset.id === lead?.featured_media_id ? [400, 780, 1200] : [400, 780];
      const set = await Promise.all(
        widths.map(
          async (width) =>
            `${width === main ? mainUrl : await mediaDeliveryUrl(asset, width)} ${width}w`,
        ),
      );
      imageSets.set(asset.id, set.join(", "));
    }),
  );
  function normalized(node: unknown): ArticleNode {
    if (!node || typeof node !== "object") return { type: "paragraph" };
    const n = node as Record<string, unknown>;
    const result: ArticleNode = { type: String(n["type"] ?? "paragraph") };
    if (typeof n["text"] === "string") result.text = n["text"];
    const scalarAttrs = (attrs: unknown): Record<string, string | number | boolean | null> => {
      if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) return {};
      return Object.fromEntries(
        Object.entries(attrs).filter(
          (entry): entry is [string, string | number | boolean | null] =>
            entry[1] === null || ["string", "number", "boolean"].includes(typeof entry[1]),
        ),
      );
    };
    if (n["attrs"]) result.attrs = scalarAttrs(n["attrs"]);
    if (Array.isArray(n["marks"]))
      result.marks = n["marks"]
        .filter((mark) => mark && typeof mark === "object")
        .map((mark) => ({ type: String(mark.type), attrs: scalarAttrs(mark.attrs) }));
    if (n["type"] === "image") {
      const attrs = n["attrs"] as Record<string, unknown> | undefined;
      result.attrs = { ...scalarAttrs(attrs), src: delivery.get(String(attrs?.["mediaId"])) ?? "" };
    }
    if (Array.isArray(n["content"])) result.content = n["content"].map(normalized);
    return result;
  }
  function text(node: unknown): string {
    if (!node || typeof node !== "object") return "";
    const n = node as { text?: unknown; content?: unknown[] };
    return typeof n.text === "string"
      ? n.text
      : Array.isArray(n.content)
        ? n.content.map(text).join("")
        : "";
  }
  const rows: Article[] = articles.data.flatMap((a) => {
    const category = categoriesById.get(a.category_id ?? "");
    if (!category || !a.published_at) return [];
    const author = authorsById.get(a.author_id ?? "");
    const image = assets.get(a.featured_media_id ?? "");
    const content = a.content as {
      blocks?: unknown[];
      summary?: unknown;
      coverAlt?: unknown;
      coverCaption?: unknown;
    };
    const topics = (a.article_tags ?? [])
      .flatMap(({ tags: t }) => (t?.is_active ? [{ slug: t.slug, name_hi: t.name_hi }] : []))
      .sort((a, b) => a.name_hi.localeCompare(b.name_hi, "hi"));
    // Keep the public coverage fields available for matching related stories.
    // Older articles store their city and state on the article itself.
    const locations = a.article_locations?.length
      ? a.article_locations.map((l) => ({
          country: l.country,
          state: l.state ?? "",
          district: l.district ?? "",
          city: l.city ?? "",
        }))
      : a.location_city
        ? [{ country: "", state: a.location_state ?? "", district: "", city: a.location_city }]
        : [];
    const linked = assets.get(videos.get(a.id) ?? "");
    const video = linked?.resource_type === "video" ? linked : undefined;
    const body = (content?.blocks ?? []).map(text).filter(Boolean);
    const localName = (p: typeof author) =>
      a.language === "en" ? p?.name_en || p?.name_hi : p?.name_hi;
    const row: Article = {
      language: a.language === "en" ? "en" : "hi",
      ...(!multi && filter.number && author?.slug
        ? {
            credits: [
              {
                slug: author.slug,
                name: localName(author) ?? "",
                photo: author.photo ?? "",
                kind: "primary",
              },
            ],
          }
        : {}),
      ...(multi
        ? {
            credits: (a.article_authors ?? [])
              .sort((x, y) => x.position - y.position)
              .flatMap((c) => {
                const p = authorsById.get(c.author_id);
                return p
                  ? [
                      {
                        slug: p.slug,
                        name: localName(p) ?? "",
                        photo: p.photo ?? "",
                        kind: c.credit,
                      },
                    ]
                  : [];
              }),
            ...(other.data
              ? {
                  translation: {
                    language: other.data.language,
                    slug: other.data.slug,
                    articleNumber: other.data.article_number,
                  },
                }
              : {}),
            gallery: (a.editorial?.gallery ?? []).flatMap((id) => {
              const m = assets.get(id);
              const src = delivery.get(id);
              return src && m
                ? [
                    {
                      src,
                      alt: a.language === "en" ? a.title : m.alt_text_hi || a.title,
                      caption: a.language === "en" ? "" : (m.caption_hi ?? ""),
                      credit: m.credit ?? "",
                    },
                  ]
                : [];
            }),
            source: a.editorial?.source ?? "",
            canonical: a.editorial?.canonical ?? "",
            labels: a.editorial?.labels ?? [],
            related: a.editorial?.related ?? [],
            correction: a.editorial?.correction ?? "",
          }
        : {}),
      id: a.id,
      slug: a.slug,
      articleNumber: a.article_number,
      ...(video
        ? {
            isVideo: true,
            videoUrl: delivery.get(video.id) ?? "",
            videoDuration: `${Math.floor((video.duration ?? 0) / 60)}:${String(Math.floor((video.duration ?? 0) % 60)).padStart(2, "0")}`,
          }
        : {}),
      title: a.title,
      subtitle: a.subtitle ?? "",
      excerpt: a.excerpt ?? "",
      body,
      category: category.slug,
      categories: [
        ...new Set([
          category.slug,
          ...(a.article_categories ?? [])
            .map((link) => categoriesById.get(link.category_id)?.slug)
            .filter((slug): slug is string => Boolean(slug)),
        ]),
      ],
      categoryAncestors: categoryAncestorIds(
        categories,
        (a.article_categories ?? [{ category_id: a.category_id }]).map((link) => link.category_id),
      )
        .map((id) => categoriesById.get(id)?.slug)
        .filter((slug): slug is string => Boolean(slug)),
      tags: topics.map((t) => t.name_hi),
      ...(topics.length ? { topics } : {}),
      image: image ? (delivery.get(image.id) ?? "") : "",
      ...(image && imageSets.has(image.id) ? { imageSet: imageSets.get(image.id)! } : {}),
      imageCaption:
        a.editorial?.caption ||
        (typeof content?.coverCaption === "string" && content.coverCaption) ||
        (a.language === "hi" && image?.caption_hi) ||
        "",
      imageCredit: image?.credit ?? "",
      imageAlt:
        a.editorial?.alt ||
        (typeof content?.coverAlt === "string" && content.coverAlt) ||
        (a.language === "hi" && image?.alt_text_hi) ||
        a.title,
      author: localName(author) ?? "",
      ...(author?.photo ? { authorPhoto: author.photo } : {}),
      ...(locations.some((l) => l.district || l.city) ? { coverageLocations: locations } : {}),
      location: locations.length
        ? coverageSummary(locations, a.language === "en")
        : [a.location_city, a.location_state]
            .filter(Boolean)
            .map((v) => (a.language === "en" ? placeKey(v ?? "") : placeLabel(v)))
            .join(", "),
      publishedAt: a.published_at,
      readMins: Math.max(1, Math.ceil(body.join(" ").length / 1000)),
      isFeatured: a.is_featured,
      isBreaking: a.is_breaking,
      views: a.article_popularity?.views ?? 0,
      // Lists stay small; only the story page needs the full record.
      ...(filter.number
        ? {
            updatedAt: a.updated_at,
            summary: typeof content?.summary === "string" ? content.summary : "",
            socialImage: delivery.get(a.social_media_id ?? "") ?? "",
            structuredBody: (content?.blocks ?? []).map(normalized),
            seoTitle: a.seo_title || a.title,
            seoDescription: a.seo_description || a.excerpt || a.title,
          }
        : {}),
    };
    return [row];
  });
  return {
    articles: rows,
    upgraded,
    acceptingSubscriptions: subscriptionsReady(),
    categories,
    settings: branding
      ? {
          ...branding,
          social_links: branding.social_links as Record<string, string>,
          logo_url: delivery.get(branding.logo_media_id ?? "") ?? "",
          favicon_url: delivery.get(branding.favicon_media_id ?? "") ?? "",
        }
      : null,
    breaking: breaking.data.filter(
      (x) => !x.expires_at || new Date(x.expires_at).getTime() > Date.now(),
    ),
    truncated: (articles.count ?? 0) > from + articles.data.length,
    total: articles.count ?? articles.data.length,
  };
}

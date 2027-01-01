import { publicDb } from "./publication.server";
import { articleSharePath, articleCanonical, isArticleNumber, previewUrl } from "@/lib/share";
import { absoluteSiteUrl } from "@/lib/site-url";
import { newsroomEnabled } from "@/lib/cms/desk.server";
export function xml(text: string) {
  return Array.from(text)
    .filter(
      (c) =>
        c === "\t" ||
        c === "\n" ||
        c === "\r" ||
        (c.codePointAt(0)! >= 32 && !/[\ud800-\udfff\ufffe\uffff]/u.test(c)),
    )
    .join("")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
export const sitemapPaths = {
  sitemap: "/sitemap.xml",
  news: "/news-sitemap.xml",
  image: "/image-sitemap.xml",
} as const;
type Feed = keyof typeof sitemapPaths | "rss";
type Entry = {
  slug: string;
  language: string;
  article_number: number;
  title: string;
  published_at: string | null;
  updated_at: string;
  canonical?: string;
  featured_media_id?: string | null;
  social_media_id?: string | null;
};
const size = 500;
const namespace = "http://www.sitemaps.org/schemas/sitemap/0.9";
const invalid = (status: number) =>
  new Response(status === 404 ? "Not found" : "Feed unavailable", {
    status,
    headers: { "Cache-Control": "no-store" },
  });

function documentResponse(body: string, rss = false) {
  return new Response('<?xml version="1.0" encoding="UTF-8"?>' + body, {
    headers: {
      "Content-Type": rss ? "application/rss+xml; charset=utf-8" : "application/xml; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}

// Regenerate from the anonymous publication view on every read, including cron
// releases and withdrawals. Split large collections into independent bounded requests.
export async function feed(kind: Feed, request: Request) {
  const params = new URL(request.url).searchParams;
  const part = params.get("part");
  const rss = kind === "rss",
    news = kind === "news",
    image = kind === "image";
  if (part !== null && (rss || !/^[1-9]\d{0,4}$/.test(part) || Number(part) > 50000))
    return invalid(404);
  const offset = (Number(part || 1) - 1) * size;
  const lang = params.get("lang") === "en" ? "en" : "hi";
  const now = new Date();
  const start = new Date(now.getTime() - 48 * 3600000);
  const upgraded = newsroomEnabled();
  const columns =
    "slug,language,article_number,title,published_at,updated_at,section:categories!articles_category_id_fkey!inner(is_active)" +
    (upgraded ? ",canonical:editorial->>canonical" : "") +
    (image ? ",featured_media_id,social_media_id" : "");
  let result;
  try {
    let query = publicDb()
      .from("articles")
      .select(columns, !rss && !part ? { count: "exact" } : {})
      .eq("status", "published")
      .eq("section.is_active", true)
      .lte("published_at", now.toISOString());
    if (rss) query = query.eq("language", lang);
    query = upgraded
      ? query.or("language.eq.hi,edition_ready.eq.true")
      : query.eq("language", "hi");
    if (news) query = query.gte("published_at", start.toISOString());
    if (image) query = query.or("featured_media_id.not.is.null,social_media_id.not.is.null");
    if (news || rss) query = query.order("published_at", { ascending: false });
    result = await query
      .order("article_number", { ascending: !news && !rss })
      .range(offset, offset + (rss ? 50 : size) - 1)
      .returns<Entry[]>();
  } catch {
    return invalid(503);
  }
  const { data, count, error } = result;
  if (error) return invalid(error.code === "PGRST103" ? 404 : 503);
  if (part && !data.length) return invalid(404);
  if (!rss && !part && count !== null && count !== undefined && count > size) {
    const parts = Math.ceil(count / size);
    if (parts > 50000 || data.length < size) return invalid(503);
    const index = Array.from(
      { length: parts },
      (_, i) =>
        "<sitemap><loc>" +
        xml(absoluteSiteUrl(sitemapPaths[kind] + "?part=" + (i + 1))) +
        "</loc></sitemap>",
    );
    return documentResponse(
      '<sitemapindex xmlns="' + namespace + '">' + index.join("") + "</sitemapindex>",
    );
  }
  const entries: string[] = [];
  const seen = new Set<string>();
  for (const item of data) {
    if (
      !item.published_at ||
      !item.title?.trim() ||
      !item.slug ||
      !/^[-\p{L}\p{M}\p{N}_]{1,300}$/u.test(item.slug) ||
      !isArticleNumber(String(item.article_number)) ||
      !Number.isSafeInteger(item.article_number) ||
      !["hi", "en"].includes(item.language) ||
      (!upgraded && item.language !== "hi") ||
      (rss && item.language !== lang)
    )
      continue;
    const published = Date.parse(item.published_at);
    if (
      !Number.isFinite(published) ||
      published > now.getTime() ||
      (news && published < start.getTime())
    )
      continue;
    const a = { slug: item.slug, articleNumber: item.article_number, canonical: item.canonical };
    const url = absoluteSiteUrl(articleSharePath(a));
    if ((!rss && url !== articleCanonical(a)) || url.length > 2048 || seen.has(url)) continue;
    seen.add(url);
    const loc = xml(url),
      title = xml(item.title);
    const modified = Date.parse(item.updated_at) >= published ? item.updated_at : item.published_at;
    if (rss) {
      entries.push(
        "<item><title>" +
          title +
          "</title><link>" +
          loc +
          "</link><guid>" +
          absoluteSiteUrl("/n/" + item.article_number) +
          "</guid><pubDate>" +
          new Date(published).toUTCString() +
          "</pubDate></item>",
      );
      continue;
    }
    if (image && !item.social_media_id && !item.featured_media_id) continue;
    const detail = news
      ? "<news:news><news:publication><news:name>Hindustan Janmat</news:name><news:language>" +
        item.language +
        "</news:language></news:publication><news:publication_date>" +
        xml(item.published_at) +
        "</news:publication_date><news:title>" +
        title +
        "</news:title></news:news>"
      : image
        ? "<image:image><image:loc>" +
          xml(previewUrl(a.articleNumber, modified)) +
          "</image:loc></image:image>"
        : "";
    entries.push(
      "<url><loc>" + loc + "</loc><lastmod>" + xml(modified) + "</lastmod>" + detail + "</url>",
    );
  }
  if (rss)
    return documentResponse(
      '<rss version="2.0"><channel><title>Hindustan Janmat</title><link>' +
        absoluteSiteUrl(lang === "en" ? "/?lang=en" : "/") +
        "</link><description>Latest news</description><language>" +
        lang +
        "</language>" +
        entries.join("") +
        "</channel></rss>",
      true,
    );
  if (kind === "sitemap" && !offset) {
    entries.push("<url><loc>" + absoluteSiteUrl("/") + "</loc></url>");
    if (upgraded) entries.push("<url><loc>" + absoluteSiteUrl("/?lang=en") + "</loc></url>");
  }
  return documentResponse(
    '<urlset xmlns="' +
      namespace +
      '" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">' +
      entries.join("") +
      "</urlset>",
  );
}

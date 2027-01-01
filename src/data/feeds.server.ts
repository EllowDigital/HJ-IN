import { publicDb } from "./publication.server";
import { canonicalSlug } from "@/lib/share";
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
export async function feed(kind: "sitemap" | "news" | "rss", request: Request) {
  const db = publicDb(),
    lang = new URL(request.url).searchParams.get("lang") === "en" ? "en" : "hi";
  const news = kind === "news",
    rss = kind === "rss";
  const max = news ? 1000 : rss ? 50 : 50000;
  const entries: string[] = [];
  for (let i = 0; i < max; i += 500) {
    let query = db
      .from("articles")
      .select("slug,language,article_number,title,published_at,updated_at")
      .eq("status", "published")
      .lte("published_at", new Date().toISOString())
      .order("published_at", { ascending: false })
      .order("id")
      .range(i, Math.min(max, i + 500) - 1);
    if (rss) query = query.eq("language", lang);
    if (!newsroomEnabled()) query = query.eq("language", "hi");
    else query = query.or("language.eq.hi,edition_ready.eq.true");
    if (news) query = query.gte("published_at", new Date(Date.now() - 48 * 3600000).toISOString());
    const { data, error } = await query;
    if (error?.code === "PGRST103" && i > 0) break;
    if (error) return new Response("Feed unavailable", { status: 503 });
    for (const item of data) {
      if (!item.published_at) continue;
      const loc = xml(
        absoluteSiteUrl(
          "/news/" +
            encodeURIComponent(
              canonicalSlug({ slug: item.slug, articleNumber: item.article_number }),
            ),
        ),
      );
      const title = xml(item.title);
      entries.push(
        rss
          ? "<item><title>" +
              title +
              "</title><link>" +
              loc +
              "</link><guid>" +
              absoluteSiteUrl("/n/" + item.article_number) +
              "</guid><pubDate>" +
              new Date(item.published_at).toUTCString() +
              "</pubDate></item>"
          : "<url><loc>" +
              loc +
              "</loc><lastmod>" +
              item.updated_at +
              "</lastmod>" +
              (news
                ? "<news:news><news:publication><news:name>Hindustan Janmat</news:name><news:language>" +
                  item.language +
                  "</news:language></news:publication><news:publication_date>" +
                  item.published_at +
                  "</news:publication_date><news:title>" +
                  title +
                  "</news:title></news:news>"
                : "") +
              "</url>",
      );
    }
    if (data.length < 500) break;
  }
  const body = rss
    ? '<rss version="2.0"><channel><title>Hindustan Janmat</title><link>' +
      absoluteSiteUrl(lang === "en" ? "/?lang=en" : "/") +
      "</link><description>Latest news</description><language>" +
      lang +
      "</language>" +
      entries.join("") +
      "</channel></rss>"
    : '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">' +
      entries.join("") +
      "</urlset>";
  return new Response('<?xml version="1.0" encoding="UTF-8"?>' + body, {
    headers: {
      "Content-Type": rss ? "application/rss+xml; charset=utf-8" : "application/xml; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

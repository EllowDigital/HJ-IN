// Exercise the local production handler without contacting Supabase or a provider.
import { JSDOM } from "jsdom";
import { exportSitemaps } from "./generate-sitemaps.mjs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync, readdirSync } from "node:fs";

const output = resolve(process.argv[2] ?? ".");
const functions = resolve(output, ".netlify/functions-internal");
const manifest = JSON.parse(readFileSync(resolve(functions, "nitro.json"), "utf8"));
assert.equal(manifest.preset, "netlify");
const api = "http://127.0.0.1:59987";
Object.assign(process.env, {
  SUPABASE_URL: api,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_test",
  SERVICE_ROLE_KEY: "",
  CLOUDINARY_CLOUD_NAME: "fixture",
  CLOUDINARY_API_KEY: "local",
  CLOUDINARY_API_SECRET: "test-signatures-only",
  NEWSROOM_V2: "true",
  MAIL_ENABLED: "false",
  NEWSLETTERS_ENABLED: "false",
  RESEND_API_KEY: "",
  MAIL_LINK_SECRET: "",
  MAIL_JOB_TOKEN: "",
  RESEND_WEBHOOK_SECRET: "",
});
const now = new Date(Date.now() - 60000).toISOString();
const topic = { name_hi: "लखनऊ", slug: "lucknow", is_active: true };
const profiles = {
  whatsapp: "https://wa.me/0000000000",
  x: "https://x.com/fixture",
  instagram: "https://www.instagram.com/fixture",
  facebook: "https://www.facebook.com/fixture",
  youtube: "https://www.youtube.com/@fixture",
  telegram: "https://t.me/fixture",
  linkedin: "https://www.linkedin.com/company/fixture",
};
const rows = ["hi", "en"].map((language, i) => ({
  id: "00000000-0000-4000-8000-00000000000" + (i + 1),
  article_number: 1007 + i,
  slug: i ? "english" : "fixture",
  title: i ? "English news & updates" : "समाचार & News",
  language,
  seo_title: i ? "News today" : "आज की खबर",
  seo_description: i ? "Edition summary" : "आज का समाचार",
  updated_at: now,
  published_at: now,
  category_id: "cat",
  translation_group_id: "group",
  article_categories: [{ category_id: "cat" }],
  article_tags: [
    { tags: topic },
    { tags: { slug: "inactive", name_hi: "निष्क्रिय", is_active: false } },
  ],
  article_locations: [],
  article_media: [],
  article_authors: [],
  content: { blocks: [{ type: "paragraph", content: [{ text: "News", type: "text" }] }] },
  featured_media_id: i ? null : "cover",
}));
const rendition = (id) => ({
  resource_type: "image",
  secure_url:
    "https://res.cloudinary.com/fixture/image/authenticated/v42/HindustanJanmat/2027/January/" +
    id +
    ".jpg",
});
rows[0].social = rendition("missing");
rows[0].cover = rendition("cover");
const sample = readFileSync("src/assets/press-card.jpg");
const requested = [];
let inventory = rows;
const calls = [];
const unexpected = [];
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const p = url.searchParams;
  if (request.method === "GET" && url.origin === "https://res.cloudinary.com") {
    requested.push(url.pathname);
    if (
      request.redirect !== "error" ||
      !url.pathname.includes("c_fill,g_auto,h_630,w_1200,f_jpg,q_82") ||
      !url.pathname.includes("/s--")
    )
      unexpected.push(url.pathname);
    if (url.pathname.endsWith("/missing.jpg")) return new Response(null, { status: 404 });
    return new Response(sample, { headers: { "Content-Type": "image/jpeg" } });
  }
  if (request.method === "GET" && url.origin === api) {
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "tags") {
      assert.equal(p.get("is_active"), "eq.true");
      assert.match(p.get("select") ?? "", /article_tags!inner/);
      return Response.json(!p.has("slug") || p.get("slug") === "eq." + topic.slug ? [topic] : []);
    }
    if (table === "categories")
      return Response.json([
        { id: "cat", name_en: "Local", name_hi: "स्थानीय", slug: "local", is_active: true },
      ]);
    if (table === "site_settings")
      return Response.json([
        {
          setting_value: {
            name_hi: "हिन्दुस्तान जनमत",
            tagline: "",
            social_links: profiles,
            contact_email: "",
            contact_phone: "",
            address: "",
            seo_description: "",
            footer: "",
          },
          logo_media_id: null,
          favicon_media_id: null,
        },
      ]);
    if (["breaking_news", "media_assets"].includes(table)) return Response.json([]);
    if (table === "articles") {
      calls.push(p);
      const filtered = inventory.filter(
        (a) =>
          (!p.has("matches_tags.tags.slug") ||
            p.get("matches_tags.tags.slug") === "eq." + topic.slug) &&
          (!p.has("language") || p.get("language") === "eq." + a.language) &&
          (!p.has("translation_group_id") ||
            p.get("translation_group_id") === "eq." + a.translation_group_id) &&
          (!p.has("article_number") || p.get("article_number") === "eq." + a.article_number) &&
          p.get("id") !== "neq." + a.id,
      );
      const from = Number(p.get("offset") ?? 0),
        to = from + Number(p.get("limit") ?? 500);
      const page = filtered.slice(from, to);
      return Response.json(page, {
        headers: {
          "content-range": from + "-" + Math.max(0, from + page.length - 1) + "/" + filtered.length,
        },
      });
    }
  }
  unexpected.push(url.pathname);
  throw new Error("Outside the local fixture");
};
const { default: handler } = await import(
  pathToFileURL(resolve(functions, manifest.serverEntry)).href
);
async function route(path, status, method = "GET", agent = "local") {
  const result = await handler(
    new Request("https://example.invalid" + path, {
      method,
      headers: { "user-agent": agent, accept: "*/*" },
    }),
  );
  assert.equal(result.status, status, path + " returned HTTP " + result.status);
  console.log(method, path, status);
  return result;
}
for (const path of [
  "/sitemap.xml",
  "/news-sitemap.xml",
  "/image-sitemap.xml",
  "/rss.xml",
  "/rss.xml?lang=en",
]) {
  const res = await route(path, 200);
  assert.match(res.headers.get("content-type") ?? "", /xml/);
  const body = await res.text();
  assert.match(body, /^<\?xml /);
  assert.match(body, path.endsWith("en") ? /\/news\/english-1008/ : /\/news\/fixture-1007/);
  if (path.includes("image-sitemap")) assert.match(body, /\/share\/1007\.jpg\?v=/);
  assert.ok(!body.includes("<html"));
  if (path.includes("rss")) {
    const language = path.endsWith("en") ? "en" : "hi";
    assert.ok(body.includes("<language>" + language + "</language>"));
    assert.equal(calls.at(-1).get("language"), "eq." + language);
  }
}
assert.equal(calls.length, 5);
for (const query of calls) {
  assert.equal(query.get("status"), "eq.published");
  assert.ok(query.get("published_at")?.startsWith("lte."));
  assert.ok(query.get("or")?.includes("edition_ready.eq.true"));
}
// Crawler-visible HTML from the actual production server. No client JS is executed.
for (const agent of [
  "WhatsApp/2.24",
  "facebookexternalhit/1.1",
  "Twitterbot/1.0",
  "TelegramBot",
  "LinkedInBot",
]) {
  for (const article of rows) {
    const path = "/news/" + article.slug + "-" + article.article_number;
    const res = await route(path, 200, "GET", agent);
    const dom = new JSDOM(await res.text());
    const doc = dom.window.document;
    const tag = (name) => {
      const tags = doc.head.querySelectorAll(
        'meta[property="' + name + '"],meta[name="' + name + '"]',
      );
      assert.equal(tags.length, 1, agent + " " + name);
      return tags[0].content;
    };
    assert.equal(doc.documentElement.lang, article.language);
    const chip = doc.querySelector('main nav a[href^="/tag/"]');
    assert.equal(chip?.textContent, topic.name_hi);
    assert.equal(chip.getAttribute("lang"), "hi");
    assert.equal(
      chip.getAttribute("href"),
      "/tag/lucknow" + (article.language === "en" ? "?lang=en" : ""),
    );
    assert.equal(doc.querySelector('main a[href^="/tag/inactive"]'), null);
    assert.equal(tag("og:title"), article.seo_title);
    assert.equal(tag("og:description"), article.seo_description);
    assert.equal(tag("og:type"), "article");
    assert.equal(tag("twitter:card"), "summary_large_image");
    assert.equal(tag("og:url"), "https://hindustanjanmat.com" + path);
    const bars = [...doc.querySelectorAll("main .share-actions")];
    assert.equal(bars.length, 2);
    const actions = bars.flatMap((bar) => [...bar.querySelectorAll("a[data-platform]")]);
    const accounts = [...doc.querySelectorAll("footer .social-links a[data-platform]")];
    for (const bar of bars)
      assert.deepEqual(
        [...bar.querySelectorAll("a")].map((a) => a.dataset.platform),
        ["whatsapp", "facebook", "x", "telegram", "linkedin"],
      );
    assert.equal(accounts.length, Object.keys(profiles).length);
    for (const a of [...actions, ...accounts]) {
      assert.ok(a.querySelector('svg[aria-hidden="true"]'));
      assert.ok(a.getAttribute("aria-label"));
      assert.equal(a.textContent.trim(), "");
    }
    for (const a of accounts) assert.equal(a.href, profiles[a.dataset.platform]);
    for (const a of actions) assert.ok(decodeURIComponent(a.href).includes(tag("og:url")));
    assert.equal(doc.querySelector('link[rel="canonical"]').href, tag("og:url"));
    assert.equal(doc.querySelectorAll("link[hreflang]").length, 2);
    const image = new URL(tag("og:image"));
    assert.equal(image.origin, "https://hindustanjanmat.com");
    assert.equal(tag("twitter:image"), image.href);
    const schemas = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(
      (node) => JSON.parse(node.textContent)["@type"],
    );
    assert.ok(schemas.includes("NewsArticle") && schemas.includes("BreadcrumbList"));
    const jpeg = await route(image.pathname + image.search, 200, "GET", agent);
    assert.equal(jpeg.headers.get("content-type"), "image/jpeg");
    const bytes = Buffer.from(await jpeg.arrayBuffer());
    assert.ok(bytes.length > 1000 && bytes[0] === 255 && bytes[1] === 216);
    dom.window.close();
  }
}
assert.equal(requested.filter((path) => path.endsWith("missing.jpg")).length, 5);
assert.equal(requested.filter((path) => path.endsWith("cover.jpg")).length, 5);
assert.deepEqual(requested[0].endsWith("missing.jpg"), true);
assert.deepEqual(requested[1].endsWith("cover.jpg"), true);
// The production loader must apply the filters before slicing the results.
for (const row of rows) {
  const suffix = row.language === "en" ? "?lang=en" : "";
  for (const path of [
    "/tag/lucknow" + suffix,
    "/search?tag=lucknow&q=" +
      encodeURIComponent(row.language === "en" ? "English" : "समाचार") +
      (suffix ? "&lang=en" : ""),
    "/category/local" + suffix,
  ]) {
    const start = calls.length;
    const dom = new JSDOM(await (await route(path, 200)).text());
    const { document } = dom.window;
    assert.equal(document.documentElement.lang, row.language);
    assert.equal(document.querySelectorAll("main").length, 1);
    const links = [...document.querySelectorAll('main a[href^="/news/"]')].map((x) =>
      x.getAttribute("href"),
    );
    assert.ok(
      links.includes("/news/" + row.slug + "-" + row.article_number),
      path + " missing story",
    );
    assert.ok(
      !links.some((link) => link.endsWith(row.language === "en" ? "-1007" : "-1008")),
      path + " mixed editions",
    );
    const query = calls
      .slice(start)
      .find((q) =>
        q.has(
          path.startsWith("/category")
            ? "matches_categories.category_id"
            : "matches_tags.tags.slug",
        ),
      );
    assert.ok(query, path + " missing filter");
    assert.equal(query.get("status"), "eq.published");
    assert.equal(query.get("language"), "eq." + row.language);
    assert.ok(query.get("published_at")?.startsWith("lte."));
    if (!path.startsWith("/category")) {
      assert.equal(query.get("matches_tags.tags.slug"), "eq.lucknow");
      assert.equal(query.get("matches_tags.tags.is_active"), "eq.true");
      assert.match(query.get("select"), /matches_tags:article_tags!inner\(tags!inner/);
    }
    if (path.startsWith("/search")) assert.ok(query.has("search_vector"));
    if (path.startsWith("/tag")) {
      assert.equal(document.querySelector("main h1")?.textContent, topic.name_hi);
      assert.equal(
        document.querySelector('link[rel="canonical"]').href,
        "https://hindustanjanmat.com" + path,
      );
      assert.equal(document.querySelectorAll("main article").length, 1);
    }
    dom.window.close();
  }
}
await route("/tag/no-such-topic", 404);
const mainPage = new JSDOM(await (await route("/", 200)).text());
const structured = [
  ...mainPage.window.document.querySelectorAll('script[type="application/ld+json"]'),
].flatMap((s) => JSON.parse(s.textContent)["@type"]);
assert.ok(["WebSite", "Organization"].every((schema) => structured.includes(schema)));
mainPage.window.close();
await route("/share/8888.jpg", 404);
await route("/share/invalid.jpg", 404);
await route("/share/1007.jpg", 200, "HEAD");
await route("/api/mail-worker", 401, "POST");
await route("/api/resend", 503, "POST");
await route("/api/subscription", 400);
await route("/api/subscription", 400, "POST");
// Exercise the final reader layout with more coverage than fits in the related list.
const englishTag = { tags: { slug: "sbi", name_hi: "SBI", is_active: true } };
inventory = [
  { ...rows[0], article_tags: [englishTag] },
  rows[1],
  ...Array.from({ length: 10 }, (_, i) => ({
    ...rows[0],
    id: "00000000-0000-4000-8000-00000000001" + i,
    article_number: 1100 + i,
    slug: "coverage",
    title: "समाचार " + i,
    translation_group_id: "story-" + i,
    article_tags: i === 0 ? [englishTag] : [],
    article_popularity: { views: 10 + i },
  })),
];
const reader = new JSDOM(await (await route("/news/fixture-1007", 200)).text());
const page = reader.window.document;
assert.equal(page.querySelector('main nav a[href="/tag/sbi"]')?.getAttribute("lang"), "en");
assert.equal(page.querySelector(".reader-layout")?.dataset.rails, "2");
assert.equal(
  page.querySelector(".picks-related h3 a")?.getAttribute("href"),
  "/news/coverage-1100",
);
const picks = [...page.querySelectorAll(".reader-picks h3 a, .story-deck h3 a")].map((a) =>
  a.getAttribute("href"),
);
assert.equal(picks.length, 10);
assert.equal(new Set(picks).size, 10);
assert.ok(picks.every((href) => href.startsWith("/news/coverage-")));
reader.window.close();
const snapshots = resolve(output, ".output", "sitemap-test");
inventory = Array.from({ length: 505 }, (_, i) => ({ ...rows[0], article_number: 2000 + i }));
await exportSitemaps(snapshots);
const readMap = (name) => readFileSync(resolve(snapshots, name), "utf8");
assert.match(readMap("sitemap.xml"), /part=2/);
assert.match(readMap("sitemap-2.xml"), /fixture-2504/);
inventory = rows;
await exportSitemaps(snapshots);
assert.doesNotMatch(readMap("sitemap.xml"), /fixture-2504/);
assert.ok(!readdirSync(snapshots).includes("sitemap-2.xml"));
assert.equal(unexpected.length, 0);
const dist = resolve(output, "dist");
const scripts = readdirSync(dist, { recursive: true }).filter((f) => f.endsWith(".js"));
assert.ok(scripts.length > 0);
for (const file of scripts) {
  const code = readFileSync(resolve(dist, file), "utf8");
  assert.ok(
    !/RESEND_API_KEY|RESEND_WEBHOOK_SECRET|MAIL_JOB_TOKEN|SERVICE_ROLE_KEY|CLOUDINARY_API_SECRET|LOVABLE_API_KEY|MAIL_LINK_SECRET/.test(
      code,
    ),
    "Server setting in " + file,
  );
}
console.log(scripts.length, "client scripts checked for server setting names");

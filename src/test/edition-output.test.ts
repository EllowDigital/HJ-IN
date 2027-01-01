import { afterEach, describe, it, expect, vi } from "vitest";
import { xml, feed } from "@/data/feeds.server";
import { publicFilters, searchFilters } from "@/data/public-filters";
import { editionLinks, regionTitle } from "@/data/edition-links";
import { placeLabel } from "@/data/locations";
const from = vi.hoisted(() => vi.fn());
vi.mock("@/data/publication.server", () => ({ publicDb: () => ({ from }) }));
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});
describe("Public edition URLs", () => {
  it("normalizes an article number and ignores invalid calendar days", () => {
    expect(
      searchFilters({
        q: "#1007",
        from: "2026-02-29",
        until: "2028-02-29",
        sort: "relevance",
        lang: "en",
      }),
    ).toEqual({ q: "1007", until: "2028-02-29", sort: "relevance", lang: "en" });
    expect(publicFilters({ page: -2, author: "bad", lang: "fr", from: "2027-13-01" })).toEqual({});
    expect(searchFilters({ q: "#दिल्ली" }).q).toBe("#दिल्ली");
  });
  it("preserves region, page and edition without leaking arbitrary search parameters", () => {
    const selection = { state: "उत्तर प्रदेश", district: "लखनऊ", page: 2 };
    const [canonical, hi, en] = editionLinks("/category/latest", true, true, selection);
    expect(canonical?.href).toBe(
      "https://hindustanjanmat.com/category/latest?lang=en&state=Uttar+Pradesh&district=Lucknow&page=2",
    );
    expect(hi?.href).not.toContain("lang=en");
    expect(en?.href).toEqual(canonical?.href);
    expect(regionTitle(selection, true)).toBe("Lucknow, Uttar Pradesh");
    expect(regionTitle({ district: "Lucknow", city: "Lucknow" }, false)).toBe("लखनऊ");
    expect(placeLabel("constructor")).toBe("constructor");
    expect(editionLinks("/", false, false)).toHaveLength(1);
  });
});
function table(error: unknown = null) {
  const item = {
    slug: "new-story",
    language: "en",
    article_number: 1051,
    featured_media_id: "cover",
    title: "बात & News <24> \u0001",
    published_at: "2026-12-30T04:00:00Z",
    updated_at: "2026-12-31T01:00:00Z",
  };
  const db = {
    data: [item],
    error,
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    returns: vi.fn().mockReturnThis(),
    count: 1,
    or: vi.fn().mockReturnThis(),
  };
  from.mockReturnValue(db);
  return db;
}
describe("XML output", () => {
  it("filters XML control characters and preserves valid Unicode", () => {
    expect(xml('A\u0000\ud800😀 & "खबर"')).toBe("A😀 &amp; &quot;खबर&quot;");
  });
  it.each(["sitemap", "news", "image", "rss"] as const)(
    "serializes a valid %s using the published edition query",
    async (kind) => {
      vi.stubEnv("NEWSROOM_V2", "true");
      vi.useFakeTimers({ now: new Date("2026-12-31T11:00:00Z") });
      const db = table();
      const response = await feed(kind, new Request("https://example.invalid/?lang=en"));
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("xml");
      const doc = new DOMParser().parseFromString(await response.text(), "application/xml");
      expect(doc.querySelector("parsererror")).toBeNull();
      expect(doc.querySelector(kind === "rss" ? "item link" : "loc")?.textContent).toContain(
        "/news/new-story-1051",
      );
      expect(db.eq).toHaveBeenCalledWith("status", "published");
      expect(db.lte).toHaveBeenCalledWith("published_at", expect.any(String));
      expect(db.or).toHaveBeenCalledWith("language.eq.hi,edition_ready.eq.true");
      if (kind === "rss") {
        expect(doc.querySelector("channel language")?.textContent).toBe("en");
        expect(doc.querySelector("item title")?.textContent).toBe("बात & News <24> ");
        expect(db.eq).toHaveBeenCalledWith("language", "en");
      } else expect(doc.querySelector("lastmod")?.textContent).toBe("2026-12-31T01:00:00Z");
      if (kind === "image")
        expect(doc.getElementsByTagNameNS("*", "loc")[1]?.textContent).toContain(
          "/share/1051.jpg?v=",
        );
      if (kind === "news") expect(db.gte).toHaveBeenCalledWith("published_at", expect.any(String));
    },
  );
  it("splits large indexes and drops stale, invalid, duplicate and syndicated URLs on regeneration", async () => {
    vi.stubEnv("NEWSROOM_V2", "true");
    const db = table();
    const item = db.data[0]!;
    const read = async (path = "") =>
      feed("sitemap", new Request("https://example.invalid/" + path));
    db.data = Array(500).fill(item);
    db.count = 501;
    expect(await (await read()).text()).toContain("/sitemap.xml?part=2");
    db.data = [
      item,
      item,
      { ...item, slug: "../admin" },
      { ...item, slug: "future", published_at: "2099-01-01T00:00:00Z" },
      Object.assign({ ...item, slug: "syndicated" }, { canonical: "https://source.example/story" }),
    ];
    const body = await (await read("?part=2")).text();
    expect(db.range).toHaveBeenCalledWith(500, 999);
    expect(body.match(/<url>/g)).toHaveLength(1);
    expect(body).not.toMatch(/admin|future|syndicated/);
    db.data = [];
    db.count = 0;
    expect(await (await read()).text()).not.toContain("new-story");
    expect((await read("?part=0")).status).toBe(404);
    expect((await read("?part=2")).status).toBe(404);
  });
  it("returns an unavailable response without database error details", async () => {
    vi.stubEnv("NEWSROOM_V2", "false");
    const db = table({ code: "ERROR", details: "private" });
    const res = await feed("rss", new Request("https://example.invalid/"));
    expect(db.eq).toHaveBeenCalledWith("language", "hi");
    expect(db.or).not.toHaveBeenCalled();
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("private");
  });
});

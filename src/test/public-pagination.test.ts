import { describe, it, expect, vi, beforeEach } from "vitest";
const fixture = vi.hoisted(() => ({
  from: 0,
  to: 0,
  term: "",
  sections: [{ id: "cat", slug: "national", name_hi: "देश", name_en: "National" }],
  records: Array.from({ length: 110 }, (_, i) => ({
    id: `story-${i}`,
    slug: `story-${i}`,
    language: "en",
    title: `Story ${i}`,
    excerpt: "Published article",
    content: { blocks: [] },
    category_id: "cat",
    article_locations:
      i === 0
        ? [{ country: "India", state: "Uttar Pradesh", district: "Lucknow", city: null }]
        : [],
    location_city: i === 1 ? "Lucknow" : null,
    location_state: i === 1 ? "Uttar Pradesh" : null,
    author_id: null,
    featured_media_id: null,
    social_media_id: null,
    translation_group_id: `group-${i}`,
    published_at: "2026-01-01T00:00:00Z",
    is_featured: false,
    is_breaking: false,
    seo_title: null,
    seo_description: null,
  })),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => {
      let categoryOffset = 0,
        categoryEnd = 0;
      const chain = {
        select: () => chain,
        returns: () => chain,
        eq: () => chain,
        lte: () => chain,
        order: () => chain,
        limit: () => chain,
        in: () => chain,
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        range: (from: number, to: number) => {
          if (table === "categories") {
            categoryOffset = from;
            categoryEnd = to + 1;
            return chain;
          }
          fixture.from = from;
          fixture.to = to;
          return chain;
        },
        textSearch: (_field: string, term: string) => {
          fixture.term = term;
          return chain;
        },
        then: (resolve: (value: unknown) => unknown) =>
          resolve({
            error: table === "articles" && fixture.from >= 110 ? { code: "PGRST103" } : null,
            data:
              table === "articles"
                ? fixture.records.slice(fixture.from, fixture.to + 1)
                : table === "categories"
                  ? fixture.sections.slice(categoryOffset, categoryEnd)
                  : [],
            count: table === "articles" ? 110 : 0,
          }),
      };
      return chain;
    },
  }),
}));
import { readPublication } from "@/data/publication.server";
describe("Complete published-news pagination", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_URL", "https://test.example");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "public-test");
    fixture.term = "";
  });
  it("retains new and legacy public coverage for nearby story selection", async () => {
    const { articles } = await readPublication({ page: 1, pageSize: 3 });
    expect(articles[0]?.coverageLocations).toEqual([
      { country: "India", state: "Uttar Pradesh", district: "Lucknow", city: "" },
    ]);
    expect(articles[1]?.coverageLocations).toEqual([
      { country: "", state: "Uttar Pradesh", district: "", city: "Lucknow" },
    ]);
    expect(articles[2]?.coverageLocations).toBeUndefined();
  });
  it("returns stories beyond the former latest-100 boundary", async () => {
    const page = await readPublication({ page: 9, pageSize: 12 });
    expect(fixture.from).toBe(96);
    expect(page.articles.map((a) => a.id)).toContain("story-107");
    expect(page.total).toBe(110);
  });
  it("reads the last page without repeating prior rows", async () => {
    const page = await readPublication({ page: 10, pageSize: 12 });
    expect(page.articles.map((a) => a.id)).toEqual(["story-108", "story-109"]);
    expect(page.truncated).toBe(false);
  });
  it("searches the complete indexed article text before pagination", async () => {
    await readPublication({ q: "library", page: 2, pageSize: 12 });
    expect(fixture.term).toBe("library");
    expect(fixture.from).toBe(12);
  });
  it("loads a section beyond 1,000 without moving the article page", async () => {
    const original = fixture.sections;
    try {
      fixture.sections = [
        ...Array.from({ length: 1000 }, (_, i) => ({
          id: "id-" + i,
          slug: "section-" + i,
          name_hi: "समाचार",
          name_en: "News",
        })),
        ...original,
      ];
      const page = await readPublication({ category: "national", page: 2, pageSize: 12 });
      expect(page.categories).toHaveLength(1001);
      expect(page.articles[0]?.category).toBe("national");
      expect(fixture.from).toBe(12);
    } finally {
      fixture.sections = original;
    }
  });
  it("handles a database out-of-range response without losing the total", async () => {
    const page = await readPublication({ page: 100, pageSize: 12 });
    expect(page.articles).toEqual([]);
    expect(page.total).toBe(110);
  });
});

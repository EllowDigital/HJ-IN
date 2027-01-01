import { describe, expect, it } from "vitest";
import { planHomepage } from "@/data/homepage";
import type { Article } from "@/data/news";
import {
  articleSharePath,
  articleCanonical,
  previewUrl,
  isShareId,
  sectionSharePath,
  shareTargets,
} from "@/lib/share";

const story = (n: number, extra: Partial<Article> = {}): Article => ({
  id: `story-${n}`,
  slug: `story-${n}`,
  articleNumber: 1001,
  title: `ख़बर ${n}`,
  excerpt: "",
  body: [],
  category: "crime",
  tags: [],
  image: "",
  imageAlt: "",
  author: "",
  location: "",
  publishedAt: `2026-01-${String(n).padStart(2, "0")}T00:00:00Z`,
  readMins: 1,
  views: 0,
  ...extra,
});

describe("Permanent share links", () => {
  const id = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
  it("gives every story one address built from its unique id, not its headline", () => {
    expect(articleSharePath(id)).toBe(`/n/${id}`);
    expect(isShareId(id)).toBe(true);
  });
  it("rejects anything that is not a story id", () => {
    expect(isShareId("story-1")).toBe(false);
    expect(isShareId(`${id}/../admin`)).toBe(false);
    expect(isShareId("")).toBe(false);
  });
  it("shares a direct canonical URL and a versioned first-party preview in each edition", () => {
    const hi = { articleNumber: 1023, slug: "हिन्दी" };
    const en = { articleNumber: 1024, slug: "english" };
    expect(decodeURIComponent(articleSharePath(hi))).toBe("/news/हिन्दी-1023");
    expect(articleSharePath(en)).toBe("/news/english-1024");
    expect(articleCanonical({ ...en, canonical: "https://hindustanjanmat.com/admin" })).toBe(
      "https://hindustanjanmat.com/news/english-1024",
    );
    expect(articleCanonical({ ...hi, canonical: "https://source.example/story#test" })).toBe(
      "https://source.example/story",
    );
    expect(previewUrl(1024, "2027-01-01T00:00:00Z")).toMatch(/\/share\/1024\.jpg\?v=\d+$/);
  });
  it("links a section to its own page", () =>
    expect(sectionSharePath("crime")).toBe("/category/crime"));
  it("passes the same link to each sharing app", () => {
    const url = `https://example.com/n/${id}`;
    const targets = shareTargets(url, "ख़बर & more");
    for (const target of Object.values(targets)) expect(decodeURIComponent(target)).toContain(url);
    expect(targets.x).not.toContain("& more");
  });
});

describe("Homepage story placement", () => {
  it("shows nothing when nothing is published", () => {
    const plan = planHomepage([]);
    expect(plan.lead).toBeUndefined();
    expect(plan.latest).toEqual([]);
  });
  it("leads with the newest featured story", () => {
    const plan = planHomepage([story(1, { isFeatured: true }), story(2), story(3)]);
    expect(plan.lead?.id).toBe("story-1");
  });
  it("never repeats a story across the top blocks", () => {
    const all = Array.from({ length: 25 }, (_, i) => story(i + 1, { isFeatured: i % 3 === 0 }));
    const plan = planHomepage(all);
    const ids = [
      plan.lead,
      ...plan.secondary,
      ...plan.updates,
      ...plan.featuredRow,
      ...plan.latest,
    ].map((a) => a?.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(20);
  });
});

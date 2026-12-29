import { describe, it, expect } from "vitest";
import {
  categoryDescendants,
  categoryPath,
  coverageFields,
  normalizeLocations,
  validateCoverage,
  secondaryCategories,
  cleanGeographicFilter,
} from "@/lib/cms/classification";
import { getByCategory, type Article } from "@/data/news";
const categories = [
  { id: "a", parent_id: null, name_hi: "देश", name_en: "India" },
  { id: "b", parent_id: "a", name_hi: "राज्य", name_en: "State" },
  { id: "c", parent_id: "b", name_hi: "शहर", name_en: "City" },
  { id: "d", parent_id: null, name_hi: "खेल", name_en: "Sports" },
];
const location = { country: "India", state: "Uttar Pradesh", district: "Lucknow", city: "Lucknow" };
describe("Category and coverage rules", () => {
  it("includes descendants but never unrelated categories", () =>
    expect(categoryDescendants(categories, "a")).toEqual(["a", "b", "c"]));
  it("renders bilingual parent paths", () => {
    expect(categoryPath(categories, "c", "en")).toBe("India › State › City");
    expect(categoryPath(categories, "c", "hi")).toBe("देश › राज्य › शहर");
  });
  it("handles corrupt cycles without looping", () =>
    expect(
      categoryDescendants(
        [
          { id: "a", parent_id: "b" },
          { id: "b", parent_id: "a" },
        ],
        "a",
      ),
    ).toEqual(["a", "b"]));
  it("keeps primary separate from unique secondary categories", () =>
    expect(secondaryCategories("a", ["a", "b", "b", "c"])).toEqual(["b", "c"]));
  it("returns a story once when primary and secondary both match", () => {
    const story = {
      id: "story",
      category: "a",
      categories: ["a", "b"],
      categoryAncestors: ["a"],
      publishedAt: "2026-01-01T00:00:00Z",
    } as Article;
    expect(getByCategory("a", undefined, [story])).toEqual([story]);
    expect(getByCategory("b", undefined, [story])).toEqual([story]);
  });
  it("includes descendants in homepage parent sections", () => {
    const story = {
      id: "story",
      category: "c",
      categories: ["c"],
      categoryAncestors: ["a", "b", "c"],
      publishedAt: "2026-01-01T00:00:00Z",
    } as Article;
    expect(getByCategory("a", undefined, [story])).toEqual([story]);
  });
  it.each(["national", "international"] as const)("keeps only country for %s", (level) =>
    expect(normalizeLocations(level, [location])).toEqual([
      { country: "India", state: "", district: "", city: "" },
    ]),
  );
  it("keeps district geography separate from category", () =>
    expect(normalizeLocations("district", [location])).toEqual([{ ...location, city: "" }]));
  it("clears locations when coverage is removed", () =>
    expect(normalizeLocations("none", [location])).toEqual([]));
  it("deduplicates normalized multiple locations", () =>
    expect(normalizeLocations("local", [location, { ...location, country: " India " }])).toEqual([
      location,
    ]));
  it("requires a country for international coverage", () =>
    expect(validateCoverage("international", [{ ...location, country: "" }])).toContain("country"));
  it("requires a district for district coverage", () =>
    expect(validateCoverage("district", [{ ...location, district: "" }])).toContain("district"));
  it("requires a city for local coverage", () =>
    expect(validateCoverage("local", [{ ...location, city: "" }])).toContain("city"));
  it("requires a state for state coverage", () =>
    expect(validateCoverage("state", [{ ...location, state: "" }])).toContain("state"));
  it("requires at least one location for a selected coverage level", () =>
    expect(validateCoverage("national", [])).toContain("at least one"));
  it("limits multiple locations", () =>
    expect(
      validateCoverage(
        "local",
        Array.from({ length: 21 }, () => location),
      ),
    ).toContain("20"));
  it("allows complete locations and unclassified articles", () => {
    expect(validateCoverage("local", [location])).toBeNull();
    expect(validateCoverage("none", [])).toBeNull();
  });
  it("removes invalid coverage levels from URL filters", () =>
    expect(cleanGeographicFilter({ coverage: "invalid", country: " India ", state: "" })).toEqual({
      country: "India",
    }));
  it("shows only applicable fields", () => {
    expect(coverageFields("national")).toEqual({ state: false, district: false, city: false });
    expect(coverageFields("local")).toEqual({ state: true, district: true, city: true });
  });
});

import { describe, expect, it, vi } from "vitest";
import { applyArticleFilters, normalizeArticleFilters } from "@/lib/cms/listing";

describe("Article list filters", () => {
  it("keeps status and page and ignores the legacy language parameter", () => {
    expect(
      normalizeArticleFilters({
        status: "in_review",
        language: "en",
        page: 3,
        q: "Lucknow",
      }),
    ).toEqual({ status: "in_review", page: 3, q: "Lucknow" });
  });
  it("preserves numeric search parameters on reload", () => {
    expect(normalizeArticleFilters({ q: 1026 }).q).toBe("1026");
  });
  it("drops malformed URL values and keeps valid filters", () => {
    expect(
      normalizeArticleFilters({
        q: [],
        page: "all",
        status: null,
        from: false,
        category: {},
        country: " भारत ",
        sort: "number",
        author: "editor",
      }),
    ).toEqual({ q: "", page: 1, status: "", country: "भारत", sort: "number", author: "editor" });
  });
  it("bounds invalid pagination and ignores unsupported filters", () => {
    expect(normalizeArticleFilters({ status: "deleted", page: -5, q: "x".repeat(130) })).toEqual({
      status: "",
      page: 1,
      q: "x".repeat(120),
    });
    expect(normalizeArticleFilters({ status: "", page: Infinity, q: "" }).page).toBe(1);
  });
  it("applies status and language to the article query, not just visible rows", () => {
    const query = { eq: vi.fn().mockReturnThis() };
    expect(applyArticleFilters(query, { status: "draft" })).toBe(query);
    expect(query.eq.mock.calls).toEqual([
      ["status", "draft"],
      ["language", "hi"],
    ]);
  });
  it("limits every list to the Hindi edition", () => {
    const query = { eq: vi.fn().mockReturnThis() };
    expect(applyArticleFilters(query, { status: "" })).toBe(query);
    expect(query.eq).toHaveBeenCalledExactlyOnceWith("language", "hi");
  });
});

import { describe, it, expect } from "vitest";
import { canSuggestSeo, seoSuggestionSchema } from "@/lib/cms/seo";
describe("Editor-controlled Hindi SEO", () => {
  it("rejects journalist AI access", () => expect(canSuggestSeo("journalist")).toBe(false));
  it.each(["editor", "admin", "super_admin"] as const)("allows %s AI access", (role) =>
    expect(canSuggestSeo(role)).toBe(true),
  );
  it("accepts Hindi editorial copy including recognized names", () =>
    expect(
      seoSuggestionSchema.safeParse({ title: "ISRO की खबर", description: "नई जानकारी" }).success,
    ).toBe(true));
  it.each([
    { title: "News", description: "विवरण" },
    { title: "ख".repeat(71), description: "विवरण" },
    { title: "शीर्षक", description: "विवरण", en: {} },
  ])("rejects unsupported SEO copy", (value) =>
    expect(seoSuggestionSchema.safeParse(value).success).toBe(false),
  );
});

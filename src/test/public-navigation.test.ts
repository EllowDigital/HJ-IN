import { describe, expect, it } from "vitest";
import { getSectionLinks } from "@/data/navigation";

describe("Real publication sections", () => {
  it("never supplies template sections when the CMS has no categories", () => {
    expect(getSectionLinks([])).toEqual([]);
  });
  it("uses only saved slugs including custom categories with Hindi labels", () => {
    const sections = [
      { id: "desk", slug: "public-interest", name_hi: "जनहित" },
    ];
    expect(getSectionLinks(sections)).toEqual([{slug:"public-interest", label:"जनहित"}]);
  });
  it("preserves supplied section order without duplicating Latest or a section", () => {
    const sections = [
      { id: "one", slug: "city-desk", name_hi: "शहर" },
      { id: "two", slug: "latest", name_hi: "ताज़ा" },
      { id: "three", slug: "city-desk", name_hi: "शहर" },
      { id: "four", slug: "rural-desk", name_hi: "गाँव" },
    ];
    expect(getSectionLinks(sections).map((link) => link.slug)).toEqual([
      "city-desk",
      "rural-desk",
    ]);
  });
});

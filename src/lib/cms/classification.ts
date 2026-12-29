import { placeLabel } from "@/data/locations";
import { z } from "zod";
export const coverageLevels = [
  "none",
  "local",
  "district",
  "state",
  "national",
  "international",
] as const;
export type CoverageLevel = (typeof coverageLevels)[number];
export const coverageLabels: Record<CoverageLevel, string> = {
  none: "कोई विशिष्ट क्षेत्र नहीं",
  local: "स्थानीय समाचार",
  district: "जिला समाचार",
  state: "राज्य समाचार",
  national: "राष्ट्रीय समाचार",
  international: "अंतरराष्ट्रीय समाचार",
};
export const editorCoverageLabels: Record<CoverageLevel, string> = {
  none: "No specific coverage",
  local: "Local news",
  district: "District news",
  state: "State news",
  national: "National news",
  international: "International news",
};
export const editorPlaceFields = {
  country: "Country",
  state: "State",
  district: "District",
  city: "City",
};
export const coverageLocationSchema = z.object({
  country: z.string().trim().min(1).max(80),
  state: z.string().trim().max(80),
  district: z.string().trim().max(80),
  city: z.string().trim().max(80),
});
export type CoverageLocation = z.infer<typeof coverageLocationSchema>;
export const emptyLocation = (): CoverageLocation => ({
  country: "भारत",
  state: "",
  district: "",
  city: "",
});
export function coverageFields(level: CoverageLevel) {
  return {
    state: ["local", "district", "state"].includes(level),
    district: ["local", "district"].includes(level),
    city: level === "local",
  };
}
export function normalizeLocations(
  level: CoverageLevel,
  locations: CoverageLocation[],
): CoverageLocation[] {
  if (level === "none") return [];
  const fields = coverageFields(level);
  const normalized = locations.map((l) => ({
    country: l.country.trim(),
    state: fields.state ? l.state.trim() : "",
    district: fields.district ? l.district.trim() : "",
    city: fields.city ? l.city.trim() : "",
  }));
  return [...new Map(normalized.map((l) => [JSON.stringify(l).toLowerCase(), l])).values()];
}
export function validateCoverage(
  level: CoverageLevel,
  locations: CoverageLocation[],
): string | null {
  if (level === "none")
    return locations.length ? "Remove locations for no specific coverage." : null;
  if (!locations.length) return "Add at least one coverage location.";
  if (locations.length > 20) return "Choose at most 20 coverage locations.";
  for (const location of locations) {
    if (!coverageLocationSchema.safeParse(location).success)
      return "Enter a country and keep location names under 80 characters.";
    if (coverageFields(level).state && !location.state.trim())
      return "Choose a state for each coverage location.";
    if (level === "district" && !location.district.trim())
      return "Enter a district for each coverage location.";
    if (level === "local" && !location.city.trim())
      return "Enter a city for each coverage location.";
  }
  return null;
}
export type CategoryNode = {
  id: string;
  parent_id?: string | null;
  slug?: string;
  name_hi: string;
};
export function categoryDescendants<T extends Pick<CategoryNode, "id" | "parent_id">>(
  categories: readonly T[],
  id: string,
): string[] {
  const found = new Set([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of categories)
      if (c.parent_id && found.has(c.parent_id) && !found.has(c.id)) {
        found.add(c.id);
        changed = true;
      }
  }
  return [...found];
}
export function categoryPath(categories: readonly CategoryNode[], id: string): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  let current = categories.find((c) => c.id === id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(current.name_hi);
    current = categories.find((c) => c.id === current?.parent_id);
  }
  return parts.join(" › ");
}
export function secondaryCategories(primary: string, ids: string[]) {
  return [...new Set(ids)].filter((id) => id !== primary);
}
export function coverageSummary(locations: CoverageLocation[]) {
  return locations
    .map((l) => [l.city, l.district, l.state, l.country].filter(Boolean).map(placeLabel).join(", "))
    .join(" · ");
}
export type GeographicFilter = {
  coverage?: string | undefined;
  country?: string | undefined;
  state?: string | undefined;
  district?: string | undefined;
  city?: string | undefined;
};
export type CleanGeographicFilter = {
  coverage?: CoverageLevel;
  country?: string;
  state?: string;
  district?: string;
  city?: string;
};
export function cleanGeographicFilter(input: GeographicFilter): CleanGeographicFilter {
  return Object.fromEntries(
    Object.entries(input)
      .filter(
        ([key, value]) =>
          ["coverage", "country", "state", "district", "city"].includes(key) &&
          typeof value === "string" &&
          value.trim() &&
          (key !== "coverage" || coverageLevels.includes(value as CoverageLevel)),
      )
      .map(([key, value]) => [key, value!.trim().slice(0, 80)]),
  ) as CleanGeographicFilter;
}

export function categoryAncestorIds(
  categories: readonly Pick<CategoryNode, "id" | "parent_id">[],
  assigned: string[],
) {
  const nodes = new Map(categories.map((c) => [c.id, c]));
  const found = new Set<string>();
  for (const id of assigned) {
    let current = nodes.get(id);
    while (current && !found.has(current.id)) {
      found.add(current.id);
      current = current.parent_id ? nodes.get(current.parent_id) : undefined;
    }
  }
  return [...found];
}
export function effectiveCoverage(
  level: string | undefined,
  scope: string | undefined,
): CoverageLevel {
  return coverageLevels.includes(level as CoverageLevel) && level !== "none"
    ? (level as CoverageLevel)
    : scope === "city"
      ? "local"
      : scope === "state"
        ? "state"
        : "none";
}

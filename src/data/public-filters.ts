import { cleanGeographicFilter, type GeographicFilter } from "@/lib/cms/classification";

type PublicFilters = GeographicFilter & { page?: number; category?: string | undefined };

/** Keep default parameters out of the URL, especially on a direct server render. */
export function publicFilters(input: Record<string, unknown>): PublicFilters {
  const page = Math.min(10001, Math.floor(Number(input["page"]) || 1));
  const category = input["category"];
  return {
    ...cleanGeographicFilter(input),
    ...(typeof category === "string" && category ? { category: category.slice(0, 300) } : {}),
    ...(page > 1 ? { page } : {}),
  };
}

export function searchFilters(
  input: Record<string, unknown>,
): PublicFilters & { q?: string | number } {
  const q = input["q"];
  return {
    ...publicFilters(input),
    ...(typeof q === "string" && q
      ? { q: q.slice(0, 120) }
      : typeof q === "number" && Number.isSafeInteger(q)
        ? { q }
        : {}),
  };
}

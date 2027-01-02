import { cleanGeographicFilter, type GeographicFilter } from "@/lib/cms/classification";

type PublicFilters = GeographicFilter & {
  page?: number;
  lang?: "en" | undefined;
  author?: string | undefined;
  from?: string | undefined;
  until?: string | undefined;
  sort?: "relevance" | undefined;
  category?: string | undefined;
};

/** Keep default parameters out of the URL, especially on a direct server render. */
export function publicFilters(input: Record<string, unknown>): PublicFilters {
  const page = Math.min(10001, Math.floor(Number(input["page"]) || 1));
  const category = input["category"];
  return {
    ...cleanGeographicFilter(input),
    ...(input["lang"] === "en" ? { lang: "en" } : {}),
    ...(typeof input["author"] === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(input["author"])
      ? { author: input["author"] }
      : {}),
    ...(input["sort"] === "relevance" ? { sort: "relevance" } : {}),
    ...Object.fromEntries(
      ["from", "until"]
        .filter(
          (k) =>
            /^\d{4}-\d{2}-\d{2}$/.test(String(input[k])) &&
            typeof input[k] === "string" &&
            Number.isFinite(Date.parse(String(input[k]))) &&
            new Date(String(input[k])).toISOString().slice(0, 10) === input[k],
        )
        .map((k) => [k, input[k]]),
    ),
    ...(typeof category === "string" && category ? { category: category.slice(0, 300) } : {}),
    ...(page > 1 ? { page } : {}),
  };
}

export function searchFilters(
  input: Record<string, unknown>,
): PublicFilters & { q?: string | number; tag?: string | undefined } {
  const q = input["q"];
  return {
    ...publicFilters(input),
    ...(typeof input["tag"] === "string" &&
    input["tag"].length <= 300 &&
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(input["tag"])
      ? { tag: input["tag"] }
      : {}),
    ...(typeof q === "string" && q
      ? { q: q.slice(0, 120).replace(/^#(?=\d+$)/, "") }
      : typeof q === "number" && Number.isSafeInteger(q)
        ? { q }
        : {}),
  };
}

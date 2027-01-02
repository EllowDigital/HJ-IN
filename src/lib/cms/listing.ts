import { cleanGeographicFilter, type GeographicFilter } from "./classification";

export const articleStatusLabels: Record<string, string> = {
  draft: "Draft",
  in_review: "In review",
  scheduled: "Scheduled",
  published: "Published",
  archived: "Archived",
  trash: "Trash",
};
export const articleStatuses = [
  "draft",
  "in_review",
  "scheduled",
  "published",
  "archived",
  "trash",
] as const;

const sortOptions = ["updated", "published", "oldest", "number"] as const;
export type ArticleListFilters = GeographicFilter & {
  q: string;
  status: string;
  page: number;
  category?: string | undefined;
  tag?: string | undefined;
  flag?: "featured" | "breaking" | undefined;
  author?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  sort?: (typeof sortOptions)[number] | undefined;
};

/** Eager route parsing stays small. The authenticated list handler validates its own input. */
export function normalizeArticleFilters(input: Record<string, unknown>): ArticleListFilters {
  const { q, page, status, category, tag, flag, author, from, to, sort } = input;
  const order = sortOptions.find((option) => option === sort);
  return {
    ...cleanGeographicFilter(input),
    q: typeof q === "string" ? q.slice(0, 120) : Number.isSafeInteger(q) ? String(q) : "",
    status: articleStatuses.find((item) => item === status) ?? "",
    page:
      typeof page === "number" && Number.isFinite(page)
        ? Math.min(10001, Math.max(1, Math.floor(page)))
        : 1,
    ...(typeof tag === "string" && tag ? { tag } : {}),
    ...(flag === "featured" || flag === "breaking" ? { flag } : {}),
    ...(typeof category === "string" && category ? { category } : {}),
    ...(typeof author === "string" && author ? { author } : {}),
    ...(typeof from === "string" && from ? { from } : {}),
    ...(typeof to === "string" && to ? { to } : {}),
    ...(order ? { sort: order } : {}),
  };
}

export function applyArticleFilters<T extends { eq: (column: string, value: string) => T }>(
  query: T,
  filters: { status?: string },
  allEditions = false,
): T {
  if (filters.status && filters.status !== "trash") query = query.eq("status", filters.status);
  if (!allEditions) query = query.eq("language", "hi");
  return query;
}

export function recordLabel(row: Record<string, unknown>): string {
  return String(
    row["title"] ??
      row["name_hi"] ??
      row["text_hi"] ??
      row["subject"] ??
      row["full_name"] ??
      row["cloudinary_public_id"] ??
      row["setting_key"] ??
      row["action"] ??
      row["view_date"] ??
      row["id"] ??
      "Record",
  );
}

export function localDateTime(value: unknown): string {
  if (!value) return "";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "";
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

import { z } from "zod";
import { cleanGeographicFilter } from "./classification";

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

export const articleListSearchSchema = z.object({
  category: z.string().optional(),
  coverage: z.string().optional(),
  country: z.string().optional(),
  state: z.string().optional(),
  district: z.string().optional(),
  city: z.string().optional(),
  q: z
    .union([z.string(), z.number().int().safe().transform(String)])
    .default("")
    .catch(""),
  status: z.string().default("").catch(""),
  author: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  sort: z.enum(["updated", "published", "oldest", "number"]).optional().catch(undefined),
  page: z.number().default(1).catch(1),
});
export type ArticleListFilters = z.infer<typeof articleListSearchSchema>;
export function normalizeArticleFilters(filters: ArticleListFilters): ArticleListFilters {
  return {
    ...cleanGeographicFilter({
      coverage: filters.coverage,
      country: filters.country,
      state: filters.state,
      district: filters.district,
      city: filters.city,
    }),
    ...(filters.category ? { category: filters.category } : {}),
    q: filters.q.slice(0, 120),
    status: articleStatuses.some((s) => s === filters.status) ? filters.status : "",
    ...(filters.author ? { author: filters.author } : {}),
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    ...(filters.sort ? { sort: filters.sort } : {}),
    page: Number.isFinite(filters.page)
      ? Math.min(10001, Math.max(1, Math.floor(filters.page)))
      : 1,
  };
}

export function applyArticleFilters<T extends { eq: (column: string, value: string) => T }>(
  query: T,
  filters: { status?: string },
): T {
  if (filters.status && filters.status !== "trash") query = query.eq("status", filters.status);
  query = query.eq("language", "hi");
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

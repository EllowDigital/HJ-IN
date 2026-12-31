import { z } from "zod";
export const creditTypes = [
  "primary",
  "coauthor",
  "contributor",
  "reporting",
  "editorial",
  "photo",
  "video",
  "agency",
  "translation",
] as const;
export const byline = z
  .array(
    z.object({ id: z.string().uuid(), kind: z.enum(creditTypes), visible: z.boolean() }).strict(),
  )
  .max(20)
  .refine(
    (rows) =>
      new Set(rows.map((x) => x.id)).size === rows.length &&
      rows.every((x, i) => (i === 0 ? x.kind === "primary" && x.visible : x.kind !== "primary")),
    "Choose one visible primary author and unique collaborators.",
  );
export type Credit = z.infer<typeof byline>[number];
export const labels = [
  "Trending",
  "Exclusive",
  "Live updates",
  "Top story",
  "Editor's pick",
] as const;
export const editorialFields = z
  .object({
    source: z.string().trim().max(300),
    references: z.string().max(3000),
    correction: z.string().max(1200),
    caption: z.string().max(500),
    alt: z.string().max(250),
    gallery: z.array(z.string().uuid()).max(24),
    labels: z.array(z.enum(labels)).max(5),
    related: z.array(z.number().int().positive()).max(10),
    canonical: z.union([
      z.literal(""),
      z
        .string()
        .url()
        .max(500)
        .regex(/^https:\/\//),
    ]),
  })
  .strict();
export type Editorial = z.infer<typeof editorialFields>;
export const blankEditorial: Editorial = {
  source: "",
  references: "",
  correction: "",
  caption: "",
  alt: "",
  gallery: [],
  labels: [],
  related: [],
  canonical: "",
};
export const actions = [
  "assign",
  "comment",
  "note",
  "request",
  "lock",
  "unlock",
  "review",
  "check",
  "changes",
  "reject",
  "approve",
  "hold",
  "withdraw",
  "publish",
  "schedule",
  "unpublish",
  "archive",
  "restore",
] as const;
export const stages = [
  "draft",
  "submitted",
  "under_review",
  "changes_requested",
  "resubmitted",
  "approved",
  "scheduled",
  "published",
  "rejected",
  "on_hold",
  "withdrawn",
  "unpublished",
  "archived",
] as const;
export const command = z
  .object({
    id: z.string().uuid(),
    expected_updated_at: z.string().datetime({ offset: true }),
    action: z.enum(actions),
    note: z.string().trim().max(3000).optional(),
    revision: z.number().int().positive().optional(),
    writer: z.string().uuid().optional(),
    reviewer: z.string().uuid().nullable().optional(),
    priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
    deadline: z.string().datetime().nullable().optional(),
    release_at: z.string().datetime().optional(),
  })
  .strict();
export const storyResult = z.object({
  id: z.string().uuid(),
  article_number: z.number(),
  updated_at: z.string(),
  published_at: z.string().nullable(),
  stage: z.enum(stages),
  revision: z.number(),
});
export type Stage = (typeof stages)[number];
export type Task = {
  working_title?: string | null;
  article_id: string;
  stage: Stage;
  revision: number;
  approved_revision: number | null;
  writer: string | null;
  reviewer: string | null;
  reviewed_by: string | null;
  approved_by: string | null;
  published_by: string | null;
  priority: string;
  deadline: string | null;
  release_at: string | null;
  checked: boolean;
  lock_owner: string | null;
  lock_until: string | null;
  updated_at: string;
};
export type AuthorOption = {
  id: string;
  name_hi: string;
  name_en: string | null;
  photo: string | null;
  mine: boolean;
};
export type Preference = { page: string; choice: string; value: string };
export type Notice = {
  id: string;
  article_id: string | null;
  kind: string;
  body: string;
  created_at: string;
  read_at: string | null;
};
export type HistoryEvent = {
  id: string;
  actor: string | null;
  article_id: string | null;
  revision: number | null;
  kind: string;
  note: string | null;
  created_at: string;
  details: Record<string, string | boolean | null>;
};

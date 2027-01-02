import { byline, editorialFields } from "./desk";
import { z } from "zod";
import {
  coverageFields,
  coverageLevels,
  type CoverageLevel,
  type CoverageLocation,
} from "./classification";

const coverageLocationSchema = z.object({
  country: z.string().trim().min(1).max(80),
  state: z.string().trim().max(80),
  district: z.string().trim().max(80),
  city: z.string().trim().max(80),
}) satisfies z.ZodType<CoverageLocation>;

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

/** Accept database ISO offsets, then serialize the same instant as UTC. */
export const publicationTimestamp = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString());

export const articleInputSchema = z
  .object({
    id: z.string().uuid().nullable(),
    expected_updated_at: z.string().nullable(),
    video_id: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(1).max(500),
    language: z.enum(["hi", "en"]).optional(),
    translation_of: z
      .string()
      .regex(/^[1-9]\d{0,12}$/)
      .nullable()
      .optional(),
    credits: byline.optional(),
    editorial: editorialFields.optional(),
    subtitle: z.string().max(500),
    slug: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    excerpt: z.string().max(3000),
    content: z.object({
      version: z.literal(1),
      summary: z.string().max(3000).optional(),
      focusKeyword: z.string().trim().max(100).optional(),
      coverAlt: z.string().max(250).optional(),
      coverCaption: z.string().max(500).optional(),
      blocks: z.array(z.record(z.string(), z.unknown())).max(2000),
    }),
    category_id: z.string().uuid(),
    secondary_categories: z.array(z.string().uuid()).max(20).optional(),
    coverage_level: z.enum(coverageLevels).optional(),
    locations: z.array(coverageLocationSchema).max(20).optional(),
    location_scope: z.enum(["none", "state", "city"]),
    location_state: z.string().trim().min(1).max(80).nullable(),
    location_city: z.string().trim().min(1).max(80).nullable(),
    author_id: z.string().uuid().nullable(),
    featured_media_id: z.string().uuid().nullable(),
    social_media_id: z.string().uuid().nullable(),
    status: z.enum(["draft", "in_review", "scheduled", "published", "archived"]),
    is_featured: z.boolean(),
    is_breaking: z.boolean(),
    seo_title: z.string().max(200),
    seo_description: z.string().max(500),
    scheduled_at: publicationTimestamp.nullable(),
    published_at: publicationTimestamp.nullable(),
    tags: z.array(z.string().uuid()).max(50),
    media: z.array(z.string().uuid()).max(100),
  })
  .strict()
  .superRefine((data, ctx) => {
    const script = data.language === "en" ? /[a-zA-Z]/ : /[ऄ-ह]/;
    const edition = data.language === "en" ? "English" : "Hindi";
    if (data.credits && (data.credits[0]?.id ?? null) !== data.author_id)
      ctx.addIssue({ code: "custom", path: ["credits"], message: "Check the primary byline." });
    for (const [key, value] of Object.entries({
      title: data.title,
      subtitle: data.subtitle,
      excerpt: data.excerpt,
      summary: data.content.summary,
      seo_title: data.seo_title,
      seo_description: data.seo_description,
    })) {
      if (value?.trim() && !script.test(value))
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "Use " + edition + " for this field.",
        });
    }
    function read(nodes: unknown[], depth = 0): string {
      if (depth > 20) return "";
      return nodes
        .map((n) => {
          const node = n as { text?: string; content?: unknown[] };
          return typeof node?.text === "string"
            ? node.text
            : Array.isArray(node?.content)
              ? read(node.content, depth + 1)
              : "";
        })
        .join(" ")
        .trim();
    }
    const body = read(data.content.blocks);
    if (
      (body && !script.test(body)) ||
      (!body && !data.video_id && ["scheduled", "published", "in_review"].includes(data.status))
    )
      ctx.addIssue({
        code: "custom",
        path: ["content"],
        message: "Write the article body in " + edition + ".",
      });
    if (data.coverage_level !== undefined && data.locations !== undefined) {
      const message = validateCoverage(data.coverage_level, data.locations);
      if (message) ctx.addIssue({ code: "custom", path: ["locations"], message });
    }
  });

const fieldLabels: Record<string, string> = {
  title: "Article Title",
  subtitle: "Subtitle",
  excerpt: "Short Description",
  summary: "Article Summary",
  seo_title: "SEO Title",
  seo_description: "SEO Description",
  content: "Article Body",
  secondary_categories: "Secondary categories",
};
export function articleValidationMessage(error: z.ZodError): string {
  return [
    ...new Set(
      error.issues.map((issue) => {
        const field = String(issue.path[0] ?? "");
        if (field === "published_at" || field === "scheduled_at")
          return "Publication time: choose a valid date and time.";
        if (field === "category_id") return "Select a primary category.";
        if (field === "locations" && issue.code === "custom") return issue.message;
        if (field === "slug")
          return "Use lowercase Roman letters, numbers and hyphens for the URL slug.";
        return (
          (fieldLabels[field] ?? "Article") +
          ": " +
          (issue.code === "custom" ? issue.message : "Check the value and length.")
        );
      }),
    ),
  ].join(" ");
}
/** datetime-local has no timezone: interpret it in the editor's local timezone. */
export function scheduledPublicationTime(value: string, now = Date.now()): string {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime()) || date.getTime() <= now)
    throw new Error("Choose a future publication time.");
  return date.toISOString();
}

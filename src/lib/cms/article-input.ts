import { z } from "zod";
import { coverageLevels, coverageLocationSchema, validateCoverage } from "./classification";

/** Accept database ISO offsets, then serialize the same instant as UTC. */
export const publicationTimestamp = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString());

export const articleInputSchema = z
  .object({
    id: z.string().uuid().nullable(),
    expected_updated_at: z.string().nullable(),
    video_id:z.string().uuid().nullable().optional(),
    title: z.string().trim().min(1).max(500).regex(/[ऀ-ॿ]/),
    subtitle: z.string().max(500),
    slug: z.string().trim().min(1).max(300).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    excerpt: z.string().max(3000),
    content: z.object({
      version: z.literal(1),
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
  .strict().superRefine((data, ctx) => {
    if (data.coverage_level !== undefined && data.locations !== undefined) {
      const message = validateCoverage(data.coverage_level, data.locations);
      if (message) ctx.addIssue({ code: "custom", path: ["locations"], message });
    }
  });

const fieldLabels:Record<string,string>={title:"हिंदी शीर्षक",subtitle:"उपशीर्षक",slug:"लिंक का नाम",excerpt:"सारांश",locations:"कवरेज क्षेत्र",seo_title:"खोज शीर्षक",seo_description:"खोज विवरण",content:"समाचार सामग्री",secondary_categories:"अन्य श्रेणियाँ"};
export function articleValidationMessage(error:z.ZodError):string{
 return [...new Set(error.issues.map(issue=>{
 const field=String(issue.path[0]??"");
 if(field==="published_at"||field==="scheduled_at")return "प्रकाशन की सही तारीख और समय चुनें।";
 if(field==="category_id")return "मुख्य श्रेणी चुनें।";
 if(field==="locations"&&issue.code==="custom")return issue.message;
 if(field==="slug")return "लिंक में छोटे रोमन अक्षर, अंक और बीच में हाइफ़न रखें।";
 return (fieldLabels[field]??"समाचार")+" की जानकारी जाँचें।";
 }))].join(" ");
}
/** datetime-local has no timezone: interpret it in the editor's local timezone. */
export function scheduledPublicationTime(value: string, now = Date.now()): string {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime()) || date.getTime() <= now)
    throw new Error("प्रकाशन के लिए भविष्य का समय चुनें।");
  return date.toISOString();
}

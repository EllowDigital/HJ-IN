import { publicationName, publicationTagline } from "@/lib/brand";
import { z } from "zod";
const normalizeName = (value: string) => value.replaceAll("हिंदुस्तान जनमत", publicationName);
/** Preserve the earlier contact record while allowing the newsroom to edit the Hindi address. */
export function hindiPublicationFields(raw: unknown) {
  const fields = (raw ?? {}) as Record<string, unknown>;
  return { ...fields, address: fields["address_hi"] ?? fields["address"] ?? "" };
}
export const publicationSchema = z.object({
  logo_media_id: z.string().uuid().nullable().default(null),
  favicon_media_id: z.string().uuid().nullable().default(null),
  social_links: z
    .record(
      z.string(),
      z
        .string()
        .url()
        .refine((value) => value.startsWith("https://")),
    )
    .default({}),
  name_hi: z
    .string()
    .min(1)
    .max(200)
    .transform(() => publicationName),
  tagline: z
    .string()
    .max(300)
    .transform(() => publicationTagline),
  contact_email: z.union([z.string().email(), z.literal("")]),
  contact_phone: z.string().max(50),
  address: z.string().max(1000),
  seo_description: z.string().max(500).transform(normalizeName),
  footer: z
    .string()
    .max(2000)
    .transform((v) =>
      normalizeName(v)
        .replace(/\s*\(Hindustan Janmat\)/gi, "")
        .split("©")[0]!
        .trim(),
    ),
});

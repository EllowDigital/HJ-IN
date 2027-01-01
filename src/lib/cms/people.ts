import { z } from "zod";
const short = z.string().trim().max(240);
export const details = z.object({
  intro: short.default(""),
  expertise: short.default(""),
  beats: short.default(""),
  state: short.default(""),
  district: short.default(""),
  city: short.default(""),
  languages: short.default(""),
  social: z
    .array(
      z
        .string()
        .url()
        .max(500)
        .regex(/^https:\/\//),
    )
    .max(8)
    .default([]),
  email: z.string().email().optional(),
});
export const profile = z
  .object({
    id: z.string().uuid().nullable(),
    updated_at: z.string().datetime({ offset: true }).nullable(),
    slug: z
      .string()
      .max(150)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    profile_id: z.string().uuid().nullable(),
    name_hi: short.min(1),
    name_en: short.min(1),
    designation: short,
    bio_hi: z.string().max(5000),
    bio_en: z.string().max(5000),
    is_active: z.boolean(),
    verified: z.boolean(),
    avatar_media_id: z.string().uuid().nullable(),
    public_profile: details,
    email: z.union([z.literal(""), z.string().email().max(254)]),
    show_email: z.boolean(),
    merge: z.string().uuid().optional(),
  })
  .strict();
export type AuthorForm = z.infer<typeof profile>;
export const initialAuthor: AuthorForm = {
  id: null,
  updated_at: null,
  profile_id: null,
  name_hi: "",
  name_en: "",
  slug: "",
  designation: "",
  bio_hi: "",
  bio_en: "",
  avatar_media_id: null,
  verified: false,
  is_active: true,
  email: "",
  show_email: false,
  public_profile: details.parse({}),
};
export type DirectoryEntry = AuthorForm & {
  id: string;
  photo: string | null;
  created_at: string;
  total: number;
  last_date: string | null;
};

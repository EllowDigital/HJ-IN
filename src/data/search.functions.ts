import { cleanGeographicFilter } from "@/lib/cms/classification";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { searchPublication, publicTags } from "./search.server";

export const listPublished = createServerFn({ method: "GET" })
  .validator(
    z.object({
      lang: z.enum(["hi", "en"]).optional(),
      author: z.string().uuid().optional(),
      from: z.iso.date().optional(),
      until: z.iso.date().optional(),
      sort: z.enum(["latest", "relevance"]).optional(),
      q: z.string().max(120).optional(),
      tag: z
        .string()
        .max(300)
        .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
        .optional(),
      category: z.string().max(300).optional(),

      coverage: z.string().max(80).optional(),
      country: z.string().max(80).optional(),
      district: z.string().max(80).optional(),
      state: z.string().max(80).optional(),
      city: z.string().max(80).optional(),
      page: z
        .number()
        .int()
        .min(1)
        .max(Number.MAX_SAFE_INTEGER / 12),
    }),
  )
  .handler(async ({ data }) => {
    const result = await searchPublication({
      page: data.page,
      lang: data.lang,
      author: data.author,
      from: data.from,
      until: data.until,
      sort: data.sort,

      ...(data.q?.trim() ? { q: data.q.trim() } : {}),
      ...(data.tag ? { tag: data.tag } : {}),
      ...(data.category ? { category: data.category } : {}),
      ...cleanGeographicFilter(data),
    });
    return { articles: result.articles, total: result.total, pageSize: 12 };
  });

export const listPublicTags = createServerFn({ method: "GET" })
  .validator(
    z.object({
      slug: z
        .string()
        .max(300)
        .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
        .optional(),
      q: z.string().trim().max(120).optional(),
    }),
  )
  .handler(({ data }) => publicTags(data));

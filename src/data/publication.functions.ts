import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isShareId } from "@/lib/share";
import { readPublication, resolvePublishedId } from "./publication.server";
export const getPublication = createServerFn({ method: "GET" }).handler(async () =>
  readPublication(),
);
export const getEnglishPublication = createServerFn({ method: "GET" }).handler(async () =>
  readPublication({ lang: "en" }),
);
export const getPublishedArticle = createServerFn({ method: "GET" })
  .validator(z.object({ number: z.number().int().positive() }))
  .handler(
    async ({ data }) =>
      (await readPublication({ number: data.number, pageSize: 1 })).articles[0] ?? null,
  );
export const getPermalink = createServerFn({ method: "GET" })
  .validator(
    z.union([
      z.object({ id: z.string().refine(isShareId) }),
      z.object({ slug: z.string().min(1).max(300) }),
    ]),
  )
  .handler(async ({ data }) =>
    "slug" in data ? resolvePublishedId(data.slug, true) : resolvePublishedId(data.id),
  );

export const getRelatedStories = createServerFn({ method: "GET" })
  .validator(
    z.object({
      lang: z.enum(["en", "hi"]),
      numbers: z.array(z.number().int().positive()).min(1).max(10),
    }),
  )
  .handler(
    async ({ data }) =>
      (await readPublication({ ...data, pageSize: data.numbers.length })).articles,
  );

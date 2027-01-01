import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { publicDb, readPublication } from "./publication.server";
import { newsroomEnabled } from "@/lib/cms/desk.server";
import { details } from "@/lib/cms/people";
import { withPhotos } from "@/lib/cms/profiles.server";
export const authorPage = createServerFn({ method: "GET" })
  .validator(
    z.object({
      slug: z.string().max(300),
      page: z.number().int().min(1).max(10001),
      category: z.string().max(300).optional(),
      lang: z.enum(["en", "hi"]).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const expanded = newsroomEnabled();
    const db = publicDb();
    type PublicAuthor = {
      id: string;
      slug: string;
      name_hi: string;
      name_en: string | null;
      avatar_media_id: string | null;
      designation: string | null;
      bio_hi: string | null;
      bio_en: string | null;
      verified: boolean;
      public_profile: unknown;
      merged_into: string | null;
    };
    const read = (field: "slug" | "id", value: string) =>
      db
        .from("authors")
        .select(
          "id,slug,name_hi,name_en,designation,bio_hi,bio_en,avatar_media_id" +
            (expanded ? ",verified,public_profile,merged_into" : ""),
        )
        .eq(field, value)
        .returns<PublicAuthor[]>()
        .maybeSingle();
    let result = await read("slug", data.slug);
    if (result.data?.merged_into) result = await read("id", result.data.merged_into);
    if (result.error) throw new Error("Author unavailable.");
    const author = result.data;
    if (!author) return null;
    const aliases = expanded
      ? await db
          .from("authors")
          .select("id")
          .eq("merged_into" as never, author.id)
      : { data: [], error: null };
    if (aliases.error) throw new Error("Cannot load bylines.");
    const [[portrait], feed] = await Promise.all([
      withPhotos(db, [author]),
      readPublication({
        authorIds: [author.id, ...aliases.data.map((x) => x.id)],
        lang: data.lang,
        page: data.page,
        pageSize: 12,
        ...(data.category ? { category: data.category } : {}),
      }),
    ]);
    const fields = details.parse(author.public_profile ?? {});
    return {
      id: author.id,
      slug: author.slug,
      photo: portrait?.photo,
      designation: author.designation,
      verified: !!author.verified,
      name: data.lang === "en" ? author.name_en || author.name_hi : author.name_hi,
      bio: data.lang === "en" ? author.bio_en : author.bio_hi,
      fields: { ...fields, social: author.verified ? fields.social : [] },
      articles: feed.articles,
      total: feed.total,
      categories: feed.categories,
    };
  });

// Only searchable public credits on released stories can appear in the reader's picker.
export const publishedAuthors = createServerFn({ method: "GET" })
  .validator(
    z.object({
      q: z.string().max(80),
      lang: z.enum(["hi", "en"]),
      page: z.number().int().min(0).max(100000),
    }),
  )
  .handler(async ({ data }) => {
    if (!newsroomEnabled()) return { rows: [], more: false };
    let query = publicDb()
      .from("authors")
      .select("id,name_hi,name_en,article_authors!inner(articles!inner(language))")
      .eq("article_authors.articles.language", data.lang);
    const q = data.q.replace(/[^\p{L}\p{M}\p{N} -]/gu, "").trim();
    if (q)
      query = query.or(
        ["name_hi", "name_en", "slug"].map((k) => k + ".ilike.%" + q + "%").join(","),
      );
    const { data: rows, error } = await query
      .order(data.lang === "en" ? "name_en" : "name_hi")
      .order("id")
      .range(data.page * 12, data.page * 12 + 12)
      .limit(1, { referencedTable: "article_authors" })
      .returns<{ id: string; name_hi: string; name_en: string | null }[]>();
    if (error) throw new Error("Authors unavailable.");
    return {
      rows: rows
        .slice(0, 12)
        .map((a) => ({ id: a.id, name: data.lang === "en" ? a.name_en || a.name_hi : a.name_hi })),
      more: rows.length > 12,
    };
  });

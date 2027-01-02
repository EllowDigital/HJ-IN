import { readPublication, publicDb } from "./publication.server";
export const PAGE_SIZE = 12;
export async function searchPublication(filter: {
  q?: string;
  lang?: "hi" | "en" | undefined;
  author?: string | undefined;
  from?: string | undefined;
  until?: string | undefined;
  sort?: "latest" | "relevance" | undefined;
  category?: string;
  tag?: string;
  page: number;
  state?: string;
  city?: string;
  country?: string;
  district?: string;
  coverage?: string;
}) {
  return readPublication({ ...filter, pageSize: PAGE_SIZE });
}

/** The anonymous join hides labels attached exclusively to unpublished drafts. */
export async function publicTags(input: { slug?: string | undefined; q?: string | undefined }) {
  let query = publicDb()
    .from("tags")
    .select("slug,name_hi,article_tags!inner()")
    .eq("is_active", true);
  if (input.slug) query = query.eq("slug", input.slug);
  else if (input.q) query = query.ilike("name_hi", "%" + input.q.replace(/[\\%_]/g, "\\$&") + "%");
  const { data, error } = await query
    .order("name_hi")
    .order("slug")
    .limit(input.slug ? 1 : 12)
    .returns<{ name_hi: string; slug: string }[]>();
  if (error) throw new Error("टैग उपलब्ध नहीं हैं।");
  return data.map(({ slug, name_hi }) => ({ slug, name_hi }));
}

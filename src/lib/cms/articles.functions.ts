import { placeKey } from "@/data/locations";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import type { Json } from "@/integrations/supabase/types";
import { articleImageIds, withImageSources } from "./article-images";
import { validateContent } from "./content";
import { articleInputSchema } from "./article-input";
import { normalizeLocations, secondaryCategories } from "./classification";
import { mediaDeliveryUrl } from "./cloudinary.server";

export const articleOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireStaff(context.supabase, context.userId);
    const [categories, authors, tags] = await Promise.all([
      context.supabase
        .from("categories")
        .select("id,name_hi,parent_id")
        .eq("is_active", true)
        .limit(1000),
      context.supabase.from("authors").select("id,name_hi").eq("is_active", true).limit(1000),
      context.supabase.from("tags").select("id,name_hi").eq("is_active", true).limit(1000),
    ]);
    if (categories.error || authors.error || tags.error)
      throw new Error("Author or category options unavailable.");
    return {
      categories: categories.data ?? [],
      authors: authors.data ?? [],
      tags: tags.data ?? [],
    };
  });
export const getEditorialArticle = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await requireStaff(context.supabase, context.userId);
    const { data: article, error } = await context.supabase
      .from("articles")
      .select(
        "id,article_number,title,subtitle,slug,excerpt,content,category_id,coverage_level,location_scope,location_state,location_city,author_id,seo_title,seo_description,status,published_at,scheduled_at,updated_at,is_featured,is_breaking,featured_media_id,social_media_id",
      )
      .eq("language", "hi")
      .eq("id", data.id)
      .is("trashed_at", null)
      .maybeSingle();
    if (error || !article) throw new Error("Article unavailable.");
    const [tagLinks, assigned, locations, videos] = await Promise.all([
      context.supabase.from("article_tags").select("tag_id").eq("article_id", data.id),
      context.supabase.from("article_categories").select("category_id").eq("article_id", data.id),
      context.supabase
        .from("article_locations")
        .select("country,state,district,city")
        .eq("article_id", data.id),
      context.supabase
        .from("article_media")
        .select("media_asset_id")
        .eq("article_id", data.id)
        .eq("purpose", "video")
        .limit(1),
    ]);
    if (tagLinks.error || videos.error || assigned.error || locations.error)
      throw new Error("Could not load categories and locations.");

    const videoId = videos.data?.[0]?.media_asset_id ?? null;
    const body = article.content as { blocks?: Record<string, unknown>[] };
    const blocks = body?.blocks ?? [];
    const ids = [
      ...new Set(
        [...articleImageIds(blocks), article.featured_media_id, videoId].filter(
          (id): id is string => Boolean(id),
        ),
      ),
    ];
    // Resolve the RLS-visible media together before mounting the editor. A late
    // media request must never overwrite typing or a newly selected cover.
    const { data: assets, error: mediaError } = ids.length
      ? await context.supabase
          .from("media_assets")
          .select("id,secure_url,resource_type")
          .eq("status", "ready")
          .in("id", ids)
      : { data: [], error: null };
    const urls = new Map<string, string>();
    let unsigned = false;
    await Promise.all(
      (assets ?? []).map(async (asset) => {
        try {
          urls.set(asset.id, await mediaDeliveryUrl(asset));
        } catch {
          // Keep a verified reference editable even when preview signing is unavailable.
          unsigned = true;
          if (asset.secure_url.startsWith("https://res.cloudinary.com/"))
            urls.set(asset.id, asset.secure_url);
        }
      }),
    );
    return {
      article: { ...article, content: { ...body, blocks: withImageSources(blocks, urls) } as Json },
      videoId,
      videoUrl: videoId ? (urls.get(videoId) ?? "") : "",
      featuredUrl: article.featured_media_id ? (urls.get(article.featured_media_id) ?? "") : "",
      mediaUnavailable: unsigned || Boolean(mediaError) || urls.size !== ids.length,
      secondaryCategories: (assigned.data ?? [])
        .map((c) => c.category_id)
        .filter((id) => id !== article.category_id),
      locations: (locations.data ?? []).map((l) => ({
        country: l.country,
        state: l.state ?? "",
        district: l.district ?? "",
        city: l.city ?? "",
      })),
      tags: tagLinks.data.map((t) => t.tag_id),
    };
  });
export const saveArticle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(articleInputSchema)
  .handler(async ({ data, context }) => {
    const role = await requireStaff(context.supabase, context.userId);
    if (role === "journalist" && !["draft", "in_review"].includes(data.status))
      throw new Error("Journalists cannot publish or schedule articles.");
    if (
      data.status === "scheduled" &&
      (!data.scheduled_at || new Date(data.scheduled_at).getTime() <= Date.now())
    )
      throw new Error("Choose a future publication time.");
    if (data.location_scope !== "none" && !data.location_state) throw new Error("Select a state.");
    if (data.location_scope === "city" && !data.location_city)
      throw new Error("Choose or enter a city.");
    const { tags, media: ignoredMedia, ...article } = data;
    if (article.secondary_categories)
      article.secondary_categories = secondaryCategories(
        article.category_id,
        article.secondary_categories,
      );
    if (article.coverage_level && article.locations)
      article.locations = normalizeLocations(article.coverage_level, article.locations).map(
        (l) => ({
          country: placeKey(l.country),
          state: placeKey(l.state),
          district: placeKey(l.district),
          city: placeKey(l.city),
        }),
      );
    if (article.locations) {
      const first = article.locations[0];
      article.location_scope = first?.city ? "city" : first?.state ? "state" : "none";
      article.location_city = first?.city || null;
      article.location_state = first?.state || null;
    }
    if (article.location_scope === "none") article.location_state = null;
    if (article.location_scope !== "city") article.location_city = null;
    const media = validateContent(article.content.blocks);
    void ignoredMedia;
    const referenced = [
      ...new Set(
        [...media, article.featured_media_id, article.social_media_id].filter((id): id is string =>
          Boolean(id),
        ),
      ),
    ];
    const { data: assets, error: mediaError } = referenced.length
      ? await context.supabase
          .from("media_assets")
          .select("id,secure_url,resource_type")
          .in("id", referenced)
          .eq("status", "ready")
      : { data: [], error: null };
    if (
      mediaError ||
      (assets ?? []).length !== referenced.length ||
      assets?.some((a) => a.resource_type !== "image")
    )
      throw new Error("Choose ready images from the media library.");
    article.content.blocks = withImageSources(
      article.content.blocks,
      new Map(assets.map((a) => [a.id, a.secure_url])),
    );
    const { data: saved, error } = await context.supabase.rpc("save_hindi_article", {
      _article: article as unknown as Json,
      _tags: tags,
      _media: media,
    });
    if (error)
      throw new Error(
        error.code === "23505"
          ? "This URL slug is already in use. Choose a different slug."
          : error.message.includes("changed elsewhere")
            ? "Another editor saved changes. Keep a copy of your edits and reload."
            : "Could not save. Check permissions and article details.",
      );
    return z
      .object({
        id: z.string().uuid(),
        article_number: z.number(),
        updated_at: z.string(),
        published_at: z.string().nullable(),
      })
      .parse(saved);
  });
export const articleHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid(), page: z.number().int().min(0).max(10000) }))
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId);
    const { data: rows, error } = await context.supabase
      .from("article_revisions")
      .select("revision,saved_at,snapshot")
      .eq("article_id", data.id)
      .order("revision", { ascending: false })
      .range(data.page * 5, data.page * 5 + 5);
    if (error) throw new Error("Revision history unavailable.");
    return {
      more: rows.length > 5,
      rows: rows.slice(0, 5).map((row) => {
        const old = z
          .object({
            title: z.string(),
            excerpt: z.string().nullable(),
            content: z.object({ blocks: z.array(z.unknown()) }),
          })
          .parse(row.snapshot);
        return {
          revision: row.revision,
          date: row.saved_at,
          title: old.title,
          excerpt: old.excerpt,
          body: plainText(old.content.blocks),
        };
      }),
    };
  });
function plainText(nodes: unknown[]): string {
  return nodes
    .map((item) => {
      const node = item as { text?: string; content?: unknown[] };
      return node.text ?? (node.content ? plainText(node.content) : "");
    })
    .join(" ");
}
// Removing a story is reversible. Its aliases, media links, and version history stay attached.
export const changeArticleTrash = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: z.string().uuid(),
      version: z.string().datetime({ offset: true }),
      restore: z.boolean(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId, true);
    const query = context.supabase
      .from("articles")
      .update({
        status: data.restore ? "draft" : "archived",
        trashed_at: data.restore ? null : new Date().toISOString(),
        scheduled_at: null,
        updated_by: context.userId,
      })
      .eq("id", data.id)
      .eq("language", "hi")
      .eq("updated_at", data.version);
    const { data: row, error } = await (
      data.restore ? query.not("trashed_at", "is", null) : query.is("trashed_at", null)
    )
      .select("id")
      .single();
    if (error || !row)
      throw new Error("Unable to update this article. Refresh it and check your permissions.");
    return row;
  });

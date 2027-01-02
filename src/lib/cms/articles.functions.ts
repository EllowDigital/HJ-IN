import { readTerms } from "./taxonomy.server";
import { act, deskDb, workingCopy, newsroomEnabled, service } from "./desk.server";
import { setResponseHeader } from "@tanstack/react-start/server";
import { type NewsClient } from "./control.server";
import { withPhotos } from "./profiles.server";
import { blankEditorial } from "./desk";
import { canAdminister } from "./permissions";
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

const bylineFields = "id,name_hi,name_en,profile_id,avatar_media_id";
type BylineRow = {
  id: string;
  name_hi: string;
  name_en: string | null;
  profile_id: string | null;
  avatar_media_id: string | null;
};
async function bylineOptions(db: NewsClient, rows: BylineRow[], userId: string) {
  return (await withPhotos(db, rows)).map(({ id, name_hi, name_en, photo, profile_id }) => ({
    id,
    name_hi,
    name_en,
    photo,
    mine: profile_id === userId,
  }));
}

// Resolve the writer separately so a large directory can never hide their linked identity.
export const findBylines = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ q: z.string().max(140), page: z.number().int().min(0).max(1000000) }))
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId, true);
    setResponseHeader("Cache-Control", "private, no-store");
    const db = await service();
    const q = data.q.replace(/[^\p{L}\p{M}\p{N} -]/gu, "").trim();
    let query = db.from("authors").select(bylineFields).eq("is_active", true);
    if (q)
      query = query.or(
        ["name_hi", "name_en", "slug"].map((k) => k + ".ilike.%" + q + "%").join(","),
      );
    const result = await query
      .order("name_hi")
      .order("id")
      .range(data.page * 25, data.page * 25 + 25);
    if (result.error) throw new Error("Could not load active authors.");
    return {
      rows: await bylineOptions(db, result.data.slice(0, 25), context.userId),
      more: result.data.length > 25,
    };
  });

export const articleOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireStaff(context.supabase, context.userId);
    const db = newsroomEnabled() ? await service() : context.supabase;
    setResponseHeader("Cache-Control", "private, no-store");
    const active = db.from("authors").select(bylineFields).eq("is_active", true);
    const [categories, authors, tags] = await Promise.all([
      readTerms(context.supabase, "categories", "picker"),
      newsroomEnabled()
        ? active.eq("profile_id", context.userId)
        : active.order("name_hi").limit(1000),
      readTerms(context.supabase, "tags", "picker"),
    ]);
    if (authors.error) throw new Error("Author or category options unavailable.");
    return {
      categories: categories.map(({ id, name_hi, parent_id }) => ({
        id,
        name_hi,
        parent_id: parent_id ?? null,
      })),
      authors: await bylineOptions(db, authors.data, context.userId),
      tags: tags.map(({ id, name_hi }) => ({ id, name_hi })),
    };
  });
export const getEditorialArticle = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await requireStaff(context.supabase, context.userId);
    const { data: row, error } = await context.supabase
      .from("articles")
      .select(
        "id,language,translation_group_id,article_number,title,subtitle,slug,excerpt,content,category_id,coverage_level,location_scope,location_state,location_city,author_id,seo_title,seo_description,status,published_at,scheduled_at,updated_at,is_featured,is_breaking,featured_media_id,social_media_id",
      )
      .in("language", newsroomEnabled() ? ["hi", "en"] : ["hi"])
      .eq("id", data.id)
      .is("trashed_at", null)
      .maybeSingle();
    if (error || !row) throw new Error("Article unavailable.");
    const working = newsroomEnabled() ? await workingCopy(context.supabase, data.id) : null;
    setResponseHeader("Cache-Control", "private, no-store");
    const bodyData = working?.body;
    let credited: Awaited<ReturnType<typeof bylineOptions>> = [];
    const credits =
      working?.credits ??
      (row.author_id ? [{ id: row.author_id, kind: "primary" as const, visible: true }] : []);
    if (credits.length) {
      const db = working ? await service() : context.supabase;
      const names = await db
        .from("authors")
        .select(bylineFields)
        .in(
          "id",
          credits.map((c) => c.id),
        );
      if (names.error) throw new Error("Could not load story credits.");
      credited = await bylineOptions(db, names.data, context.userId);
    }
    const article = {
      ...row,
      ...bodyData,
      id: row.id,
      updated_at: working?.task.updated_at ?? row.updated_at,
    };
    const other = newsroomEnabled()
      ? await context.supabase
          .from("articles")
          .select("id,article_number,language,status")
          .eq("translation_group_id", row.translation_group_id)
          .neq("id", row.id)
          .is("trashed_at", null)
          .maybeSingle()
      : null;
    if (other?.error) throw new Error("Cannot verify the linked edition.");
    const otherDesk = other?.data
      ? await deskDb(context.supabase)
          .from("hj_desk")
          .select("stage")
          .eq("article_id", other.data.id)
          .maybeSingle()
      : null;
    if (otherDesk?.error) throw new Error("Cannot verify the translation stage.");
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

    const videoId = bodyData
      ? (bodyData.video_id ?? null)
      : (videos.data?.[0]?.media_asset_id ?? null);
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
      credited,
      translation: other?.data
        ? {
            article_number: other.data.article_number,
            language: other.data.language,
            status: otherDesk?.data?.stage ?? other.data.status,
          }
        : null,
      stage: working?.task.stage ?? null,
      credits,
      editorial: bodyData?.editorial ?? blankEditorial,
      article: { ...article, content: { ...body, blocks: withImageSources(blocks, urls) } as Json },
      videoId,
      videoUrl: videoId ? (urls.get(videoId) ?? "") : "",
      featuredUrl: article.featured_media_id ? (urls.get(article.featured_media_id) ?? "") : "",
      mediaUnavailable: unsigned || Boolean(mediaError) || urls.size !== ids.length,
      secondaryCategories:
        bodyData?.secondary_categories ??
        (assigned.data ?? []).map((c) => c.category_id).filter((id) => id !== article.category_id),
      locations:
        bodyData?.locations ??
        (locations.data ?? []).map((l) => ({
          country: l.country,
          state: l.state ?? "",
          district: l.district ?? "",
          city: l.city ?? "",
        })),
      tags: bodyData?.tags ?? tagLinks.data.map((t) => t.tag_id),
    };
  });
export const saveArticle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(articleInputSchema)
  .handler(async ({ data, context }) => {
    const role = await requireStaff(context.supabase, context.userId);
    if (
      (newsroomEnabled() || !canAdminister(role)) &&
      !["draft", "in_review"].includes(data.status)
    )
      throw new Error("Publish from the review desk.");
    if (
      !newsroomEnabled() &&
      (data.language === "en" || data.credits || data.editorial || data.translation_of)
    )
      throw new Error("The newsroom upgrade is required.");
    if (!newsroomEnabled() && !canAdminister(role)) {
      const own = data.id
        ? await context.supabase.from("articles").select("author_id").eq("id", data.id).single()
        : null;
      const linked = data.id
        ? null
        : await context.supabase
            .from("authors")
            .select("id")
            .eq("profile_id", context.userId)
            .eq("is_active", true)
            .maybeSingle();
      if (
        own?.error ||
        linked?.error ||
        data.author_id !== (own ? own.data?.author_id : (linked?.data?.id ?? null))
      )
        throw new Error("Byline is locked.");
    }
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
    // Match the database's per-language unique constraint. Keep the constraint
    // authoritative when two editors choose the same slug simultaneously.
    let sameSlug = context.supabase
      .from("articles")
      .select("id")
      .eq("language", article.language ?? "hi")
      .eq("slug", article.slug);
    if (article.id) sameSlug = sameSlug.neq("id", article.id);
    const conflict = await sameSlug.limit(1);
    if (conflict.error) throw new Error("Could not check URL slug. Try again.");
    if (conflict.data.length)
      throw new Error("URL slug already in use. Choose another slug in SEO.");
    void ignoredMedia;
    const referenced = [
      ...new Set(
        [
          ...media,
          ...(article.editorial?.gallery ?? []),
          article.featured_media_id,
          article.social_media_id,
        ].filter((id): id is string => Boolean(id)),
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
    if (newsroomEnabled()) {
      if (!article.credits || !article.language)
        throw new Error("Reload the editor to set the byline and language.");
      if (data.status === "in_review" && !article.author_id)
        throw new Error("Select an author before submitting.");
      let source: string | null = null;
      if (!article.id && article.translation_of) {
        const { data: original, error } = await context.supabase
          .from("articles")
          .select("id")
          .eq("article_number", Number(article.translation_of))
          .neq("language", article.language)
          .is("trashed_at", null)
          .single();
        if (error || !original)
          throw new Error("Original article not found in the other language.");
        source = original.id;
      }
      return act(context.userId, data.status === "in_review" ? "submit" : "save", {
        ...article,
        translation_of: source,
        editorial: article.editorial ?? blankEditorial,
        tags,
        media,
      });
    }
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
    if (newsroomEnabled()) {
      const { task } = await workingCopy(context.supabase, data.id);
      if (task.revision) {
        const versions = await deskDb(await service())
          .from("hj_versions")
          .select("revision,saved_at,body")
          .eq("article_id", data.id)
          .order("revision", { ascending: false })
          .range(data.page * 5, data.page * 5 + 5);
        if (versions.error) throw new Error("Revision history unavailable.");
        return {
          more: versions.data.length > 5,
          rows: versions.data.slice(0, 5).map((v) => ({
            revision: v.revision,
            date: v.saved_at,
            title: v.body.title,
            excerpt: v.body.excerpt,
            body: plainText((v.body.content as { blocks: unknown[] }).blocks),
          })),
        };
      }
    }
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
    if (newsroomEnabled()) {
      const { error } = await (
        await service()
      ).rpc(
        "hj_trash" as never,
        {
          _actor: context.userId,
          _id: data.id,
          _version: data.version,
          _restore: data.restore,
        } as never,
      );
      if (error)
        throw new Error("This article changed or cannot be moved. Reload before trying again.");
      return { id: data.id };
    }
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

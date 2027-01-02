import { readDirectory } from "@/lib/read-directory.server";
import { editorialDay, sortTerms, termKey } from "./taxonomy";
import { readTerms, storeTerm } from "./taxonomy.server";
import { withPhotos } from "./profiles.server";
import { service, act } from "./desk.server";
import { canAdminister, isReviewer } from "./permissions";
import { newsroomEnabled } from "./desk.server";
import { placeKey } from "@/data/locations";
import { isArticleNumber } from "@/lib/share";
import type { Database } from "@/integrations/supabase/types";
import type { Json } from "@/integrations/supabase/types";
import { publicationTimestamp } from "./article-input";
import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import { categoryDescendants } from "./classification";
import { applyArticleFilters } from "./listing";

export const recordTables = [
  "articles",
  "categories",
  "tags",
  "authors",
  "media_assets",
  "breaking_news",
  "contact_messages",
  "profiles",
  "audit_logs",
  "article_view_stats",
  "site_settings",
] as const;
export type RecordTable = (typeof recordTables)[number];
const listSchema = z.object({
  category: z.string().uuid().optional(),
  tag: z.string().uuid().optional(),
  flag: z.enum(["featured", "breaking"]).optional(),
  termSort: z.enum(["name", "used", "manual"]).optional(),
  coverage: z.enum(["none", "local", "district", "state", "national", "international"]).optional(),
  country: z.string().max(80).optional(),
  state: z.string().max(80).optional(),
  district: z.string().max(80).optional(),
  city: z.string().max(80).optional(),
  table: z.enum(recordTables),
  page: z.number().int().min(0).max(10000).default(0),
  q: z.string().max(120).default(""),
  status: z
    .enum(["", "draft", "in_review", "scheduled", "published", "archived", "trash"])
    .default(""),
  author: z.string().uuid().optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  sort: z.enum(["updated", "published", "oldest", "number"]).optional(),
});
export const listRecords = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(listSchema)
  .handler(async ({ data, context }) => {
    setResponseHeader("Cache-Control", "no-store");
    await requireStaff(
      context.supabase,
      context.userId,
      (newsroomEnabled() && data.table !== "articles") ||
        ["profiles", "contact_messages", "site_settings", "audit_logs"].includes(data.table) ||
        (data.table === "articles" && data.status === "trash"),
    );
    if (data.table === "categories" || data.table === "tags") {
      const all = await readTerms(context.supabase, data.table, "manage");
      const byId = new Map(all.map((row) => [row.id, row.name_hi]));
      const children = new Map<string, number>();
      for (const row of all)
        if (row.parent_id) children.set(row.parent_id, (children.get(row.parent_id) ?? 0) + 1);
      const key = termKey(data.q);
      const terms = sortTerms(
        all.filter((row) => !key || termKey(row.name_hi + " " + row.slug).includes(key)),
        data.termSort ?? (data.table === "categories" ? "manual" : "name"),
      );
      return {
        count: terms.length,
        rows: terms.slice(data.page * 20, data.page * 20 + 20).map((row) => ({
          ...row,
          parent: row.parent_id ? (byId.get(row.parent_id) ?? null) : null,
          children: children.get(row.id) ?? 0,
        })) as Record<string, Json>[],
      };
    }
    const geo =
      data.table === "articles" &&
      Boolean(data.country || data.state || data.district || data.city);
    const columns =
      data.table === "articles"
        ? `id,language,${newsroomEnabled() && data.status !== "trash" ? "hj_desk!inner(stage,revision,updated_at,working_title)," : ""}title,slug,article_number,status,updated_at,published_at,is_breaking,is_featured,${data.tag ? "article_tags!inner(tag_id)," : ""}article_categories${data.category ? "!inner" : ""}(category_id),article_locations${geo ? "!inner" : ""}(country,state,district,city)`
        : ((
            {
              authors:
                "id,updated_at,name_hi,bio_hi,slug,is_active,designation,profile_id,avatar_media_id",
              breaking_news:
                "id,updated_at,text_hi,starts_at,expires_at,link,display_order,is_active",
              media_assets: "id,resource_type,status,created_at",
              site_settings: "id,setting_key,updated_at",
            } as Record<string, string>
          )[data.table] ?? "*");
    let query = context.supabase
      .from(data.table)
      .select(columns, { count: "exact" })
      .order(
        data.table === "articles"
          ? data.sort === "number"
            ? "article_number"
            : data.sort === "published" || data.sort === "oldest"
              ? "published_at"
              : "updated_at"
          : data.table === "site_settings"
            ? "updated_at"
            : "created_at",
        { ascending: data.sort === "oldest", nullsFirst: false },
      )
      .order("id", { ascending: false })
      .range(data.page * 20, data.page * 20 + 19);
    if (data.table === "articles") {
      query = applyArticleFilters(query, data, newsroomEnabled());
      query =
        data.status === "trash"
          ? query.not("trashed_at", "is", null)
          : query.is("trashed_at", null);
      if (data.tag) query = query.eq("article_tags.tag_id", data.tag);
      if (data.flag)
        query = query.filter(data.flag === "featured" ? "is_featured" : "is_breaking", "eq", true);
      if (data.author) query = query.filter("author_id", "eq", data.author);
      if (data.from) query = query.gte("published_at", data.from + "T00:00:00+05:30");
      if (data.to)
        query = query.lt(
          "published_at",
          new Date(Date.parse(data.to + "T00:00:00+05:30") + 86400000).toISOString(),
        );
      if (data.category) {
        const categories = await readDirectory(
          (first, last) =>
            context.supabase
              .from("categories")
              .select("id,parent_id")
              .order("id")
              .range(first, last),
          "Categories could not be loaded.",
        );
        query = query.in(
          "article_categories.category_id",
          categoryDescendants(categories, data.category),
        );
      }
      if (data.coverage === "local" || data.coverage === "state")
        query = query.or(
          `coverage_level.eq.${data.coverage},and(coverage_level.eq.none,location_scope.eq.${data.coverage === "local" ? "city" : "state"})`,
        );
      else if (data.coverage) {
        query = query.filter("coverage_level", "eq", data.coverage);
        if (data.coverage === "none") query = query.filter("location_scope", "eq", "none");
      }
      for (const field of ["country", "state", "district", "city"] as const)
        if (data[field]) query = query.eq(`article_locations.${field}`, placeKey(data[field]));
    }
    if (data.table === "articles" && isArticleNumber(data.q.trim().replace(/^#/, "")))
      query = query.filter("article_number", "eq", Number(data.q.trim().replace(/^#/, "")));
    else if (data.q) {
      const field =
        data.table === "articles"
          ? newsroomEnabled() && data.status !== "trash"
            ? "hj_desk.working_title"
            : "title"
          : data.table === "media_assets"
            ? "cloudinary_public_id"
            : data.table === "contact_messages"
              ? "subject"
              : data.table === "profiles"
                ? "full_name"
                : data.table === "breaking_news"
                  ? "text_hi"
                  : data.table === "site_settings"
                    ? "setting_key"
                    : data.table === "authors"
                      ? "name_hi"
                      : null;
      if (field) query = query.ilike(field, `%${data.q.replace(/[%_]/g, "")}%`);
    }
    const { data: rows, error, count } = await query.returns<Record<string, Json>[]>();
    if (error?.code === "PGRST103") return { rows: [], count: 0 };
    if (error) throw new Error("Records could not be loaded.");
    const safeRows = (rows ?? []).map((row) => {
      if (data.table === "articles" && newsroomEnabled() && row["hj_desk"]) {
        const task = (Array.isArray(row["hj_desk"]) ? row["hj_desk"][0] : row["hj_desk"]) as Record<
          string,
          Json
        >;
        if (row["status"] === "published") row["published_title"] = row["title"] ?? null;
        if (task["working_title"]) row["title"] = task["working_title"];
        row["desk_version"] = task["updated_at"] ?? null;
        row["desk_stage"] = task["stage"] ?? null;
        row["revision"] = task["revision"] ?? 0;
      }
      if ("search_vector" in row) {
        const { search_vector, ...dto } = row;
        void search_vector;
        return dto;
      }
      return row;
    });
    if (data.table === "authors") {
      const photos = await withPhotos(
        context.supabase,
        safeRows.map((row) => ({
          avatar_media_id:
            typeof row["avatar_media_id"] === "string" ? row["avatar_media_id"] : null,
        })),
      );
      safeRows.forEach((row, index) => {
        row["photo"] = photos[index]?.photo ?? null;
      });
    }
    return { rows: safeRows, count: count ?? 0 };
  });
// Filters must cover the directory even when an editor only has one allowed
// byline. Use the caller's read policies and omit photos and account links.
export const articleFilterOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireStaff(context.supabase, context.userId);
    setResponseHeader("Cache-Control", "private, no-store");
    const db = context.supabase;
    const [categories, tags, authors] = await Promise.all([
      readTerms(db, "categories", "filter"),
      readTerms(db, "tags", "filter"),
      readDirectory(
        (first, last) =>
          db.from("authors").select("id,name_hi").order("name_hi").order("id").range(first, last),
        "Author filters unavailable.",
      ),
    ]);
    return {
      categories: categories.map(({ id, name_hi, parent_id }) => ({
        id,
        name_hi,
        parent_id: parent_id ?? null,
      })),
      tags: tags.map(({ id, name_hi }) => ({ id, name_hi })),
      authors,
    };
  });
export const listCategoryOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireStaff(context.supabase, context.userId);
    return (await readTerms(context.supabase, "categories", "filter")).map(
      ({ id, name_hi, parent_id, is_active }) => ({
        id,
        name_hi,
        parent_id: parent_id ?? null,
        is_active,
      }),
    );
  });
const common = {
  id: z
    .string()
    .uuid()
    .default(() => crypto.randomUUID()),
  name_hi: z.string().trim().min(1).max(200).regex(/[ऀ-ॿ]/),
  slug: z
    .string()
    .trim()
    .max(300)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  is_active: z.boolean().default(true),
};
const author = z.object({
  ...common,
  bio_hi: z.string().max(5000).nullable().default(null),
  designation: z.string().max(200).nullable().default(null),
  avatar_media_id: z.string().uuid().nullable().optional(),
});
const breaking = z.object({
  id: z
    .string()
    .uuid()
    .default(() => crypto.randomUUID()),
  text_hi: z.string().trim().min(1).max(500).regex(/[ऀ-ॿ]/),
  link: z
    .string()
    .max(2000)
    .nullable()
    .default(null)
    .refine(
      (v) => !v || /^\/(?!\/)/.test(v) || /^https:\/\//.test(v),
      "Use a website path or HTTPS URL",
    ),
  is_active: z.boolean(),
  display_order: z.number().int(),
  starts_at: publicationTimestamp,
  expires_at: publicationTimestamp.nullable(),
});
export const saveRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      table: z.enum(["categories", "tags", "authors", "breaking_news"]),
      record: z.record(z.string(), z.unknown()),
    }),
  )
  .handler(async ({ data, context }) => {
    const role = await requireStaff(context.supabase, context.userId);
    if (data.table === "categories" || data.table === "tags") {
      const create = data.record["inline"] === true && data.record["id"] === undefined;
      if (!isReviewer(role) || (!create && newsroomEnabled() && !canAdminister(role)))
        throw new Error("Editorial permission required.");
      return {
        ...(await storeTerm(context.supabase, data.table, data.record)),
        kind: "term" as const,
      };
    }
    if (newsroomEnabled() ? !canAdminister(role) || data.table === "authors" : !isReviewer(role))
      throw new Error("Administrative permission required.");
    // A stale form must never recreate a deleted row. The Hindi-name trigger
    // fills name_en on inserts and the update leaves existing translations alone.
    const db = context.supabase;
    if (data.table === "authors" && data.record["avatar_media_id"] != null) {
      const photoId = z.string().uuid().parse(data.record["avatar_media_id"]);
      const image = await db
        .from("media_assets")
        .select("id")
        .eq("id", photoId)
        .eq("resource_type", "image")
        .eq("status", "ready")
        .maybeSingle();
      if (image.error || !image.data)
        throw new Error("Choose an available image from the media library.");
    }
    const target = data.table;
    function writeRecord() {
      if (data.record["id"] !== undefined) {
        const schema = {
          authors: author,
          breaking_news: breaking,
        };
        const { id, ...changes } = schema[target].parse(data.record);
        const version = z.string().datetime({ offset: true }).parse(data.record["updated_at"]);
        return db.from(data.table).update(changes).eq("id", id).eq("updated_at", version);
      }
      type Tables = Database["public"]["Tables"];
      switch (target) {
        case "authors":
          return db
            .from("authors")
            .insert(author.parse(data.record) as Tables["authors"]["Insert"]);
        case "breaking_news":
          return db.from("breaking_news").insert(breaking.parse(data.record));
      }
    }
    const write = writeRecord();
    const result = await write.select("id,updated_at").maybeSingle();
    if (result.error)
      throw new Error("Could not save. Check unique slugs, dates and linked records.");
    if (!result.data)
      throw new Error("The record changed or was removed. Reopen it before saving again.");
    return { ...result.data, kind: "other" as const };
  });
export const reorderCategories = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      items: z
        .array(z.object({ id: z.string().uuid(), version: z.string().datetime({ offset: true }) }))
        .min(2)
        .max(20),
    }),
  )
  .handler(async ({ context, data }) => {
    const role = await requireStaff(context.supabase, context.userId, newsroomEnabled());
    if (!isReviewer(role)) throw new Error("Editorial access required.");
    const { error } = await context.supabase.rpc(
      "hj_reorder_categories" as never,
      { _items: data.items } as never,
    );
    if (error)
      throw new Error(
        error.code === "PGRST202"
          ? "Drag ordering requires the taxonomy database update. You can still edit Display order."
          : "Order could not be saved. Refresh and check for concurrent changes.",
      );
    return { ok: true };
  });
export const deleteRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      table: z.enum(["categories", "tags", "authors", "breaking_news", "contact_messages"]),
      id: z.string().uuid(),
      version: z.string().datetime({ offset: true }),
    }),
  )
  .handler(async ({ data, context }) => {
    const role = await requireStaff(
      context.supabase,
      context.userId,
      data.table === "contact_messages",
    );
    if (newsroomEnabled() ? !canAdminister(role) || data.table === "authors" : !isReviewer(role))
      throw new Error("Administrative permission required.");
    const { error, data: deleted } = await context.supabase
      .from(data.table)
      .delete()
      .eq("id", data.id)
      .eq("updated_at", data.version)
      .select("id");
    if (error?.code === "23503")
      throw new Error(
        "An article, revision or child category still uses this entry. Deactivate it to keep the link intact.",
      );
    if (error || !deleted?.length)
      throw new Error(
        "This record could not be deleted. Refresh the record and check permissions and linked references.",
      );
    return { ok: true };
  });
export const updateContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: z.string().uuid(),
      version: z.string().datetime({ offset: true }),
      status: z.enum(["read", "resolved", "spam"]),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireStaff(context.supabase, context.userId, true);
    const { data: updated, error } = await context.supabase
      .from("contact_messages")
      .update({ status: data.status })
      .eq("id", data.id)
      .eq("updated_at", data.version)
      .select("id")
      .maybeSingle();
    if (error || !updated) throw new Error("Message unavailable or changed. Refresh the inbox.");
    return { ok: true };
  });
export const dashboardData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const role = await requireStaff(context.supabase, context.userId);
    setResponseHeader("Cache-Control", "no-store");
    const statuses = ["published", "draft", "in_review", "scheduled"] as const;
    const countsPromise = Promise.all(
      statuses.map(async (status) => {
        const { count, error } = await context.supabase
          .from("articles")
          .select("id", { count: "exact", head: true })
          .eq("status", status)
          .is("trashed_at", null)
          .in("language", newsroomEnabled() ? ["hi", "en"] : ["hi"]);
        if (error) throw new Error("Dashboard unavailable.");
        return { status, count: count ?? 0 };
      }),
    );
    const totalsPromise = Promise.all(
      (["categories", "authors", "media_assets"] as const).map(async (table) => {
        const total = context.supabase.from(table).select("id", { count: "exact", head: true });
        const { count, error } = await (table === "media_assets"
          ? total.filter("status", "eq", "ready")
          : total);
        if (error) throw new Error("Dashboard unavailable.");
        return { table, count: count ?? 0 };
      }),
    );
    let recentPromise = context.supabase
      .from("articles")
      .select("id,title,status,article_number,updated_at")
      .is("trashed_at", null)
      .in("language", newsroomEnabled() ? ["hi", "en"] : ["hi"])
      .order("updated_at", { ascending: false })
      .limit(8);
    if (newsroomEnabled())
      recentPromise = recentPromise.or("language.eq.hi,edition_ready.eq.true,status.neq.published");
    if (!isReviewer(role)) recentPromise = recentPromise.eq("created_by", context.userId);
    const today = editorialDay(new Date());
    const storyCount = async (day: boolean) => {
      let query = context.supabase
        .from("articles")
        .select("id", { count: "exact", head: true })
        .is("trashed_at", null);
      if (!newsroomEnabled()) query = query.eq("language", "hi");
      if (day)
        query = query
          .eq("status", "published")
          .gte("published_at", today + "T00:00:00+05:30")
          .lte("published_at", new Date().toISOString());
      const result = await query;
      if (result.error) throw new Error("Story counts unavailable.");
      return result.count ?? 0;
    };
    const top = async (table: "categories" | "tags") =>
      sortTerms(
        (await readTerms(context.supabase, table, "stats")).filter((row) => row.usage > 0),
        "used",
      )
        .slice(0, 5)
        .map(({ id, name_hi, usage }) => ({ id, name_hi, usage }));
    const [
      all,
      todayCount,
      topCategories,
      topTags,
      counts,
      totals,
      recentResult,
      views,
      published,
      activity,
    ] = await Promise.all([
      storyCount(false),
      storyCount(true),
      top("categories"),
      top("tags"),
      countsPromise,
      totalsPromise,
      recentPromise,
      context.supabase.rpc("editorial_total_views"),
      context.supabase
        .from("articles")
        .select("id,title,article_number,published_at")
        .in("language", newsroomEnabled() ? ["hi", "en"] : ["hi"])
        .eq("status", "published")
        .lte("published_at", new Date().toISOString())
        .or(newsroomEnabled() ? "language.eq.hi,edition_ready.eq.true" : "language.eq.hi")
        .is("trashed_at", null)
        .order("published_at", { ascending: false })
        .limit(8),
      role === "admin" || role === "super_admin"
        ? context.supabase
            .from("audit_logs")
            .select("id,action,entity_type,created_at,changed_fields,profiles(full_name)")
            .order("created_at", { ascending: false })
            .limit(8)
            .returns<
              {
                id: string;
                action: string;
                entity_type: string;
                created_at: string;
                changed_fields: string[];
                profiles: { full_name: string } | null;
              }[]
            >()
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (recentResult.error || views.error || published.error || activity.error)
      throw new Error("Dashboard unavailable.");
    return {
      role,
      all,
      today,
      todayCount,
      topCategories,
      topTags,
      counts,
      totals,
      recent: recentResult.data ?? [],
      views: views.data ?? 0,
      published: published.data ?? [],
      activity: activity.data ?? [],
    };
  });

export const changeStories = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.discriminatedUnion("action", [
      z.object({
        action: z.literal("edit"),
        id: z.string().uuid(),
        version: z.string().datetime({ offset: true }),
        title: z.string().trim().min(1).max(500).regex(/[ऄ-ह]/),
        is_featured: z.boolean(),
        is_breaking: z.boolean(),
      }),
      z.object({
        action: z.enum(["draft", "archived"]),
        ids: z.array(z.string().uuid()).min(1).max(20),
        changes: z
          .array(
            z.object({ id: z.string().uuid(), version: z.string().datetime({ offset: true }) }),
          )
          .min(1)
          .max(20)
          .optional(),
        note: z.string().trim().min(1).max(3000).optional(),
      }),
    ]),
  )
  .handler(async ({ context, data }) => {
    const role = await requireStaff(context.supabase, context.userId);
    if (newsroomEnabled()) {
      if (!canAdminister(role)) throw new Error("Administrator required.");
      if (data.action === "edit") {
        const { data: source } = await context.supabase
          .from("articles")
          .select("status,language")
          .eq("id", data.id)
          .single();
        if (source?.status !== "draft" || source.language !== "hi")
          throw new Error("Open the full editor.");
        const saved = await act(context.userId, "quick", {
          id: data.id,
          title: data.title,
          expected_updated_at: data.version,
          is_featured: data.is_featured,
          is_breaking: data.is_breaking,
        });
        return { count: 1, version: saved.updated_at };
      }
      if (
        !data.note ||
        !data.changes ||
        data.changes.length !== data.ids.length ||
        data.changes.some((item) => !data.ids.includes(item.id))
      )
        throw new Error("Select the current stories and supply a reason.");
      const { data: count, error } = await (
        await service()
      ).rpc(
        "hj_batch" as never,
        {
          _actor: context.userId,
          _changes: data.changes,
          _note: data.note,
          _action: data.action === "draft" ? "unpublish" : "archive",
        } as never,
      );
      if (error) throw new Error("Selection changed. Review the latest versions and retry.");
      return { count: Number(count), version: undefined };
    }
    if (!isReviewer(role)) throw new Error("Editor permission required.");
    const db = context.supabase.from("articles");
    const request =
      data.action === "edit"
        ? db
            .update({
              title: data.title,
              is_featured: data.is_featured,
              is_breaking: data.is_breaking,
              updated_by: context.userId,
            })
            .eq("id", data.id)
            .eq("updated_at", data.version)
        : db
            .update({ status: data.action, scheduled_at: null, updated_by: context.userId })
            .in("id", [...new Set(data.ids)]);
    const { data: changed, error } = await request
      .in("language", newsroomEnabled() ? ["hi", "en"] : ["hi"])
      .is("trashed_at", null)
      .select("id,updated_at");
    if (error || !changed?.length)
      throw new Error("Could not update this article. Reload the page.");
    return { count: changed.length, version: changed[0]?.updated_at };
  });

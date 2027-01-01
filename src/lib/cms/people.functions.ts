import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import { service, deskDb } from "./desk.server";
import { canAdminister } from "./permissions";
import { withPhotos } from "./profiles.server";
import { team } from "./desk.functions";
import { profile, details, type AuthorForm, type DirectoryEntry } from "./people";
import { z } from "zod";
export const directory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      page: z.number().int().min(0).max(100000),
      q: z.string().max(140),
      filter: z.enum(["all", "active", "inactive"]),
    }),
  )
  .handler(async ({ context, data }) => {
    const admin = canAdminister(await requireStaff(context.supabase, context.userId));
    setResponseHeader("Cache-Control", "no-store");
    const db = await service();
    let query = db
      .from("authors")
      .select(
        "id,name_hi,name_en,designation,slug,bio_hi,bio_en,avatar_media_id,profile_id,is_active,created_at,updated_at,verified,public_profile",
        { count: "exact" },
      )
      .is("merged_into" as never, null);
    if (!admin) query = query.eq("profile_id", context.userId);
    if (data.filter !== "all") query = query.eq("is_active", data.filter === "active");
    const q = data.q.replace(/[^\p{L}\p{M}\p{N} -]/gu, "").trim();
    if (q)
      query = query.or(
        ["name_hi", "name_en", "slug", "designation"]
          .map((k) => k + ".ilike.%" + q + "%")
          .join(","),
      );
    const [result, staff] = await Promise.all([
      query
        .order("name_hi")
        .order("id")
        .range(data.page * 24, data.page * 24 + 23)
        .returns<(AuthorForm & { id: string; created_at: string })[]>(),
      admin ? team(db) : [],
    ]);
    if (result.error) throw new Error("Could not load author profiles.");
    const ids = result.data.map((a) => a.id);
    const [photos, emails, stats] = await Promise.all([
      withPhotos(db, result.data),
      deskDb(db).from("hj_contacts").select("*").in("author_id", ids),
      db.rpc("hj_contributions" as never, { _ids: ids } as never),
    ]);
    if (emails.error || stats.error) throw new Error("Could not retrieve author details.");
    const counts = z
      .array(
        z.object({ author_id: z.string(), total: z.number(), last_date: z.string().nullable() }),
      )
      .parse(stats.data);
    const rows: DirectoryEntry[] = photos.map((a) => {
      const email = emails.data.find((e) => e.author_id === a.id);
      const count = counts.find((c) => c.author_id === a.id);
      return {
        ...a,
        designation: a.designation ?? "",
        bio_hi: a.bio_hi ?? "",
        bio_en: a.bio_en ?? "",
        public_profile: details.parse(a.public_profile),
        email: email?.email ?? "",
        show_email: !!email?.show_email,
        total: count?.total ?? 0,
        last_date: count?.last_date ?? null,
      };
    });
    return { admin, rows, staff, total: result.count ?? 0 };
  });
export const saveAuthor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(profile)
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId);
    const { error } = await (
      await service()
    ).rpc("hj_author" as never, { _actor: context.userId, _data: data } as never);
    if (error)
      throw new Error(
        error.code === "23505"
          ? "That slug, address or linked account already belongs to another author."
          : "Check the latest profile, permissions and linked assignments.",
      );
    return true;
  });

// Query the parent edition once. An alias and its successor can share a story.
type Contribution = {
  id: string;
  title: string;
  slug: string;
  article_number: number;
  language: string;
  published_at: string;
  article_authors: { credit: string; visible: boolean; position: number }[];
};
export const authorContributions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid(), page: z.number().int().min(0).max(100000) }))
  .handler(async ({ context, data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const role = await requireStaff(context.supabase, context.userId);
    const db = await service();
    let profileQuery = db
      .from("authors")
      .select("id")
      .eq("id", data.id)
      .is("merged_into" as never, null);
    if (!canAdminister(role)) profileQuery = profileQuery.eq("profile_id", context.userId);
    const person = await profileQuery.maybeSingle();
    if (person.error || !person.data) throw new Error("Author history unavailable.");
    const aliases = await db
      .from("authors")
      .select("id")
      .eq("merged_into" as never, data.id);
    if (aliases.error) throw new Error("Could not load author credits.");
    const now = new Date().toISOString();
    const result = await db
      .from("articles")
      .select(
        "id,title,slug,article_number,language,published_at,article_authors!inner(credit,visible,position)",
      )
      .in("article_authors.author_id", [data.id, ...aliases.data.map((a) => a.id)])
      .eq("status", "published")
      .is("trashed_at", null)
      .lte("published_at", now)
      .or("language.eq.hi,edition_ready.eq.true")
      .or("scheduled_at.is.null,scheduled_at.lte." + now)
      .order("published_at", { ascending: false })
      .order("id")
      .range(data.page * 12, data.page * 12 + 12)
      .returns<Contribution[]>();
    if (result.error) throw new Error("Could not load the contribution history.");
    return { rows: result.data.slice(0, 12), more: result.data.length > 12 };
  });

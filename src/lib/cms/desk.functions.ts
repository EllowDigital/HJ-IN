import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import { act, service, deskDb, workingCopy, requireNewsroom } from "./desk.server";
import { hasRight, isReviewer, type StaffRole } from "./permissions";
import { stages, command, type Task } from "./desk";
import type { NewsClient } from "./control.server";
import type { Json } from "@/integrations/supabase/types";
async function check(c: { userId: string; supabase: NewsClient }) {
  requireNewsroom();
  setResponseHeader("Cache-Control", "private, no-store");
  return requireStaff(c.supabase, c.userId);
}
const uuid = z.string().uuid();
export const saveChoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      owner: uuid,
      page: z
        .string()
        .regex(/^(workspace|\/admin(?:\/[\w-]+)*)$/)
        .max(140),
      choice: z
        .string()
        .regex(/^[\w-]+$/)
        .max(64),
      value: z.string().max(180),
    }),
  )
  .handler(async ({ context, data }) => {
    await check(context);
    const { owner, ...preference } = data;
    if (owner !== context.userId) throw new Error("Staff session changed.");
    const { error } = await deskDb(await service())
      .from("hj_preferences")
      .upsert(
        { ...preference, user_id: context.userId, updated_at: new Date().toISOString() },
        { onConflict: "user_id,page,choice" },
      );
    if (error) throw new Error("Could not sync preference.");
    return true;
  });
export const notices = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ page: z.number().int().nonnegative().max(100000), unread: z.boolean().optional() }),
  )
  .handler(async ({ context, data }) => {
    await check(context);
    let query = deskDb(context.supabase)
      .from("hj_notifications")
      .select("*")
      .eq("user_id", context.userId);
    if (data.unread) query = query.is("read_at", null);
    const result = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(data.page * 20, data.page * 20 + 20);
    if (result.error) throw new Error("Notifications unavailable.");
    return { rows: result.data.slice(0, 20), more: result.data.length > 20 };
  });
export const readNotice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: uuid.nullable() }))
  .handler(async ({ context, data }) => {
    await check(context);
    let query = deskDb(await service())
      .from("hj_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", context.userId)
      .is("read_at", null);
    if (data.id) query = query.eq("id", data.id);
    if ((await query).error) throw new Error("Could not mark as read.");
    return true;
  });
export const workflow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(command)
  .handler(async ({ context, data }) => {
    await check(context);
    const { action, ...payload } = data;
    return act(context.userId, action, payload);
  });
export const deskList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      stage: z.enum(stages).optional(),
      scope: z.enum(["all", "writing", "reviewing", "approved", "published"]).optional(),
      page: z.number().int().min(0).max(100000),
      size: z.union([z.literal(10), z.literal(20), z.literal(50)]),
      order: z.enum(["deadline", "updated_at", "release_at"]),
      q: z.string().max(90),
    }),
  )
  .handler(async ({ context, data }) => {
    const role = await check(context);
    const db = deskDb(context.supabase);
    let query = db
      .from("hj_desk")
      .select("*,articles!inner(title,article_number,language,status,trashed_at)", {
        count: "exact",
      })
      .is("articles.trashed_at", null);
    if (data.scope && data.scope !== "all") {
      const field = {
        writing: "writer",
        reviewing: "reviewer",
        approved: "approved_by",
        published: "published_by",
      } as const;
      query = query.eq(field[data.scope], context.userId);
    }
    if (data.stage) query = query.eq("stage", data.stage);
    if (data.q.trim()) {
      const q = data.q.trim().replace(/^#/, "");
      query = /^\d+$/.test(q)
        ? query.eq("articles.article_number", Number(q))
        : query.ilike("working_title", "%" + q.replace(/[%_]/g, "") + "%");
    }
    const result = await query
      .order(data.order, { ascending: data.order !== "updated_at", nullsFirst: false })
      .order("article_id")
      .range(data.page * data.size, (data.page + 1) * data.size - 1)
      .returns<
        (Task & {
          articles: { article_number: number; title: string; language: string; status: string };
        })[]
      >();
    if (result.error) throw new Error("Cannot load the review queue.");
    return {
      role,
      rows: result.data.map((t) => ({
        ...t,
        articles: { ...t.articles, title: t.working_title ?? t.articles.title },
      })),
      total: result.count ?? 0,
    };
  });
export async function team(db: NewsClient) {
  const [people, roles] = await Promise.all([
    db.from("profiles").select("id,full_name").eq("is_active", true).order("full_name"),
    db.from("user_roles").select("user_id,role"),
  ]);
  if (people.error || roles.error) throw new Error("Team unavailable.");
  const map = new Map<string, StaffRole>(roles.data.map((r) => [r.user_id, r.role]));
  return people.data.flatMap((p) => (map.has(p.id) ? [{ ...p, role: map.get(p.id)! }] : []));
}
function extract(body: Json) {
  const parsed = z.object({ blocks: z.array(z.unknown()) }).safeParse(body);
  function read(nodes: unknown[]): string {
    return nodes
      .map((n) => {
        const a = n as { text?: string; content?: unknown[] };
        return a.text ?? (Array.isArray(a.content) ? read(a.content) : "");
      })
      .join(" ");
  }
  return parsed.success ? read(parsed.data.blocks) : "";
}
export const editorFeedback = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: uuid, page: z.number().int().min(0).max(100000) }))
  .handler(async ({ context, data }) => {
    await check(context);
    // Check the RLS-visible assignment before reading private event data.
    const visible = await deskDb(context.supabase)
      .from("hj_desk")
      .select("article_id")
      .eq("article_id", data.id)
      .single();
    if (visible.error || !visible.data) throw new Error("Check your assignment.");
    const events = await deskDb(await service())
      .from("hj_events")
      .select("id,kind,note,revision,created_at")
      .eq("article_id", data.id)
      .in("kind", [
        "changes",
        "reject",
        "approve",
        "comment",
        "request",
        "hold",
        "published",
        "withdraw",
        "unpublish",
      ])
      .order("created_at", { ascending: false })
      .order("id")
      .range(data.page * 5, data.page * 5 + 5);
    if (events.error) throw new Error("Feedback unavailable.");
    return { rows: events.data.slice(0, 5), more: events.data.length > 5 };
  });

export const deskStory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: uuid,
      page: z.number().int().nonnegative(),
      historyPage: z.number().int().min(0).max(100000).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const role = await check(context);
    const { task, body, credits, lastEditor } = await workingCopy(context.supabase, data.id);
    const manager = hasRight(role, "assign");
    const reviewer = manager || (task.reviewer === context.userId && isReviewer(role));
    const admin = await service();
    const db = deskDb(admin);
    const start = (data.historyPage ?? 0) * 20;
    let events = db.from("hj_events").select("*").eq("article_id", data.id);
    if (!reviewer) events = events.neq("kind", "note");
    const [article, history, versions, staff, authors] = await Promise.all([
      context.supabase
        .from("articles")
        .select("article_number,title,created_by,language,status,content")
        .eq("id", data.id)
        .is("trashed_at", null)
        .single(),
      events
        .order("created_at", { ascending: false })
        .order("id")
        .range(start, start + 20),
      db
        .from("hj_versions")
        .select("body,revision,actor,saved_at")
        .eq("article_id", data.id)
        .order("revision", { ascending: false })
        .range(data.page * 6, data.page * 6 + 6),
      team(admin),
      credits.length
        ? admin
            .from("authors")
            .select("id,name_hi,profile_id")
            .in(
              "id",
              credits.map((c) => c.id),
            )
        : { data: [], error: null },
    ]);
    if (article.error || history.error || versions.error || authors.error)
      throw new Error("Cannot load this story.");
    const a = article.data;
    const names = new Map(authors.data.map((a) => [a.id, a]));
    const involved = new Set([
      lastEditor,
      task.lock_owner,
      task.writer,
      task.reviewer,
      task.published_by,
      task.approved_by,
      task.reviewed_by,
      a.created_by,
      ...history.data.map((h) => h.actor),
      ...versions.data.map((v) => v.actor),
    ]);
    const known = new Set(staff.map((person) => person.id));
    const former = [...involved].filter((id): id is string => !!id && !known.has(id));
    const previousStaff = former.length
      ? await admin.from("profiles").select("id,full_name").in("id", former)
      : { data: [], error: null };
    if (previousStaff.error) throw new Error("Could not resolve previous staff credits.");
    return {
      task,
      previousStaff: previousStaff.data,
      reviewer,
      manager,
      people: staff.filter((p) => manager || involved.has(p.id)),
      article: {
        ...a,
        content: undefined,
        title: body?.title ?? a.title,
        text: extract(body?.content ?? a.content),
        source: body?.editorial?.source ?? "",
        references: body?.editorial?.references ?? "",
      },
      credits: credits.map((c) => ({ ...c, name: names.get(c.id)?.name_hi ?? "Former author" })),
      self: [
        lastEditor,
        a.created_by,
        task.writer,
        ...authors.data.map((a) => a.profile_id),
      ].includes(context.userId),
      history: history.data.slice(0, 20),
      olderEvents: history.data.length > 20,
      lastEditor: lastEditor ?? null,
      more: versions.data.length > 6,
      versions: versions.data.slice(0, 6).map((v) => ({
        revision: v.revision,
        date: v.saved_at,
        actor: v.actor,
        title: v.body.title,
        text: extract(v.body.content),
        summary: v.body.excerpt,
        authors: v.body.credits?.map((c) => c.kind).join(", "),
      })),
    };
  });

export const stageCounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await check(context);
    const { data, error } = await context.supabase.rpc("hj_stage_counts" as never, {} as never);
    if (error) throw new Error("Cannot load stage counts.");
    return z.record(z.string(), z.number()).parse(data);
  });
export const systemHealth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const role = await check(context);
    if (!hasRight(role, "system")) throw new Error("Developer access required.");
    const db = await service();
    const { developer } = await import("./desk.server");
    const { mailDb, mailReady, subscriptionsReady } = await import("./mail.server");
    const owner = await developer();
    const at = Date.now();
    const count = { count: "exact", head: true } as const;
    const [profile, assignment, scheduled, failures, mail, media] = await Promise.all([
      db.from("profiles").select("is_active").eq("id", owner).maybeSingle(),
      db.from("user_roles").select("role").eq("user_id", owner).maybeSingle(),
      deskDb(db)
        .from("hj_desk")
        .select("article_id", count)
        .eq("stage", "scheduled")
        .lte("release_at", new Date(at - 3600000).toISOString()),
      deskDb(db)
        .from("hj_events")
        .select("id", count)
        .eq("kind", "schedule_failed")
        .gte("created_at", new Date(at - 86400000).toISOString()),
      mailDb(db).from("hj_deliveries").select("id", count).eq("status", "failed"),
      db.from("media_assets").select("id", count).eq("status", "deleting"),
    ]);
    if (profile.error || assignment.error) throw new Error("Unable to verify owner access.");
    return {
      checkedAt: new Date(at).toISOString(),
      activeOwner: !!profile.data?.is_active && assignment.data?.role === "super_admin",
      cloudinary: ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"].every(
        (k) => !!process.env[k],
      ),
      mail: mailReady(),
      newsletters: subscriptionsReady(),
      setup: process.env["ENABLE_FIRST_ADMIN_SETUP"] === "true",
      counts: [
        ["Releases overdue by an hour", scheduled.count],
        ["Scheduling errors in 24 hours", failures.count],
        ["Failed mail deliveries", mail.count],
        ["Pending media deletions", media.count],
      ] as const,
    };
  });
export const diagnostics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ page: z.number().int().nonnegative().max(10000) }))
  .handler(async ({ context, data }) => {
    const role = await check(context);
    if (!hasRight(role, "view_audit")) throw new Error("Administrator required.");
    const client = await service();
    const result = await deskDb(client)
      .from("hj_events")
      .select("id,actor,kind,details,created_at")
      .in("kind", [
        "permission",
        "role",
        "staff_login",
        "announcement",
        "staff_status",
        "merge_author",
        "save_author",
        "queue_mail",
        "mail_archive",
        "mail_retry",
        "mail_draft",
        "mail_template",
        "schedule_failed",
      ])
      .order("created_at", { ascending: false })
      .order("id")
      .range(data.page * 20, data.page * 20 + 20);
    if (result.error) throw new Error("Audit history unavailable.");
    const staff = await team(client);
    const names = new Map(staff.map((p) => [p.id, p.full_name]));
    const { mailReady, subscriptionsReady } = await import("./mail.server");
    return {
      more: result.data.length > 20,
      rows: result.data.slice(0, 20).map((e) => ({
        id: e.id,
        actor: e.actor ? (names.get(e.actor) ?? e.actor) : "System",
        date: e.created_at,
        kind: e.kind,
        details: Object.entries(e.details)
          .map(([k, v]) => k + " " + (names.get(String(v)) ?? String(v)))
          .join(" · "),
      })),
      system:
        role === "super_admin"
          ? {
              database: true,
              cloudinary: [
                "CLOUDINARY_CLOUD_NAME",
                "CLOUDINARY_API_KEY",
                "CLOUDINARY_API_SECRET",
              ].every((k) => !!process.env[k]),
              mail: mailReady(),
              newsletters: subscriptionsReady(),
              setup: process.env["ENABLE_FIRST_ADMIN_SETUP"] === "true",
            }
          : null,
    };
  });

export const planMonth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      page: z.number().int().min(0).max(10000),
    }),
  )
  .handler(async ({ context, data }) => {
    const role = await check(context);
    if (!hasRight(role, "assign")) throw new Error("Assigning editor required.");
    const client = await service();
    const result = await client.rpc(
      "hj_plan" as never,
      { _actor: context.userId, _month: data.month + "-01", _page: data.page } as never,
    );
    if (result.error) throw new Error("Cannot load planning calendar.");
    return z
      .object({
        total: z.number(),
        rows: z.array(
          z.object({
            article_id: uuid,
            number: z.number(),
            title: z.string(),
            name: z.string(),
            kind: z.enum(["deadline", "scheduled", "published"]),
            at_time: z.string(),
          }),
        ),
        team: z.array(
          z.object({
            writer: uuid.nullable(),
            name: z.string(),
            published: z.number(),
            scheduled: z.number(),
            deadlines: z.number(),
            overdue: z.number(),
          }),
        ),
      })
      .parse(result.data);
  });
export const announce = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: uuid, body: z.string().trim().min(1).max(1000) }))
  .handler(async ({ context, data }) => {
    const role = await check(context);
    if (!hasRight(role, "manage_users")) throw new Error("Administrator required.");
    const result = await (
      await service()
    ).rpc(
      "hj_announce" as never,
      { _id: data.id, _actor: context.userId, _body: data.body } as never,
    );
    if (result.error) throw new Error("Announcement failed.");
    return z.number().parse(result.data);
  });

import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import { deskDb, service } from "./desk.server";
import { eligible, mailDb, mailReady, subscriptionsReady } from "./mail.server";
import { compose, email, campaignKinds, richMail, type Mail } from "./mail";
import type { NewsClient } from "./control.server";
import { publicRequestSlot } from "@/lib/public-submissions.server";
const uuid = z.string().uuid(),
  page = z.number().int().nonnegative().max(10000);
const registration = z.object({
  email,
  lang: z.enum(["hi", "en"]),
  categories: z.array(uuid).max(30),
});
async function authorized(c: { supabase: NewsClient; userId: string }) {
  setResponseHeader("Cache-Control", "private, no-store");
  await requireStaff(c.supabase, c.userId, true);
  return service();
}
export const register = createServerFn({ method: "POST" })
  .validator(registration)
  .handler(async ({ data }) => {
    if (!subscriptionsReady()) throw new Error("Newsletter is temporarily unavailable.");
    const slot = await publicRequestSlot();
    const { error } = await (
      await service()
    ).rpc(
      "hj_subscribe" as never,
      {
        _email: data.email,
        _lang: data.lang,
        _categories: data.categories,
        _slot: slot,
        _actor: null,
      } as never,
    );
    if (error) throw new Error("Try again later.");
    return true;
  });
export const subscriberList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      q: z.string().max(120),
      page,
      filter: z.enum(["all", "active", "pending", "suppressed", "unsubscribed"]),
      lang: z.enum(["all", "hi", "en"]).optional(),
      category: uuid.optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = mailDb(await authorized(context));
    let query = db
      .from("hj_subscribers")
      .select("id,email,lang,categories,status,created_at,updated_at", { count: "exact" });
    if (data.q) query = query.ilike("email", "%" + data.q.replace(/[_%]/g, "") + "%");
    if (data.filter !== "all") query = query.eq("status", data.filter);
    if (data.lang && data.lang !== "all") query = query.eq("lang", data.lang);
    if (data.category) query = query.contains("categories", [data.category]);
    const result = await query
      .order("created_at", { ascending: false })
      .order("id")
      .range(data.page * 50, data.page * 50 + 49);
    if (result.error) throw new Error("Unable to load subscribers.");
    return { rows: result.data, total: result.count ?? 0 };
  });
export const consentHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ subscriber: uuid, page }))
  .handler(async ({ context, data }) => {
    const db = mailDb(await authorized(context));
    const result = await db
      .from("hj_consent")
      .select("id,kind,source,created_at", { count: "exact" })
      .eq("subscriber", data.subscriber)
      .order("created_at", { ascending: false })
      .order("id")
      .range(data.page * 20, data.page * 20 + 19);
    if (result.error) throw new Error("Could not load consent history.");
    return {
      total: result.count ?? 0,
      rows: result.data.map((row) => ({
        ...row,
        source: ["reader", "provider"].includes(row.source) ? row.source : "staff import",
      })),
    };
  });
export const suppressedAddresses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ q: z.string().max(120), page }))
  .handler(async ({ context, data }) => {
    const db = mailDb(await authorized(context));
    let query = db.from("hj_suppression").select("email,reason,created_at", { count: "exact" });
    if (data.q) query = query.ilike("email", "%" + data.q.replace(/[_%]/g, "") + "%");
    const result = await query
      .order("created_at", { ascending: false })
      .order("email")
      .range(data.page * 50, data.page * 50 + 49);
    if (result.error) throw new Error("Could not load suppressed addresses.");
    return { total: result.count ?? 0, rows: result.data };
  });
export const importSubscribers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      emails: z.array(email).min(1).max(50),
      lang: z.enum(["hi", "en"]),
      consent: z.literal(true),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = await authorized(context);
    if (!subscriptionsReady()) throw new Error("Confirmations are disabled.");
    const items = [...new Set(data.emails)];
    let failures = 0;
    for (let i = 0; i < items.length; i += 5) {
      const results = await Promise.all(
        items.slice(i, i + 5).map((addr) =>
          db.rpc(
            "hj_subscribe" as never,
            {
              _email: addr,
              _lang: data.lang,
              _categories: [],
              _slot: 0,
              _actor: context.userId,
            } as never,
          ),
        ),
      );
      failures += results.filter((r) => r.error).length;
    }
    return { processed: items.length - failures, failures };
  });
export const mailbox = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      page,
      q: z.string().max(100),
      folder: z.enum([
        "all",
        "draft",
        "scheduled",
        "sent",
        "failed",
        "template",
        "archived",
        "campaigns",
      ]),
    }),
  )
  .handler(async ({ context, data }) => {
    const client = await authorized(context);
    const db = mailDb(client);
    const inner = ["failed", "sent"].includes(data.folder);
    const columns =
      "id,subject,kind,state,send_at,updated_at,lang" +
      (inner ? ",hj_deliveries!inner(status)" : "");
    let query = db.from("hj_mail").select(columns, { count: "exact" });
    if (inner)
      query = query.in(
        "hj_deliveries.status",
        data.folder === "sent" ? ["sent", "delivered"] : ["failed", "bounced", "complained"],
      );
    else if (data.folder === "campaigns") query = query.in("kind", campaignKinds);
    else if (data.folder === "scheduled")
      query = query.eq("state", "queued").gt("send_at", new Date().toISOString());
    else if (data.folder !== "all") query = query.eq("state", data.folder);
    if (data.q) query = query.ilike("subject", "%" + data.q.replace(/[%_]/g, "") + "%");
    const [messages, counts, categories] = await Promise.all([
      query
        .order("updated_at", { ascending: false })
        .order("id")
        .range(data.page * 20, data.page * 20 + 19)
        .returns<
          Pick<Mail, "id" | "kind" | "subject" | "state" | "lang" | "updated_at" | "send_at">[]
        >(),
      client.rpc("hj_mail_counts" as never, {} as never),
      client
        .from("categories")
        .select("id,name_hi,name_en")
        .eq("is_active", true)
        .order("display_order"),
    ]);
    if (messages.error || counts.error || categories.error)
      throw new Error("Mail records unavailable.");
    return {
      rows: messages.data,
      total: messages.count ?? 0,
      counts: z.record(z.string(), z.number()).parse(counts.data),
      categories: categories.data,
      ready: mailReady(),
      marketing: subscriptionsReady(),
    };
  });
export const readMail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: uuid, page }))
  .handler(async ({ context, data }) => {
    const client = await authorized(context);
    const db = mailDb(client);
    const [message, result, stats] = await Promise.all([
      db.from("hj_mail").select("*").eq("id", data.id).single(),
      db
        .from("hj_deliveries")
        .select("*", { count: "exact" })
        .eq("message_id", data.id)
        .order("updated_at", { ascending: false })
        .order("id")
        .range(25 * data.page, 25 * data.page + 24),
      client.rpc("hj_message_stats" as never, { _id: data.id } as never),
    ]);
    if (message.error || result.error || stats.error) throw new Error("Cannot load message.");
    const events = await db
      .from("hj_mail_events")
      .select("delivery,kind,created_at")
      .in(
        "delivery",
        result.data.map((d) => d.id),
      )
      .order("created_at", { ascending: false })
      .limit(500);
    if (events.error) throw new Error("Delivery history unavailable.");
    return {
      message: message.data,
      stats: z
        .object({
          delivered: z.number(),
          failed: z.number(),
          opens: z.number(),
          clicks: z.number(),
        })
        .parse(stats.data),
      rows: result.data,
      total: result.count ?? 0,
      events: events.data,
    };
  });
export const mailStories = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      lang: z.enum(["hi", "en"]),
      q: z.string().max(120),
      mode: z.enum(["daily", "weekly", "breaking"]).optional(),
      category: uuid.optional(),
      numbers: z.array(z.number().int().positive()).max(16).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = await authorized(context);
    if (data.numbers)
      return (await eligible(db, data.numbers, data.lang)).map(({ article_number, title }) => ({
        article_number,
        title,
      }));
    let query = db
      .from("articles")
      .select(
        data.category
          ? "article_number,title,article_categories!inner(category_id)"
          : "article_number,title",
      )
      .eq("status", "published")
      .is("trashed_at", null)
      .eq("language", data.lang)
      .or("scheduled_at.is.null,scheduled_at.lte." + new Date().toISOString())
      .lte("published_at", new Date().toISOString());
    if (data.lang === "en") query = query.eq("edition_ready" as never, true);
    if (data.category) query = query.eq("article_categories.category_id", data.category);
    if (data.mode === "breaking") query = query.eq("is_breaking", true);
    if (data.mode === "daily" || data.mode === "weekly")
      query = query.gte(
        "published_at",
        new Date(Date.now() - (data.mode === "weekly" ? 7 : 1) * 86400000).toISOString(),
      );
    if (data.q)
      query = /^\d+$/.test(data.q)
        ? query.eq("article_number", Number(data.q))
        : query.ilike("title", "%" + data.q.replace(/[%_]/g, "") + "%");
    const { data: rows, error } = await query
      .order("published_at", { ascending: false })
      .order("article_number", { ascending: false })
      .limit(data.mode ? 16 : 40)
      .returns<{ article_number: number; title: string }[]>();
    if (error) throw new Error("Published stories unavailable.");
    return rows;
  });
export const writeMail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(compose)
  .handler(async ({ context, data }) => {
    const client = await authorized(context);
    const db = mailDb(client);
    const test = data.operation === "test",
      template = data.operation === "template",
      send = test || data.operation === "send";
    const marketing = campaignKinds.includes(data.kind);
    if (send && (!mailReady() || (!test && marketing && !subscriptionsReady())))
      throw new Error("Delivery is not configured.");
    const content = { ...data.content, layout: data.kind };
    if (content.template) {
      const parent = await db
        .from("hj_mail")
        .select("id")
        .eq("id", content.template)
        .eq("kind", "template")
        .maybeSingle();
      if (parent.error || !parent.data)
        throw new Error("The selected template version is unavailable.");
    }
    if (
      !richMail(content.body, "reader")
        .replace(/<[^>]*>/g, "")
        .trim() &&
      !content.articles.length
    )
      throw new Error("Write a message first.");
    if (marketing || template) {
      content.to = [];
      content.cc = [];
      content.bcc = [];
    }
    if (test) {
      const { data: me } = await context.supabase
        .from("profiles")
        .select("email")
        .eq("id", context.userId)
        .single();
      content.to = [email.parse(me?.email)];
      content.cc = [];
      content.bcc = [];
    }
    const recipients = [...content.to, ...content.cc, ...content.bcc];
    if (
      send &&
      (!marketing || test) &&
      (!content.to.length || new Set(recipients).size !== recipients.length)
    )
      throw new Error("Choose unique recipients.");
    if (data.at && !test && send && Date.parse(data.at) <= Date.now())
      throw new Error("Schedule a future time.");
    if (data.attachment) {
      const asset = await client
        .from("media_assets")
        .select("id")
        .eq("id", data.attachment)
        .eq("status", "ready")
        .eq("resource_type", "image")
        .single();
      if (asset.error) throw new Error("Select a ready image.");
    }
    await eligible(client, content.articles, data.lang);
    const id = test || template ? crypto.randomUUID() : data.id;
    const now = new Date().toISOString();
    const row = {
      kind: template ? "template" : test ? "test" : data.kind,
      lang: data.lang,
      actor: context.userId,
      subject: (test ? "[Test] " : "") + data.subject,
      content,
      state: template ? "template" : "draft",
      updated_at: now,
      attachment: data.attachment,
    };
    const saved = await (
      data.version && !test && !template
        ? db
            .from("hj_mail")
            .update(row)
            .eq("id", id)
            .eq("updated_at", data.version)
            .eq("state", "draft")
        : db.from("hj_mail").insert({ ...row, id })
    )
      .select("id,updated_at")
      .single();
    if (saved.error)
      throw new Error(
        "Draft changed elsewhere or already queued. Refresh the folder before retrying.",
      );
    const audit = await deskDb(client)
      .from("hj_events")
      .insert({
        actor: context.userId,
        kind: template ? "mail_template" : "mail_draft",
        details: { id },
      });
    if (audit.error) throw new Error("Message saved but audit unavailable. Reload the draft.");
    let count = 0;
    if (send) {
      const result = await client.rpc(
        "hj_send" as never,
        {
          _actor: context.userId,
          _id: id,
          _version: saved.data.updated_at,
          _at: test ? now : (data.at ?? now),
        } as never,
      );
      if (result.error)
        throw new Error("Not queued. Open Drafts and check recipients, segment and schedule.");
      count = Number(result.data);
    }
    return { id, version: saved.data.updated_at, count };
  });
export const mailOperation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: uuid, action: z.enum(["retry", "archive"]) }))
  .handler(async ({ context, data }) => {
    const client = await authorized(context);
    const db = mailDb(client);
    const now = new Date().toISOString();
    if (data.action === "retry" && !mailReady()) throw new Error("Delivery is disabled.");
    const result =
      data.action === "archive"
        ? await db
            .from("hj_mail")
            .update({ state: "archived", updated_at: now })
            .eq("id", data.id)
            .neq("state", "archived")
            .select("id")
            .single()
        : await db
            .from("hj_deliveries")
            .update({ status: "pending", attempts: 0, available_at: now, updated_at: now })
            .eq("id", data.id)
            .eq("status", "failed")
            .is("provider_id", null)
            .gt("started_at", new Date(Date.now() - 22 * 3600000).toISOString())
            .select("id")
            .single();
    if (result.error)
      throw new Error("Cannot update this item. Check retry window and delivery state.");
    const audit = await deskDb(client)
      .from("hj_events")
      .insert({ actor: context.userId, kind: "mail_" + data.action, details: { id: data.id } });
    if (audit.error)
      throw new Error("Message updated. Activity receipt unavailable. Refresh before retrying.");
    return true;
  });

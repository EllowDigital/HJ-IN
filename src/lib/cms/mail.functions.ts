import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import { deskDb, service } from "./desk.server";
import {
  eligible,
  mailDb,
  mailReady,
  subscriptionsReady,
  validAttachment,
  syncDelivery,
  syncRecent,
} from "./mail.server";
import {
  sdkInstalled,
  domain,
  senders,
  domainStatus,
  providerMetrics,
  providerShare,
  providerAttachments,
  providerSchedule,
  futureDate,
} from "./resend.server";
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
const subscriberFilters = z.object({
  q: z.string().max(120),
  filter: z.enum(["all", "active", "pending", "suppressed", "unsubscribed"]),
  lang: z.enum(["all", "hi", "en"]).optional(),
  category: uuid.optional(),
});
function matchingSubscribers(client: NewsClient, data: z.infer<typeof subscriberFilters>) {
  let query = mailDb(client)
    .from("hj_subscribers")
    .select("id,email,lang,categories,status,created_at,updated_at", { count: "exact" });
  if (data.q) query = query.ilike("email", "%" + data.q.replace(/[_%]/g, "") + "%");
  if (data.filter !== "all") query = query.eq("status", data.filter);
  if (data.lang && data.lang !== "all") query = query.eq("lang", data.lang);
  if (data.category) query = query.contains("categories", [data.category]);
  return query;
}
export const subscriberList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(subscriberFilters.extend({ page }))
  .handler(async ({ context, data }) => {
    const result = await matchingSubscribers(await authorized(context), data)
      .order("created_at", { ascending: false })
      .order("id")
      .range(data.page * 50, data.page * 50 + 49);
    if (result.error) throw new Error("Unable to load subscribers.");
    return { rows: result.data, total: result.count ?? 0 };
  });
// Read bounded batches in primary key order. Recheck staff access on every
// request and keep email addresses and search text out of the audit record.
export const exportSubscriberBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(subscriberFilters.extend({ after: uuid.optional() }))
  .handler(async ({ context, data }) => {
    const client = await authorized(context);
    let query = matchingSubscribers(client, data);
    if (data.after) query = query.gt("id", data.after);
    const result = await query.order("id").limit(500);
    if (result.error || result.count == null) throw new Error("Unable to export subscribers.");
    const rows = result.data.map(({ id, email, lang, status, categories }) => ({
      id,
      email,
      lang,
      status,
      categories,
    }));
    const audit = await deskDb(client)
      .from("hj_events")
      .insert({
        actor: context.userId,
        kind: "subscriber_export_batch",
        details: { rows: String(rows.length), continuation: !!data.after },
      });
    if (audit.error) throw new Error("Could not record subscriber export.");
    return { rows, remaining: result.count };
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
      filters: z
        .object({
          recipient: z.string().max(254),
          kind: z.enum([
            "",
            "direct",
            "daily",
            "weekly",
            "breaking",
            "custom",
            "notification",
            "test",
            "confirmation",
            "template",
          ]),
          status: z.enum([
            "",
            "pending",
            "sending",
            "sent",
            "delivered",
            "failed",
            "bounced",
            "complained",
            "skipped",
          ]),
          from: z.union([z.string().date(), z.literal("")]),
          until: z.union([z.string().date(), z.literal("")]),
          template: z.union([uuid, z.literal("")]),
        })
        .optional(),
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
    const filters = data.filters;
    const inner =
      ["failed", "sent"].includes(data.folder) || !!(filters?.recipient || filters?.status);
    const columns =
      "id,subject,kind,state,send_at,updated_at,lang" +
      (inner ? ",hj_deliveries!inner(status)" : "");
    let query = db.from("hj_mail").select(columns, { count: "exact" });
    if (filters?.kind) query = query.eq("kind", filters.kind);
    if (filters?.recipient)
      query = query.ilike(
        "hj_deliveries.recipient",
        "%" + filters.recipient.replace(/[%_]/g, "") + "%",
      );
    if (filters?.status) query = query.eq("hj_deliveries.status", filters.status);
    if (filters?.from) query = query.gte("created_at", filters.from + "T00:00:00+05:30");
    if (filters?.until) query = query.lte("created_at", filters.until + "T23:59:59.999999+05:30");
    if (filters?.template) query = query.eq("content->>template", filters.template);
    if (["failed", "sent"].includes(data.folder))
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
      provider: {
        key: !!process.env["RESEND_API_KEY"]?.trim(),
        sdk: sdkInstalled,
        domain,
        senders: Object.values(senders),
        webhook: !!process.env["RESEND_WEBHOOK_SECRET"],
      },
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
        .select("id,bytes,format")
        .eq("id", data.attachment)
        .eq("status", "ready")
        .eq("resource_type", "image")
        .single();
      if (asset.error || !validAttachment(asset.data))
        throw new Error("Select a ready JPG, PNG, WebP or AVIF image up to 5 MB.");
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
      provider_schedule: !!(
        sdkInstalled &&
        data.operation === "send" &&
        data.kind === "direct" &&
        data.at &&
        Date.parse(data.at) > Date.now() + 120000 &&
        Date.parse(data.at) < Date.now() + 29 * 86400000 &&
        !data.attachment &&
        !content.articles.length
      ),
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
    if (data.action === "retry") {
      const job = await db.from("hj_deliveries").select("message_id").eq("id", data.id).single();
      if (job.error) throw new Error("Delivery unavailable.");
      const message = await db
        .from("hj_mail")
        .select("state,provider_schedule")
        .eq("id", job.data.message_id)
        .single();
      if (message.error || message.data.state !== "queued" || message.data.provider_schedule)
        throw new Error("This delivery cannot be retried.");
    }
    const result =
      data.action === "archive"
        ? await db
            .from("hj_mail")
            .update({ state: "archived", updated_at: now })
            .eq("id", data.id)
            .or("provider_schedule.eq.false,send_at.lte." + now)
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

export const mailHealth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = mailDb(await authorized(context));
    const success = await db
      .from("hj_deliveries")
      .select("updated_at")
      .in("status", ["sent", "delivered"])
      .order("updated_at", { ascending: false })
      .limit(1);
    const failed = await db
      .from("hj_deliveries")
      .select("error,updated_at")
      .eq("status", "failed")
      .order("updated_at", { ascending: false })
      .limit(3);
    if (success.error || failed.error) throw new Error("Mail history unavailable.");
    const status =
      mailReady() && sdkInstalled
        ? await domainStatus().catch(() => "Access unavailable")
        : "Unchecked";
    const metrics = mailReady() && sdkInstalled ? await providerMetrics().catch(() => null) : null;
    return { status, metrics, last: success.data[0]?.updated_at ?? null, errors: failed.data };
  });

export const deliveryAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("sync") }),
      z.object({ action: z.literal("refresh"), delivery: uuid }),
      z.object({ action: z.literal("attachment"), delivery: uuid }),
      z.object({ action: z.literal("share"), delivery: uuid, confirmed: z.literal(true) }),
    ]),
  )
  .handler(async ({ context, data }) => {
    const client = await authorized(context);
    const db = mailDb(client);
    if (!mailReady() || !sdkInstalled) throw new Error("Provider tools unavailable.");
    if (data.action === "sync") return { count: await syncRecent(client) };
    const result = await db.from("hj_deliveries").select("*").eq("id", data.delivery).single();
    const job = result.data;
    if (!job?.provider_id) throw new Error("This message has no provider receipt.");
    if (data.action === "refresh") {
      await syncDelivery(client, job);
      return { count: 1 };
    }
    const row = await db.from("hj_mail").select("*").eq("id", job.message_id).single();
    const message = row.data;
    if (!message || !["sent", "delivered"].includes(job.status) || !message.content.body)
      throw new Error("Message unavailable.");
    if (data.action === "attachment") {
      if (!message.attachment) throw new Error("No attachment.");
      return { attachment: await providerAttachments(job.provider_id) };
    }
    // Only a self-addressed, attachment-free test of a newsletter can be shared.
    // Never share an actual subscription URL, direct, account or editorial mail.
    if (
      message.actor !== context.userId ||
      message.kind !== "test" ||
      message.attachment ||
      !campaignKinds.includes(message.content.layout ?? "") ||
      message.content.to?.length !== 1 ||
      message.content.cc.length ||
      message.content.bcc.length ||
      message.content.to[0] !== job.recipient
    )
      throw new Error("Only your own newsletter test can be shared.");
    const audit = await deskDb(client)
      .from("hj_events")
      .insert({ actor: context.userId, kind: "mail_share_requested", details: { id: message.id } });
    if (audit.error) throw new Error("Sharing unavailable.");
    return { url: await providerShare(job.provider_id) };
  });

export const scheduleMail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: uuid,
      version: z.string().datetime({ offset: true }),
      at: z.string().datetime().nullable(),
    }),
  )
  .handler(async ({ context, data }) => {
    const client = await authorized(context);
    const db = mailDb(client);
    const row = await db
      .from("hj_mail")
      .select("provider_schedule,state,send_at,updated_at")
      .eq("id", data.id)
      .eq("updated_at", data.version)
      .eq("state", "queued")
      .gt("send_at", new Date().toISOString())
      .single();
    if (row.error) throw new Error("Schedule changed or processing has begun.");
    if (data.at && Date.parse(data.at) <= Date.now()) throw new Error("Choose a future time.");
    let provider: string | null = null;
    if (row.data.provider_schedule) {
      const task = await db
        .from("hj_deliveries")
        .select("provider_id,provider_state,status")
        .eq("message_id", data.id)
        .single();
      if (
        !task.data?.provider_id ||
        task.data.provider_state !== "scheduled" ||
        task.data.status !== "pending"
      )
        throw new Error("Wait for provider confirmation, then refresh.");
      provider = task.data.provider_id;
      if (data.at) futureDate(data.at);
      const audit = await deskDb(client)
        .from("hj_events")
        .insert({
          actor: context.userId,
          kind: "mail_schedule_requested",
          details: { id: data.id, at: data.at },
        });
      if (audit.error) throw new Error("Could not record schedule change.");
      await providerSchedule(provider, data.at);
    }
    const saved = await client.rpc(
      "hj_change_schedule" as never,
      {
        _actor: context.userId,
        _id: data.id,
        _version: data.version,
        _at: data.at,
        _provider: provider,
      } as never,
    );
    if (saved.error)
      throw new Error(
        provider
          ? "Provider updated. Reconcile this schedule before retrying."
          : "Refresh the schedule. Processing may have started.",
      );
    return true;
  });

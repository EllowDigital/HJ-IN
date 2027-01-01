import { limitedBody } from "../../../supabase/functions/_shared/limited-body";
import { createHmac } from "node:crypto";
import { sender } from "../../../supabase/functions/_shared/senders";
import { authorizedWorker, equal, linkSecret } from "./mail-auth.server";
import {
  sendEmail,
  ProviderError,
  sdkInstalled,
  providerDelivery,
  providerList,
} from "./resend.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { absoluteSiteUrl } from "@/lib/site-url";
import { deskDb, newsroomEnabled, service } from "./desk.server";
import { mediaDeliveryUrl } from "./cloudinary.server";
import {
  localizedNotice,
  confirmationText,
  campaignKinds,
  mailContent,
  renderMessage,
  receiptCopy,
  receiptTypes,
  storyDetails,
  variable,
  type Delivery,
  type Mail,
  type Subscriber,
} from "./mail";
import type { NewsClient } from "./control.server";
type Table<T> = { Row: T; Insert: Partial<T>; Update: Partial<T>; Relationships: [] };
type Tables = {
  hj_mail: Table<Mail>;
  hj_deliveries: Table<Delivery>;
  hj_mail_events: Table<{ delivery: string; kind: string; created_at: string }>;
  hj_subscribers: Table<Subscriber>;
  hj_consent: Table<{
    id: string;
    source: string;
    subscriber: string;
    kind: string;
    created_at: string;
  }>;
  hj_suppression: Table<{ created_at: string; email: string; reason: string }>;
};
export function mailDb(db: NewsClient) {
  return db as unknown as SupabaseClient<{
    public: { Tables: Tables; Views: Record<never, never>; Functions: Record<never, never> };
  }>;
}
export function mailReady() {
  const env = process.env;
  // Respect an explicit pause on installations that already configured it.
  return newsroomEnabled() && env["MAIL_ENABLED"] !== "false" && !!env["RESEND_API_KEY"]?.trim();
}
export function subscriptionsReady() {
  return (
    mailReady() &&
    process.env["NEWSLETTERS_ENABLED"] !== "false" &&
    !!linkSecret() &&
    linkSecret() !== process.env["MAIL_JOB_TOKEN"]
  );
}
export function verifyWebhook(headers: Headers, body: string, secret: string, now = Date.now()) {
  const id = headers.get("svix-id"),
    stamp = headers.get("svix-timestamp"),
    signatures = headers.get("svix-signature");
  if (
    !id ||
    id.length > 200 ||
    !stamp ||
    !/^\d{10}$/.test(stamp) ||
    !signatures ||
    Math.abs(now / 1000 - Number(stamp)) > 300 ||
    !/^whsec_[a-zA-Z0-9+/]{22,}={0,2}$/.test(secret)
  )
    return false;
  const signature = createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
    .update(id + "." + stamp + "." + body)
    .digest("base64");
  return signatures.split(" ").some((s) => equal(s, "v1," + signature));
}
export async function webhook(request: Request) {
  const secret = process.env["RESEND_WEBHOOK_SECRET"];
  if (!newsroomEnabled() || !secret) return new Response(null, { status: 503 });
  const body = await limitedBody(request, 250000);
  if (body === null) return new Response(null, { status: 413 });
  if (!verifyWebhook(request.headers, body, secret)) return new Response(null, { status: 401 });
  const event = z
    .object({
      type: z.string().max(80),
      data: z.object({
        email_id: z.string().max(100),
        to: z.array(z.string().trim().toLowerCase().max(320)).max(50).optional(),
      }),
    })
    .safeParse(
      await Promise.resolve()
        .then(() => JSON.parse(body))
        .catch(() => null),
    );
  if (!event.success) return new Response(null, { status: 400 });
  const { data, error } = await (
    await service()
  ).rpc(
    "hj_provider_event" as never,
    {
      _id: request.headers.get("svix-id"),
      _provider: event.data.data.email_id,
      _event: event.data.type,
      _to: event.data.data.to ?? [],
    } as never,
  );
  return new Response(null, { status: error || !data ? 503 : 204 });
}
function sign(value: string) {
  const secret = linkSecret();
  if (!secret || secret.length < 32) throw new Error("Subscription links unavailable.");
  return createHmac("sha256", secret).update(value).digest("base64url");
}
export function subscriptionLink(action: string, id: string, cycle: string) {
  const text = [action, id, cycle].join(".");
  return absoluteSiteUrl("/api/subscription?token=" + text + "." + sign(text));
}
export async function consentRequest(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const [action, id, cycle, mac, extra] = token.split(".");
  if (
    !newsroomEnabled() ||
    !linkSecret() ||
    !id ||
    !cycle ||
    !mac ||
    extra !== undefined ||
    !action ||
    !["confirm", "unsubscribe"].includes(action) ||
    !z.string().uuid().safeParse(id).success ||
    !z.string().uuid().safeParse(cycle).success ||
    !equal(sign([action, id, cycle].join(".")), mac)
  )
    return new Response("Invalid link", { status: 400 });
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex",
    "Content-Security-Policy":
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  };
  let message = "";
  if (request.method === "POST") {
    const { data, error } = await (
      await service()
    ).rpc("hj_consent_action" as never, { _id: id, _cycle: cycle, _action: action } as never);
    if (error) return new Response("Temporarily unavailable", { status: 503 });
    message = data
      ? action === "confirm"
        ? "Preferences confirmed · सदस्यता की पुष्टि हो गई"
        : "Unsubscribed · सदस्यता समाप्त हो गई"
      : "Link expired or already used · लिंक अमान्य है";
  }
  return new Response(
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hindustan Janmat</title><main style="max-width:30rem;margin:12vh auto;font:18px/1.6 sans-serif;padding:20px"><h1 style="color:#b8172a">हिन्दुस्तान जनमत</h1>' +
      (message ||
        '<form method="post"><button style="padding:12px 18px;font:inherit">' +
          (action === "confirm"
            ? "Confirm subscription · पुष्टि करें"
            : "Unsubscribe · सदस्यता समाप्त करें") +
          "</button></form>") +
      "</main>",
    { headers },
  );
}
export async function eligible(db: NewsClient, numbers: number[], lang: string) {
  if (!numbers.length) return [];
  const { data, error } = await db
    .from("articles")
    .select("title,article_number,language,edition_ready")
    .eq("status", "published")
    .is("trashed_at", null)
    .eq("language", lang as "hi" | "en")
    .or("scheduled_at.is.null,scheduled_at.lte." + new Date().toISOString())
    .lte("published_at", new Date().toISOString())
    .in("article_number", numbers)
    .returns<
      { title: string; article_number: number; language: string; edition_ready: boolean }[]
    >();
  if (
    error ||
    data.length !== numbers.length ||
    data.some((a) => a.language === "en" && !a.edition_ready)
  )
    throw new Error("Select published articles in the same edition.");
  return numbers.map((n) => data.find((a) => a.article_number === n)!);
}
async function sendOne(db: NewsClient, job: Delivery, message: Mail) {
  if (message.provider_schedule && (!message.send_at || Date.parse(message.send_at) <= Date.now()))
    return {
      ok: false as const,
      retry: false,
      reason: "Schedule elapsed. Check provider history.",
    };
  const system = z.object({ system: z.enum(receiptTypes) }).safeParse(message.content);
  const special = system.success || ["confirmation", "notification"].includes(message.kind);
  const m = special ? null : mailContent.parse(message.content);
  const alert = message.kind === "notification",
    confirm = message.kind === "confirmation",
    marketing = campaignKinds.includes(message.kind);
  if ((marketing || confirm) && !subscriptionsReady()) throw new Error("Newsletters paused");
  const stories = await eligible(db, m?.articles ?? [], message.lang);
  const notice = z
    .object({
      text: z.string(),
      story: z.string().uuid().nullable(),
      event: z.string().uuid().optional(),
      kind: z.string().max(60).optional(),
    })
    .nullable()
    .parse(alert ? message.content : null);
  let { lang, subject } = message;
  let text = notice?.text ?? "";
  let name: string | undefined;
  let event = notice?.kind ?? subject.replace(/^Hindustan Janmat · /, "").replaceAll(" ", "_");
  if (system.success) {
    event = system.data.system;
    if (["suspension", "removal", "welcome", "invitation_reminder"].includes(event)) {
      if (!message.actor) throw new Error("Missing staff member.");
      const profile = await db
        .from("profiles")
        .select("email,is_active")
        .eq("id", message.actor)
        .maybeSingle();
      if (profile.error) throw new Error("Access check unavailable.");
      const shouldBeActive = event === "welcome" || event === "invitation_reminder";
      if (
        !profile.data ||
        profile.data.is_active !== shouldBeActive ||
        profile.data.email?.toLowerCase() !== job.recipient
      )
        return { ok: false as const, retry: false, reason: "Staff status changed" };
    }
    if (event === "invitation_reminder") {
      const pending = await db.rpc(
        "hj_invitation_pending" as never,
        { _uid: message.actor } as never,
      );
      if (pending.error) throw new Error("Invitation status unavailable.");
      if (!pending.data)
        return { ok: false as const, retry: false, reason: "Invitation no longer pending" };
    }
    ({ subject, text } = receiptCopy(system.data.system, lang));
  }
  if (notice && !message.actor) throw new Error("Missing staff member.");
  if (notice && message.actor) {
    const [preference, person] = await Promise.all([
      deskDb(db)
        .from("hj_preferences")
        .select("value")
        .eq("user_id", message.actor)
        .eq("page", "/admin/profile")
        .eq("choice", "language")
        .maybeSingle(),
      db
        .from("profiles")
        .select("email,full_name")
        .eq("id", message.actor)
        .eq("is_active", true)
        .maybeSingle(),
    ]);
    if (preference.error || person.error) throw new Error("Cannot verify staff preferences.");
    if (person.data?.email?.toLowerCase() !== job.recipient)
      return { ok: false as const, retry: false, reason: "Staff recipient changed" };
    lang = preference.data?.value === "hi" ? "hi" : "en";
    name = person.data?.full_name || undefined;
    ({ subject, text } = localizedNotice(event, text, lang));
    if (notice.story && notice.event) {
      const details = (await db.rpc(
        "hj_mail_story" as never,
        { _message: message.id } as never,
      )) as unknown as { data: unknown; error: unknown };
      if (details.error) throw new Error("Newsroom details unavailable.");
      if (!details.data)
        return { ok: false as const, retry: false, reason: "Story access changed" };
      const story = z
        .object({
          number: z.number().positive(),
          headline: z.string(),
          category: z.string().nullable(),
          author: z.string().nullable(),
          editor: z.string().nullable(),
          feedback: z.string().nullable(),
          at: z.string(),
          deadline: z.string().nullable(),
          release: z.string().nullable(),
          published: z.string().nullable(),
        })
        .parse(details.data);
      subject += " · #" + story.number;
      text = storyDetails(story, lang);
    }
  }
  const unsubscribe = marketing ? subscriptionLink("unsubscribe", job.subscriber!, job.cycle!) : "";
  const action = confirm
    ? subscriptionLink("confirm", job.subscriber!, job.cycle!)
    : system.success && event === "welcome"
      ? absoluteSiteUrl("/admin/profile")
      : alert
        ? absoluteSiteUrl(
            notice?.story
              ? "/admin/desk?story=" + notice.story
              : event === "contact"
                ? "/admin/contacts"
                : "/admin",
          )
        : "";
  const rendered = renderMessage({
    name,
    lang,
    recipient: job.recipient,
    subject,
    body: m?.body ?? "",
    signature: m?.signature ?? "",
    stories,
    action,
    confirm,
    unsubscribe,
    text: confirm ? confirmationText(lang) : text,
  });
  const attachments: { path: string; filename: string }[] = [];
  if (message.attachment) {
    const asset = await db
      .from("media_assets")
      .select("secure_url,resource_type,bytes,format")
      .eq("id", message.attachment)
      .eq("status", "ready")
      .eq("resource_type", "image")
      .single();
    if (asset.error || !validAttachment(asset.data))
      return { ok: false as const, retry: false, reason: "Attachment unavailable or too large" };
    const path = await mediaDeliveryUrl(asset.data, 1280);
    attachments.push({
      path,
      filename:
        "hindustan-janmat-image." +
        path
          .split(".")
          .pop()
          ?.replace(/[^a-z0-9]/gi, "")
          .slice(0, 6),
    });
  }
  const payload = {
    from: sender(
      system.success ? "receipt" : message.kind,
      special ? event : "",
      Boolean(notice?.story),
    ),
    to: marketing || !m ? [job.recipient] : m.to,
    subject: variable(subject, job.recipient),
    ...rendered,
    ...(message.provider_schedule && message.send_at ? { scheduledAt: message.send_at } : {}),
    ...(m && !marketing && m.cc.length ? { cc: m.cc } : {}),
    ...(m && !marketing && m.bcc.length ? { bcc: m.bcc } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(unsubscribe
      ? {
          headers: {
            "List-Unsubscribe": "<" + unsubscribe + ">",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        }
      : {}),
  };
  try {
    return { ok: true as const, id: await sendEmail(payload, job.id) };
  } catch (e) {
    if (e instanceof ProviderError)
      return { ok: false as const, reason: "Provider HTTP " + e.status, retry: e.retry };
    if (e instanceof z.ZodError)
      return { ok: false as const, reason: "Invalid message or receipt", retry: false };
    throw e;
  }
}
export function validAttachment(asset: { bytes: number | null; format: string | null }) {
  return (
    !!asset.bytes &&
    asset.bytes <= 5 * 1024 * 1024 &&
    /^(jpe?g|png|webp|avif)$/i.test(asset.format ?? "")
  );
}
export async function mailWorker(request: Request) {
  if (!mailReady() || !authorizedWorker(request)) return new Response(null, { status: 401 });
  const db = await service();
  const started = Date.now();
  if (request.headers.get("authorization")?.startsWith("HJ "))
    await db.rpc("hj_mail_reminders" as never, {} as never);
  let accepted = 0,
    attempted = 0;
  while (Date.now() - started < 6500 && attempted < 8) {
    const { data, error } = await db.rpc("hj_claim_delivery" as never, {} as never);
    if (error) return new Response(null, { status: 503 });
    if (!data) break;
    const { message, job } = data as { message: Mail; job: Delivery };
    attempted++;
    // A paused campaign must not exhaust attempts while transactional mail still runs.
    if (
      !subscriptionsReady() &&
      (message.kind === "confirmation" || campaignKinds.includes(message.kind))
    ) {
      const now = Date.now();
      const deferred = await mailDb(db)
        .from("hj_deliveries")
        .update({
          status: "pending",
          attempts: job.attempts - 1,
          started_at: job.attempts === 1 ? null : job.started_at,
          updated_at: new Date(now).toISOString(),
          available_at: new Date(now + 15 * 60000).toISOString(),
          error: "Newsletter delivery paused",
        })
        .eq("id", job.id)
        .eq("status", "sending")
        .eq("attempts", job.attempts)
        .select("id")
        .single();
      if (deferred.error) return new Response(null, { status: 503 });
      await new Promise((resolve) => setTimeout(resolve, 650));
      continue;
    }
    const result = await sendOne(db, job, message).catch(() => ({
      ok: false as const,
      reason: "Check connection, edition, consent settings and attachment",
      retry: true,
    }));
    const now = new Date().toISOString();
    const patch: Partial<Delivery> = result.ok
      ? {
          provider_id: result.id,
          status: message.provider_schedule ? "pending" : "sent",
          error: null,
          ...(message.provider_schedule
            ? { provider_state: "scheduled", available_at: "infinity" }
            : {}),
        }
      : {
          status: result.retry && job.attempts < 5 ? "pending" : "failed",
          error: result.reason,
          available_at: new Date(Date.now() + 60000 * 2 ** job.attempts).toISOString(),
        };
    const saved = await mailDb(db)
      .from("hj_deliveries")
      .update({ ...patch, updated_at: now })
      .eq("id", job.id)
      .eq("status", "sending")
      .eq("attempts", job.attempts)
      .select("id")
      .single();
    if (saved.error) return new Response(null, { status: 503 });
    if (result.ok) accepted++;
    await new Promise((resolve) => setTimeout(resolve, 650));
  }
  if (sdkInstalled && Date.now() - started < 8000) await pollDeliveries(db).catch(() => undefined);
  return Response.json({ attempted, accepted }, { headers: { "Cache-Control": "no-store" } });
}

const eventNames = new Set([
  "scheduled",
  "sent",
  "delivered",
  "delivery_delayed",
  "failed",
  "bounced",
  "complained",
  "opened",
  "clicked",
  "canceled",
  "cancelled",
  "suppressed",
]);
type Status = Awaited<ReturnType<typeof providerDelivery>>;
export async function syncDelivery(
  db: NewsClient,
  job: Pick<Delivery, "id" | "provider_id" | "message_id">,
  info?: Status,
) {
  if (!job.provider_id) throw new Error("No provider receipt.");
  const recent = info ?? (await providerDelivery(job.provider_id));
  if (recent.id !== job.provider_id || !recent.last_event || !eventNames.has(recent.last_event))
    throw new Error("Delivery event unavailable.");
  // A last-event snapshot has no per-recipient bounce information. The SQL function
  // can identify a single recipient, but must never guess for a To/CC/BCC group.
  const sync = await db.rpc(
    "hj_provider_event" as never,
    {
      _id: "poll/" + recent.id + "/" + recent.last_event,
      _provider: recent.id,
      _event: "email." + recent.last_event,
      _to: [],
    } as never,
  );
  if (sync.error || !sync.data) throw new Error("Could not update delivery.");
}
export async function pollDeliveries(db: NewsClient) {
  const table = mailDb(db).from("hj_deliveries");
  const jobs = await table
    .select("id,provider_id,message_id")
    .in("status", ["pending", "sent", "delivered"])
    .not("provider_id", "is", null)
    .gte("updated_at", new Date(Date.now() - 7 * 86400000).toISOString())
    .order("last_checked_at", { nullsFirst: true })
    .limit(1);
  const job = jobs.data?.[0];
  if (job)
    try {
      await syncDelivery(db, job);
    } catch {
      // A stale or inaccessible provider ID must not starve the rest of the queue.
      await mailDb(db)
        .from("hj_deliveries")
        .update({ last_checked_at: new Date().toISOString() })
        .eq("id", job.id);
    }
}
export async function syncRecent(db: NewsClient) {
  let after: string | undefined;
  let total = 0;
  for (let page = 0; page < 3; page++) {
    const list = await providerList(after);
    if (!list.data.length) break;
    const jobs = await mailDb(db)
      .from("hj_deliveries")
      .select("id,provider_id,message_id")
      .in(
        "provider_id",
        list.data.map((item) => item.id),
      );
    if (jobs.error) throw new Error("Delivery receipts unavailable.");
    for (const job of jobs.data) {
      const item = list.data.find((item) => item.id === job.provider_id);
      if (item?.last_event && eventNames.has(item.last_event)) {
        await syncDelivery(db, job, item);
        total++;
      }
    }
    if (!list.has_more) break;
    after = list.data.at(-1)?.id;
    await new Promise((resolve) => setTimeout(resolve, 650));
  }
  return total;
}

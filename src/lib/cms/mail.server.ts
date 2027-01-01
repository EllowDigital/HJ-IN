import { createHmac, timingSafeEqual } from "node:crypto";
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
  renderMail,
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
  return (
    newsroomEnabled() &&
    env["MAIL_ENABLED"] === "true" &&
    !!env["RESEND_API_KEY"] &&
    !!env["MAIL_FROM"] &&
    !!env["RESEND_WEBHOOK_SECRET"] &&
    (env["MAIL_JOB_TOKEN"]?.length ?? 0) >= 32 &&
    (env["MAIL_LINK_SECRET"]?.length ?? 0) >= 32 &&
    env["MAIL_JOB_TOKEN"] !== env["MAIL_LINK_SECRET"]
  );
}
export function subscriptionsReady() {
  return mailReady() && process.env["NEWSLETTERS_ENABLED"] === "true";
}
function equal(a: string, b: string) {
  const one = Buffer.from(a),
    two = Buffer.from(b);
  return one.length === two.length && timingSafeEqual(one, two);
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
    !secret.startsWith("whsec_")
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
  if (Number(request.headers.get("content-length")) > 250000)
    return new Response(null, { status: 413 });
  const body = await request.text();
  if (body.length > 250000 || !verifyWebhook(request.headers, body, secret))
    return new Response(null, { status: 401 });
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
    "hj_delivery_event" as never,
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
  const secret = process.env["MAIL_LINK_SECRET"];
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
    (process.env["MAIL_LINK_SECRET"]?.length ?? 0) < 32 ||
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
  const special = ["confirmation", "notification"].includes(message.kind);
  const m = special ? null : mailContent.parse(message.content);
  const alert = message.kind === "notification",
    confirm = message.kind === "confirmation",
    marketing = campaignKinds.includes(message.kind);
  if ((marketing || confirm) && !subscriptionsReady()) throw new Error("Newsletters paused");
  const stories = await eligible(db, m?.articles ?? [], message.lang);
  const notice = z
    .object({ text: z.string(), story: z.string().uuid().nullable() })
    .nullable()
    .parse(alert ? message.content : null);
  let { lang, subject } = message;
  let text = notice?.text ?? "";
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
        .select("email")
        .eq("id", message.actor)
        .eq("is_active", true)
        .maybeSingle(),
    ]);
    if (preference.error || person.error) throw new Error("Cannot verify staff preferences.");
    if (person.data?.email?.toLowerCase() !== job.recipient)
      return { ok: false as const, retry: false, reason: "Staff recipient changed" };
    lang = preference.data?.value === "hi" ? "hi" : "en";
    const kind = subject.replace(/^Hindustan Janmat · /, "").replaceAll(" ", "_");
    ({ subject, text } = localizedNotice(kind, text, lang));
  }
  const unsubscribe = marketing ? subscriptionLink("unsubscribe", job.subscriber!, job.cycle!) : "";
  const action = confirm
    ? subscriptionLink("confirm", job.subscriber!, job.cycle!)
    : alert
      ? absoluteSiteUrl(notice?.story ? "/admin/desk?story=" + notice.story : "/admin")
      : "";
  const html = renderMail({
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
      .select("secure_url,resource_type")
      .eq("id", message.attachment)
      .eq("status", "ready")
      .eq("resource_type", "image")
      .single();
    if (asset.error) throw new Error("Attachment unavailable");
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
    from: process.env["MAIL_FROM"],
    to: marketing || !m ? [job.recipient] : m.to,
    subject: variable(subject, job.recipient),
    html,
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
  const result = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env["RESEND_API_KEY"],
      "Content-Type": "application/json",
      "Idempotency-Key": "hj/" + job.id,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  if (!result.ok)
    return {
      ok: false as const,
      reason: "Provider HTTP " + result.status,
      retry: result.status === 429 || result.status >= 500,
    };
  return {
    ok: true as const,
    id: z.object({ id: z.string().min(1) }).parse(await result.json()).id,
  };
}
export async function mailWorker(request: Request) {
  if (
    !mailReady() ||
    !equal(request.headers.get("authorization") ?? "", "Bearer " + process.env["MAIL_JOB_TOKEN"])
  )
    return new Response(null, { status: 401 });
  const db = await service();
  const started = Date.now();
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
      ? { provider_id: result.id, status: "sent", error: null }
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
  return Response.json({ attempted, accepted }, { headers: { "Cache-Control": "no-store" } });
}

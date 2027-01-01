import { z } from "zod";
import { domain, senders } from "../../../supabase/functions/_shared/senders";
import { mailClient, sdkInstalled } from "./mail-client.server";
import { email } from "./mail";

export { sdkInstalled, domain, senders };
export type Result = { data: unknown; error: { statusCode?: number | null; name?: string } | null };
const id = z.string().uuid();
const receipt = z.object({ id: z.string().min(1).max(100) });
const outgoing = z
  .object({
    from: z
      .string()
      .refine((value) =>
        Object.values(senders).includes(value as (typeof senders)[keyof typeof senders]),
      ),
    to: z.array(email).min(1).max(20),
    cc: z.array(email).max(10).optional(),
    bcc: z.array(email).max(10).optional(),
    subject: z
      .string()
      .min(1)
      .max(512)
      .regex(/^[^\r\n\0]+$/),
    html: z.string().min(1).max(750000),
    text: z.string().min(1).max(300000),
    headers: z
      .record(z.string().regex(/^List-Unsubscribe(-Post)?$/), z.string().regex(/^[^\r\n]+$/))
      .optional(),
    attachments: z
      .array(
        z.object({
          path: z
            .string()
            .url()
            .regex(/^https:\/\/res\.cloudinary\.com\//),
          filename: z.string().regex(/^[\w-]+\.(jpe?g|png|avif|webp)$/i),
        }),
      )
      .max(1)
      .optional(),
    scheduledAt: z.string().datetime().optional(),
  })
  .strict();
export type Outgoing = z.infer<typeof outgoing>;
type Call<T> = (arg: T) => Promise<Result>;
export type ResendClient = {
  emails: {
    get: Call<string>;
    update: Call<{ id: string; scheduledAt: string }>;
    cancel: Call<string>;
    share: (id: string, opts: { expiresIn: string }) => Promise<Result>;
    list: Call<{ limit: number; after?: string }>;
    attachments: { list: Call<{ emailId: string }>; get: Call<{ emailId: string; id: string }> };
    metrics: Call<{
      startDate: string;
      endDate: string;
      dimensions: string[];
      granularity: string;
      timezone: string;
    }>;
  };
  batch: { send: (messages: Outgoing[], options: { idempotencyKey: string }) => Promise<Result> };
  domains: { list: () => Promise<Result> };
};

export class ProviderError extends Error {
  constructor(readonly status: number) {
    super(
      status === 401 || status === 403
        ? "Check the Resend key, scope and domain."
        : status === 429
          ? "Resend rate limit reached. Try again later."
          : status === 422
            ? "Resend rejected the message or parameters."
            : "Resend request unavailable.",
    );
  }
  get retry() {
    return [408, 429].includes(this.status) || this.status >= 500;
  }
}
async function checked(op: () => Promise<Result>, ms = 8000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ProviderError(504)), ms);
    });
    const result = await Promise.race([op(), timeout]);
    if (result.error) throw new ProviderError(result.error.statusCode ?? 503);
    return result.data;
  } catch (e) {
    throw e instanceof ProviderError ? e : new ProviderError(503);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function connection() {
  if (!process.env["RESEND_API_KEY"]?.trim()) throw new Error("Email service is not configured.");
  return mailClient();
}
function client() {
  const sdk = connection().sdk;
  if (!sdk) throw new Error("Install the Resend SDK and rebuild to use provider tools.");
  return sdk;
}
export async function sendEmail(payload: Outgoing, delivery: string) {
  const data = outgoing.parse(payload);
  const transport = connection();
  return receipt.parse(await checked(() => transport.send(data, "hj/" + id.parse(delivery)))).id;
}
const summary = z.object({
  id,
  last_event: z.string().max(64).nullable(),
  scheduled_at: z.string().nullable().optional(),
});
export function futureDate(at: string) {
  const date = Date.parse(z.string().datetime().parse(at));
  if (date <= Date.now() || date > Date.now() + 30 * 86400000)
    throw new Error("Choose a time in the next 30 days.");
  return at;
}
const attachment = z.object({
  id,
  filename: z.string().max(256).nullable(),
  size: z.number().nonnegative().optional(),
  content_type: z.string().max(120).optional(),
});
/** No raw bodies, arbitrary IDs, temporary download links or full-account mail in CMS responses. */
export async function providerDelivery(providerId: string) {
  const sdk = client();
  const row = summary.parse(await checked(() => sdk.emails.get(id.parse(providerId))));
  if (row.id !== providerId) throw new ProviderError(502);
  return row;
}
export async function providerList(after?: string) {
  const sdk = client();
  return z
    .object({ data: z.array(summary), has_more: z.boolean() })
    .parse(
      await checked(() =>
        sdk.emails.list({ limit: 50, ...(after ? { after: id.parse(after) } : {}) }),
      ),
    );
}
export async function providerSchedule(providerId: string, at: string | null) {
  const sdk = client();
  const key = id.parse(providerId);
  const result = await checked(() =>
    at === null
      ? sdk.emails.cancel(key)
      : sdk.emails.update({ id: key, scheduledAt: futureDate(at) }),
  );
  if (receipt.parse(result).id !== key) throw new ProviderError(502);
}
export async function providerAttachments(providerId: string) {
  const sdk = client(),
    emailId = id.parse(providerId);
  const list = z
    .object({ data: z.array(attachment).max(1) })
    .parse(await checked(() => sdk.emails.attachments.list({ emailId })));
  const item = list.data[0];
  if (!item) return null;
  const detail = attachment.parse(
    await checked(() => sdk.emails.attachments.get({ emailId, id: item.id })),
  );
  if (detail.id !== item.id) throw new ProviderError(502);
  return detail;
}
export async function providerShare(providerId: string) {
  const sdk = client();
  const result = await checked(() =>
    sdk.emails.share(id.parse(providerId), { expiresIn: "1 hour" }),
  );
  return z
    .object({
      url: z
        .string()
        .url()
        .regex(/^https:\/\/resend\.com\/shared\?/),
    })
    .parse(result).url;
}
export async function domainStatus() {
  const sdk = client();
  const result = z
    .object({ data: z.array(z.object({ name: z.string(), status: z.string() })) })
    .parse(await checked(() => sdk.domains.list()));
  return result.data.find((r) => r.name === domain)?.status ?? "Unavailable";
}
export async function providerMetrics() {
  const sdk = client();
  const date = (days: number) =>
    new Date(Date.now() + 19800000 - days * 86400000).toISOString().slice(0, 10);
  const result = await checked(() =>
    sdk.emails.metrics({
      startDate: date(6),
      endDate: date(0),
      timezone: "Asia/Kolkata",
      dimensions: ["period", "domain"],
      granularity: "daily",
    }),
  );
  return z
    .object({
      data: z.array(
        z.object({
          domain_name: z.string(),
          period: z.string(),
          sent: z.number(),
          delivered: z.number(),
        }),
      ),
    })
    .parse(result)
    .data.filter((row) => row.domain_name === domain);
}

import { z } from "zod";
import { absoluteSiteUrl } from "@/lib/site-url";
export const email = z.string().trim().toLowerCase().max(254).email();
export const kinds = ["direct", "daily", "weekly", "breaking", "custom"] as const;
export const mailContent = z
  .object({
    to: z.array(email).max(20),
    cc: z.array(email).max(10),
    bcc: z.array(email).max(10),
    body: z.string().max(60000),
    signature: z.string().trim().max(1000),
    category: z.string().uuid().nullable(),
    articles: z.array(z.number().int().positive()).max(16),
    template: z.string().uuid().nullable(),
    layout: z.enum(kinds).optional(),
  })
  .strict();
export type MailContent = z.infer<typeof mailContent>;
export const compose = z
  .object({
    id: z.string().uuid(),
    version: z.string().nullable(),
    kind: z.enum(kinds),
    lang: z.enum(["hi", "en"]),
    attachment: z.string().uuid().nullable(),
    subject: z
      .string()
      .trim()
      .min(1)
      .max(240)
      .regex(/^[^\r\n]+$/),
    content: mailContent,
    operation: z.enum(["draft", "send", "test", "template"]),
    at: z.string().datetime().nullable(),
  })
  .strict();
export type Compose = z.infer<typeof compose>;
export type Mail = {
  id: string;
  actor: string | null;
  kind: string;
  lang: "hi" | "en";
  subject: string;
  content: MailContent;
  state: string;
  send_at: string | null;
  updated_at: string;
  attachment: string | null;
};
export type Delivery = {
  id: string;
  message_id: string;
  recipient: string;
  cycle: string | null;
  subscriber: string | null;
  status: string;
  error: string | null;
  attempts: number;
  updated_at: string;
  available_at: string;
  provider_id: string | null;
  started_at: string | null;
};
export type Subscriber = {
  id: string;
  email: string;
  lang: string;
  categories: string[];
  status: string;
  created_at: string;
  updated_at: string;
};
export type PickStory = { title: string; article_number: number };
export const campaignKinds = ["daily", "weekly", "breaking", "custom"];
export function addresses(s: string) {
  return [
    ...new Set(
      s
        .split(/[,;\s]+/)
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}
export function escapeText(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
export function variable(text: string, recipient: string) {
  return text
    .replaceAll("{{email}}", () => recipient)
    .replaceAll("{{publication}}", "Hindustan Janmat");
}
// Only known rich-text nodes are rendered. No raw HTML, style or arbitrary image URLs.
export function richMail(value: string, recipient: string) {
  const tree: unknown = JSON.parse(value);
  let count = 0;
  function walk(raw: unknown, depth: number): string {
    if (depth > 15 || ++count > 1800 || !raw || typeof raw !== "object")
      throw new Error("Invalid message.");
    const node = raw as {
      type?: string;
      text?: string;
      content?: unknown[];
      marks?: { type: string; attrs?: { href?: string } }[];
    };
    if (node.type === "text" && typeof node.text === "string") {
      let text = escapeText(variable(node.text, recipient));
      for (const mark of node.marks ?? []) {
        const tag = (
          { bold: "strong", italic: "em", underline: "u", strike: "s", code: "code" } as Record<
            string,
            string
          >
        )[mark.type];
        if (tag && typeof tag === "string") text = "<" + tag + ">" + text + "</" + tag + ">";
        else if (mark.type === "link" && mark.attrs?.href?.startsWith("https://"))
          text = '<a href="' + escapeText(new URL(mark.attrs.href).href) + '">' + text + "</a>";
        else throw new Error("Use only HTTPS links and supported formatting.");
      }
      return text;
    }
    if (node.type === "hardBreak") return "<br>";
    if (node.type === "horizontalRule") return "<hr>";
    const tag = (
      {
        paragraph: "p",
        blockquote: "blockquote",
        heading: "h2",
        bulletList: "ul",
        orderedList: "ol",
        listItem: "li",
        codeBlock: "pre",
        doc: "div",
      } as Record<string, string>
    )[node.type ?? ""];
    if (typeof tag !== "string") throw new Error("Unsupported formatting.");
    return (
      "<" +
      tag +
      ">" +
      (node.content ?? []).map((n) => walk(n, depth + 1)).join("") +
      "</" +
      tag +
      ">"
    );
  }
  return walk(tree, 0);
}
export function renderMail(input: {
  lang: "hi" | "en";
  subject: string;
  recipient: string;
  body?: string;
  signature?: string;
  stories?: PickStory[];
  action?: string;
  unsubscribe?: string;
  text?: string;
  confirm?: boolean;
}) {
  const hi = input.lang === "hi",
    title = escapeText(variable(input.subject, input.recipient));
  const stories =
    input.stories
      ?.map(
        (a) =>
          '<p style="border-top:1px solid #ddd;padding-top:14px"><a style="font-weight:bold;color:#ae1127" href="' +
          absoluteSiteUrl("/n/" + a.article_number) +
          '">' +
          escapeText(a.title) +
          "</a></p>",
      )
      .join("") ?? "";
  return (
    '<!doctype html><html lang="' +
    input.lang +
    '"><meta name="viewport" content="width=device-width, initial-scale=1"><body style="background:#f2f4f7;margin:0;padding:14px;font-family:Arial,sans-serif;line-height:1.65;color:#162436"><div style="margin:auto;max-width:620px;border-top:4px solid #bb182d;background:white;padding:24px;overflow-wrap:anywhere"><a href="' +
    absoluteSiteUrl("/") +
    '" style="color:#b6152a;text-decoration:none;font-size:24px;font-weight:bold"><img src="' +
    absoluteSiteUrl("/apple-touch-icon.png") +
    '" alt="" width="40" height="40" style="vertical-align:middle"> हिन्दुस्तान जनमत</a><h1 style="font-size:23px;line-height:1.4">' +
    title +
    "</h1>" +
    (input.body
      ? richMail(input.body, input.recipient)
      : "<p>" + escapeText(input.text ?? "") + "</p>") +
    stories +
    (input.action
      ? '<p><a style="background:#b4172b;color:white;display:inline-block;padding:10px 16px;border-radius:5px" href="' +
        escapeText(input.action) +
        '">' +
        (input.confirm ? (hi ? "पुष्टि करें" : "Confirm preferences") : hi ? "पढ़ें" : "Open newsroom") +
        "</a></p>"
      : "") +
    '<p style="white-space:pre-line">' +
    escapeText(variable(input.signature ?? "", input.recipient)) +
    '</p><footer style="margin-top:32px;color:#647185;font-size:13px;border-top:1px solid #ddd;padding-top:12px">Hindustan Janmat · आपकी खबर। आपकी आवाज़। आपका देश।' +
    (input.unsubscribe
      ? '<p><a href="' +
        escapeText(input.unsubscribe) +
        '">' +
        (hi ? "सदस्यता समाप्त करें" : "Unsubscribe") +
        "</a></p>"
      : "") +
    "</footer></div></body></html>"
  );
}

import { emailLayout, escapeText } from "../../../supabase/functions/_shared/email-layout";
export { escapeText };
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
    articles: z
      .array(z.number().int().positive())
      .max(16)
      .refine((rows) => new Set(rows).size === rows.length, "Select each story only once."),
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
  provider_schedule?: boolean;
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
  provider_state?: string | null;
  last_checked_at?: string | null;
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
export function variable(text: string, recipient: string) {
  return text
    .replaceAll("{{email}}", () => recipient)
    .replaceAll("{{publication}}", "Hindustan Janmat");
}
// Only known rich-text nodes are rendered. No raw HTML, style or arbitrary image URLs.
export function richMail(value: string, recipient: string, plain = false) {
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
      let text = plain
        ? variable(node.text, recipient)
        : escapeText(variable(node.text, recipient));
      for (const mark of node.marks ?? []) {
        const tag = (
          { bold: "strong", italic: "em", underline: "u", strike: "s", code: "code" } as Record<
            string,
            string
          >
        )[mark.type];
        if (tag && typeof tag === "string")
          text = plain ? text : "<" + tag + ">" + text + "</" + tag + ">";
        else if (mark.type === "link" && mark.attrs?.href?.startsWith("https://"))
          text = plain
            ? text + " (" + new URL(mark.attrs.href).href + ")"
            : '<a href="' + escapeText(new URL(mark.attrs.href).href) + '">' + text + "</a>";
        else throw new Error("Use only HTTPS links and supported formatting.");
      }
      return text;
    }
    if (node.type === "hardBreak") return plain ? "\n" : "<br>";
    if (node.type === "horizontalRule") return plain ? "\n" : "<hr>";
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
    if (plain) return (node.content ?? []).map((n) => walk(n, depth + 1)).join("") + "\n";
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
const alertTitles: Record<string, [string, string]> = {
  schedule_failed: ["Scheduled publication failed", "तय समय पर प्रकाशन विफल हुआ"],
  restore_trash: ["Article restored", "लेख वापस लाया गया"],
  suspension: ["Staff access suspended", "स्टाफ खाता निलंबित किया गया"],
  restoration: ["Access restored", "खाता बहाल हुआ"],
  profile: ["Profile updated", "प्रोफ़ाइल बदली गई"],
  author: ["Author profile updated", "लेखक की प्रोफ़ाइल बदली गई"],
  contact: ["New reader enquiry", "पाठक का नया संदेश"],
  resubmit: ["Story resubmitted", "लेख दोबारा जमा हुआ"],
  correction: ["Correction published", "सुधार प्रकाशित हुआ"],
  deadline: ["Reporting deadline approaching", "रिपोर्ट जमा करने का समय नज़दीक है"],
  trash: ["Article moved to trash", "लेख ट्रैश में भेजा गया"],
  role: ["Role changed", "भूमिका बदली गई"],
  permission: ["Permission changed", "अनुमति बदली गई"],
  activation: ["Staff access activated", "स्टाफ खाता सक्रिय हुआ"],
  security: ["New newsroom sign-in", "न्यूज़रूम में नया साइन इन"],
  announcement: ["Newsroom announcement", "न्यूज़रूम की सूचना"],
  assign: ["Assignment updated", "ज़िम्मेदारी बदली गई"],
  request: ["Collaboration requested", "सहयोग का अनुरोध"],
  submit: ["Story submitted", "समीक्षा के लिए लेख जमा हुआ"],
  review: ["Review started", "समीक्षा शुरू हुई"],
  check: ["Fact check updated", "तथ्य जाँच का अपडेट"],
  changes: ["Corrections requested", "सुधार का अनुरोध"],
  reject: ["Story rejected", "लेख अस्वीकृत"],
  hold: ["Story on hold", "लेख रोका गया"],
  withdraw: ["Story withdrawn", "लेख वापस लिया गया"],
  approve: ["Story approved", "लेख स्वीकृत"],
  comment: ["New editorial comment", "नई संपादकीय टिप्पणी"],
  schedule: ["Publication scheduled", "प्रकाशन का समय तय हुआ"],
  published: ["Article published", "लेख प्रकाशित हुआ"],
  unpublish: ["Publication removed", "प्रकाशन हटाया गया"],
  archive: ["Story archived", "लेख संग्रहित हुआ"],
  restore: ["Story restored", "लेख बहाल हुआ"],
};
export function localizedNotice(kind: string, body: string, lang: "hi" | "en") {
  const title = Object.prototype.hasOwnProperty.call(alertTitles, kind)
    ? alertTitles[kind]?.[lang === "hi" ? 1 : 0]
    : null;
  const subject = "Hindustan Janmat · " + (title ?? kind);
  // Preserve all free-form text, including announcements. Translate only system messages.
  if (!title || kind === "announcement") return { subject, text: body };
  if (kind === "security")
    return {
      subject,
      text:
        lang === "hi"
          ? "न्यूज़रूम में नया साइन इन हुआ। यदि आपने साइन इन नहीं किया है, तो अपना पासवर्ड बदलें और प्रशासक को सूचित करें।"
          : body,
    };
  const detail = body.match(/ · (#\d+|[a-z_]+)$/)?.[1];
  return { subject, text: title + (detail ? " · " + detail : "") };
}
export function confirmationText(lang: "hi" | "en") {
  return lang === "hi"
    ? "यदि आपने अनुरोध नहीं किया है तो इस ईमेल को अनदेखा करें।"
    : "If you did not request this subscription, ignore this email.";
}
export function renderMessage(input: {
  name?: string | undefined;
  label?: string | undefined;
  lang: "hi" | "en";
  subject: string;
  recipient: string;
  body?: string;
  signature?: string;
  stories?: PickStory[];
  action?: string | undefined;
  unsubscribe?: string;
  text?: string;
  confirm?: boolean;
  preview?: boolean;
}) {
  const title = variable(input.subject, input.recipient);
  const stories = input.stories ?? [];
  const signature = variable(input.signature ?? "", input.recipient);
  const link = (a: PickStory) => absoluteSiteUrl("/n/" + a.article_number);
  const body = input.body
    ? richMail(input.body, input.recipient)
    : "<p>" + escapeText(input.text ?? "").replaceAll("\n", "<br>") + "</p>";
  const text = [
    input.body ? richMail(input.body, input.recipient, true).trim() : input.text,
    ...stories.map((a) => a.title + "\n" + link(a)),
    signature,
  ]
    .filter(Boolean)
    .join("\n\n");
  return emailLayout({
    lang: input.lang,
    title,
    name: input.name,
    text,
    htmlBody:
      body +
      stories
        .map(
          (a) =>
            '<p style="border-top:1px solid #ddd;padding-top:14px"><a style="font-weight:bold;color:#ae1127" href="' +
            link(a) +
            '">' +
            escapeText(a.title) +
            "</a></p>",
        )
        .join("") +
      (signature ? "<p>" + escapeText(signature).replaceAll("\n", "<br>") + "</p>" : ""),
    action: input.action,
    label: input.confirm ? (input.lang === "hi" ? "पुष्टि करें" : "Confirm preferences") : input.label,
    unsubscribe: input.unsubscribe,
    preview: input.preview,
  });
}
export function renderMail(input: Parameters<typeof renderMessage>[0]) {
  return renderMessage(input).html;
}

export const receiptTypes = [
  "contact_receipt",
  "unsubscribe",
  "suspension",
  "removal",
  "welcome",
  "invitation_reminder",
] as const;
export function receiptCopy(key: (typeof receiptTypes)[number], lang: "hi" | "en") {
  const hi = lang === "hi";
  const [subject, text] = {
    welcome: hi
      ? [
          "न्यूज़रूम में आपका स्वागत है",
          "आपने अपना आमंत्रण स्वीकार कर लिया है। अपनी प्रोफ़ाइल और सूचना प्राथमिकताएँ जाँचें।",
        ]
      : [
          "Welcome to the newsroom",
          "Your invitation has been accepted. Check your profile and notification preferences when you sign in.",
        ],
    invitation_reminder: hi
      ? [
          "न्यूज़रूम का आमंत्रण लंबित है",
          "अपने मूल आमंत्रण का उपयोग करें। यदि लिंक की समय सीमा समाप्त हो गई है तो प्रशासक से संपर्क करें।",
        ]
      : [
          "Your newsroom invitation is pending",
          "Please use the link in your original invitation. If it has expired, contact your administrator for assistance.",
        ],
    removal: hi
      ? ["न्यूज़रूम की भूमिका हटाई गई", "आपकी स्टाफ भूमिका हटा दी गई है। आपके प्रकाशित लेखों के क्रेडिट सुरक्षित हैं।"]
      : [
          "Newsroom access removed",
          "Your staff assignment was removed. Your published bylines are preserved.",
        ],
    contact_receipt: hi
      ? ["आपका संदेश मिला", "आपका संदेश हिन्दुस्तान जनमत की टीम को मिल गया है। यह संदेश प्राप्ति की सूचना है।"]
      : [
          "Message received",
          "The Hindustan Janmat team has received your enquiry. Thank you for contacting us.",
        ],
    unsubscribe: hi
      ? ["सदस्यता समाप्त हुई", "इस पते पर अब हमारे न्यूज़लेटर नहीं भेजे जाएँगे।"]
      : ["Unsubscribed", "You have been removed from Hindustan Janmat newsletters."],
    suspension: hi
      ? [
          "स्टाफ खाते का एक्सेस रोका गया",
          "आपका न्यूज़रूम एक्सेस रोक दिया गया है। जानकारी के लिए प्रशासक से संपर्क करें।",
        ]
      : [
          "Newsroom access suspended",
          "Your newsroom access was suspended. Contact your administrator for details.",
        ],
  }[key];
  return { subject: subject!, text: text! };
}
export function storyDetails(
  detail: {
    number: number;
    headline: string;
    category?: string | null;
    author?: string | null;
    editor?: string | null;
    feedback?: string | null;
    at?: string | null;
    deadline?: string | null;
    release?: string | null;
    published?: string | null;
  },
  lang: "hi" | "en",
) {
  const hi = lang === "hi";
  const time = (s: string) =>
    new Date(s).toLocaleString(hi ? "hi-IN" : "en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    }) + " IST";
  return [
    "#" + detail.number + " · " + detail.headline,
    detail.category,
    detail.author && (hi ? "लेखक · " : "By · ") + detail.author,
    detail.editor && (hi ? "संपादक · " : "Editor · ") + detail.editor,
    detail.at && (hi ? "समय · " : "Event · ") + time(detail.at),
    detail.deadline && (hi ? "समय सीमा · " : "Deadline · ") + time(detail.deadline),
    detail.release && (hi ? "निर्धारित प्रकाशन · " : "Scheduled · ") + time(detail.release),
    detail.published &&
      (hi ? "प्रकाशन · " : "Published · ") +
        time(detail.published) +
        "\n" +
        absoluteSiteUrl("/n/" + detail.number),
    detail.feedback && (hi ? "संपादकीय प्रतिक्रिया · " : "Feedback · ") + detail.feedback,
  ]
    .filter(Boolean)
    .join("\n");
}

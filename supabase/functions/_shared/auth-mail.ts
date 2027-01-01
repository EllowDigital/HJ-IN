import { emailLayout, website } from "./email-layout.ts";
import { senders } from "./senders.ts";

const actions = {
  signup: ["Confirm your email", "ईमेल पते की पुष्टि करें"],
  invite: ["Accept your newsroom invitation", "न्यूज़रूम का आमंत्रण स्वीकार करें"],
  recovery: ["Reset your password", "अपना पासवर्ड बदलें"],
  magiclink: ["Sign in to Hindustan Janmat", "हिन्दुस्तान जनमत में साइन इन करें"],
  email_change: ["Confirm your email change", "ईमेल पता बदलने की पुष्टि करें"],
  reauthentication: ["Verify your identity", "अपनी पहचान की पुष्टि करें"],
  password_changed_notification: ["Password changed", "पासवर्ड बदल गया है"],
  email_changed_notification: ["Email address changed", "ईमेल पता बदल गया है"],
  phone_changed_notification: ["Phone number changed", "फ़ोन नंबर बदल गया है"],
  identity_linked_notification: ["Sign-in method added", "साइन इन का नया तरीका जोड़ा गया"],
  identity_unlinked_notification: ["Sign-in method removed", "साइन इन का एक तरीका हटाया गया"],
  mfa_factor_enrolled_notification: ["Additional verification enabled", "अतिरिक्त सत्यापन शुरू हुआ"],
  mfa_factor_unenrolled_notification: [
    "Verification method removed",
    "सत्यापन का एक तरीका हटाया गया",
  ],
} as const;

type HookEvent = {
  user: {
    email?: string;
    new_email?: string;
    user_metadata?: { language?: string; lang?: string; locale?: string };
  };
  email_data: {
    email_action_type: string;
    token?: string;
    token_new?: string;
    token_hash?: string;
    token_hash_new?: string;
    redirect_to?: string;
    old_email?: string;
    site_url?: string;
  };
};

function callback(action: string, value?: string, site?: string) {
  const path = ["recovery", "invite"].includes(action) ? "/admin/reset-password" : "/";
  const target = new URL(value || website + path);
  const loopback = (url: URL) =>
    url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  // Only a separately configured local Auth site may redirect a user to localhost.
  const local =
    site && loopback(target) && loopback(new URL(site)) && new URL(site).origin === target.origin;
  if (
    (!local && ![website, "https://www.hindustanjanmat.com"].includes(target.origin)) ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    !["/", "/admin", "/admin/", "/admin/login", "/admin/reset-password"].includes(target.pathname)
  )
    throw new Error("Invalid Auth destination.");
  if (path !== "/") target.pathname = path;
  return target.href;
}
function recipient(value: unknown) {
  if (
    typeof value !== "string" ||
    value.length > 254 ||
    !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(value)
  )
    throw new Error("Invalid Auth recipient.");
  return value;
}

/** Called ONLY after Standard Webhooks verification. No tokens are saved to the newsroom. */
export function authMessages(event: HookEvent, projectURL: string, preference?: string) {
  const { user, email_data: data } = event;
  const kind = data.email_action_type;
  if (!Object.hasOwn(actions, kind)) throw new Error("Unsupported Auth event.");
  const preferred =
    preference ??
    user.user_metadata?.language ??
    user.user_metadata?.lang ??
    user.user_metadata?.locale;
  const lang = typeof preferred === "string" && /^hi(?:-|$)/i.test(preferred) ? "hi" : "en";
  const hi = lang === "hi";
  const heading = actions[kind as keyof typeof actions][hi ? 1 : 0];
  const security = kind.endsWith("_notification");
  const targets =
    kind === "email_change"
      ? [
          ...(data.token_hash_new ? [{ address: user.email, hash: data.token_hash_new }] : []),
          { address: user.new_email, hash: data.token_hash },
        ]
      : [
          {
            address: kind === "email_changed_notification" ? data.old_email : user.email,
            hash: data.token_hash,
          },
        ];
  if (
    targets.length === 2 &&
    targets[0]?.address?.toLowerCase() === targets[1]?.address?.toLowerCase()
  )
    throw new Error("Invalid Auth change.");
  return targets.map(({ address, hash }) => {
    let action: string | undefined;
    let text = hi
      ? "अगर आपने यह अनुरोध नहीं किया है, तो इस ईमेल को अनदेखा करें। यह निजी लिंक किसी से साझा न करें।"
      : "If you did not request this, ignore this email. Keep this personal link private.";
    if (security) {
      text = hi
        ? "अगर आपने यह बदलाव नहीं किया है तो तुरंत अपने खाते की सुरक्षा जाँचें और प्रशासक से संपर्क करें।"
        : "If you did not make this change, secure your account and contact an administrator immediately.";
    } else if (kind === "reauthentication") {
      if (!data.token || !/^\d{4,12}$/.test(data.token))
        throw new Error("Missing verification code.");
      text =
        (hi ? "आपका सत्यापन कोड है " : "Your verification code is ") +
        data.token +
        (hi ? "। यह कोड साझा न करें।" : ". Never share this code.");
    } else {
      const url = new URL("/auth/v1/verify", projectURL);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        !hash ||
        !/^[\w-]{16,512}$/.test(hash)
      )
        throw new Error("Invalid verification link.");
      url.searchParams.set("token", hash);
      url.searchParams.set("type", kind);
      url.searchParams.set("redirect_to", callback(kind, data.redirect_to, data.site_url));
      action = url.href;
      if (kind === "invite")
        text =
          (hi
            ? "हिन्दुस्तान जनमत की टीम में आपका स्वागत है। आमंत्रण स्वीकार करके अपना पासवर्ड बनाएँ।"
            : "Welcome to the Hindustan Janmat newsroom. Accept your invitation to set a password.") +
          "\n\n" +
          text;
    }
    return {
      to: [recipient(address)],
      from: security ? senders.security : senders.authentication,
      subject: "Hindustan Janmat · " + heading,
      ...emailLayout({ lang, title: heading, text, action, label: heading }),
    };
  });
}

type AuthBatch = ReturnType<typeof authMessages>;
type Transport = {
  emails: {
    send: (
      item: AuthBatch[number],
      options: { idempotencyKey: string },
    ) => Promise<{ data: { id: string } | null; error: unknown }>;
  };
  batch: {
    send: (
      items: AuthBatch,
      options: { idempotencyKey: string },
    ) => Promise<{ data: { data: { id: string }[] } | null; error: unknown }>;
  };
};
export async function dispatchAuth(client: Transport, messages: AuthBatch, webhookId: string) {
  if (!/^[\w-]{1,180}$/.test(webhookId)) throw new Error("Invalid Auth delivery.");
  const options = { idempotencyKey: "hj/auth/" + webhookId };
  if (messages.length === 2) {
    const { data, error } = await client.batch.send(messages, options);
    if (!error && data?.data?.length === 2 && data.data.every((x) => x.id)) return;
  } else if (messages.length === 1 && messages[0]) {
    const { data, error } = await client.emails.send(messages[0], options);
    if (!error && data?.id) return;
  }
  throw new Error("Auth email not accepted.");
}

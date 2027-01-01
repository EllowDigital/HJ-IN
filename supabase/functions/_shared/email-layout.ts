// Shared by Auth, the delivery worker and safe previews. Only the rich-text renderer supplies markup.
export const website = "https://hindustanjanmat.com";
export function escapeText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
function safeHref(raw: string, preview = false) {
  if (preview && raw === "#preview") return raw;
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password)
    throw new Error("Invalid email link.");
  return escapeText(url.href);
}

export function emailLayout(input: {
  lang: "en" | "hi";
  title: string;
  name?: string | undefined;
  text: string;
  htmlBody?: string | undefined;
  action?: string | undefined;
  label?: string | undefined;
  unsubscribe?: string | undefined;
  preview?: boolean | undefined;
}) {
  const hi = input.lang === "hi";
  const brand = hi ? "हिन्दुस्तान जनमत" : "Hindustan Janmat";
  const hello = (hi ? "नमस्कार" : "Hello") + (input.name ? " " + input.name : "") + ",";
  const unsubscribe = hi ? "सदस्यता समाप्त करें" : "Unsubscribe";
  const privacy = hi ? "गोपनीयता" : "Privacy";
  const contact = hi ? "संपर्क" : "Contact";
  const label = input.label || (hi ? "न्यूज़रूम खोलें" : "Open newsroom");
  const action = input.action ? safeHref(input.action, input.preview) : "";
  const footer = "© " + new Date().getUTCFullYear() + " Hindustan Janmat";
  const text = [
    input.title,
    hello,
    input.text,
    input.action ? label + "\n" + input.action : "",
    input.unsubscribe ? unsubscribe + "\n" + input.unsubscribe : "",
    footer,
    privacy + " " + website + "/contact#privacy",
    contact + " " + website + "/contact",
  ]
    .filter(Boolean)
    .join("\n\n");
  const html = `<!doctype html><html lang="${input.lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><style>
  @media(prefers-color-scheme:dark){.hj-page{background:#111827!important}.hj-card{background:#1e293b!important;color:#f8fafc!important}.hj-card a:not(.hj-action){color:#fda4af!important}.hj-foot{color:#cbd5e1!important}}
  @media(max-width:480px){.hj-pad{padding:18px!important}}
  </style></head><body class="hj-page" style="margin:0;background:#f3f4f6">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:18px 8px">
  <!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->
  <table role="presentation" class="hj-card" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border-top:5px solid #a41528;color:#182334;font:16px/1.65 Arial,'Nirmala UI',sans-serif;text-align:left">
  <tr><td class="hj-pad" style="padding:28px;word-break:break-word;overflow-wrap:anywhere">
  <a href="${website}/" style="font-size:22px;font-weight:bold;color:#a41528;text-decoration:none"><img width="42" height="42" alt="Hindustan Janmat" style="vertical-align:middle;border:0" src="${input.preview ? "" : website}/apple-touch-icon.png"> ${brand}</a>
  <h1 style="font-size:23px;line-height:1.4;margin:22px 0 12px">${escapeText(input.title)}</h1>
  <p>${escapeText(hello)}</p>
  ${input.htmlBody ?? "<p>" + escapeText(input.text).replaceAll("\n", "<br>") + "</p>"}
  ${action ? `<p style="margin:24px 0 10px"><a class="hj-action" href="${action}" style="display:inline-block;background:#a41528;color:#fff;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:5px">${escapeText(label)}</a></p><p style="font-size:13px">${hi ? "बटन काम न करे तो यह लिंक खोलें" : "You can also use this link"}<br><a style="color:#9f1239;word-break:break-all" href="${action}">${action}</a></p>` : ""}
  <div class="hj-foot" style="border-top:1px solid #d4d8df;margin-top:28px;padding-top:16px;color:#475569;font-size:13px">${footer}<br>आपकी खबर। आपकी आवाज़। आपका देश।<br>
  <a href="${website}/contact" style="color:#9f1239">${contact}</a> · <a href="${website}/contact#privacy" style="color:#9f1239">${privacy}</a>
  ${input.unsubscribe ? ` · <a href="${safeHref(input.unsubscribe, input.preview)}" style="color:#9f1239">${unsubscribe}</a>` : ""}</div></td></tr></table>
  <!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
  return { html, text };
}

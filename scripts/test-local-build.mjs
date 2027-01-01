// Exercise the local production handler without contacting Supabase or a provider.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync, readdirSync } from "node:fs";

const output = resolve(process.argv[2] ?? ".");
const functions = resolve(output, ".netlify/functions-internal");
const manifest = JSON.parse(readFileSync(resolve(functions, "nitro.json"), "utf8"));
assert.equal(manifest.preset, "netlify");
const api = "http://127.0.0.1:59987";
Object.assign(process.env, {
  SUPABASE_URL: api,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_test",
  SERVICE_ROLE_KEY: "",
  NEWSROOM_V2: "true",
  MAIL_ENABLED: "false",
  NEWSLETTERS_ENABLED: "false",
  RESEND_API_KEY: "",
  MAIL_LINK_SECRET: "",
  MAIL_JOB_TOKEN: "",
  RESEND_WEBHOOK_SECRET: "",
});
const calls = [];
const unexpected = [];
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== api || url.pathname !== "/rest/v1/articles") {
    unexpected.push(url.pathname);
    throw new Error("Outside the local fixture");
  }
  const p = url.searchParams;
  calls.push(p);
  return Response.json([
    {
      article_number: 1007,
      slug: "fixture",
      title: "समाचार & News",
      language: p.get("language") === "eq.en" ? "en" : "hi",
      published_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ]);
};
const { default: handler } = await import(
  pathToFileURL(resolve(functions, manifest.serverEntry)).href
);
async function route(path, status, method = "GET") {
  const result = await handler(new Request("https://example.invalid" + path, { method }));
  assert.equal(result.status, status, path + " returned HTTP " + result.status);
  console.log(method, path, status);
  return result;
}
for (const path of ["/sitemap.xml", "/news-sitemap.xml", "/rss.xml", "/rss.xml?lang=en"]) {
  const res = await route(path, 200);
  assert.match(res.headers.get("content-type") ?? "", /xml/);
  const body = await res.text();
  assert.match(body, /^<\?xml /);
  assert.match(body, /\/news\/fixture-1007/);
  assert.ok(!body.includes("<html"));
  if (path.includes("rss")) {
    const language = path.endsWith("en") ? "en" : "hi";
    assert.ok(body.includes("<language>" + language + "</language>"));
    assert.equal(calls.at(-1).get("language"), "eq." + language);
  }
}
assert.equal(calls.length, 4);
for (const query of calls) {
  assert.equal(query.get("status"), "eq.published");
  assert.ok(query.get("published_at")?.startsWith("lte."));
  assert.ok(query.get("or")?.includes("edition_ready.eq.true"));
}
await route("/api/mail-worker", 401, "POST");
await route("/api/resend", 503, "POST");
await route("/api/subscription", 400);
await route("/api/subscription", 400, "POST");
assert.equal(unexpected.length, 0);
const dist = resolve(output, "dist");
const scripts = readdirSync(dist, { recursive: true }).filter((f) => f.endsWith(".js"));
assert.ok(scripts.length > 0);
for (const file of scripts) {
  const code = readFileSync(resolve(dist, file), "utf8");
  assert.ok(
    !/RESEND_API_KEY|RESEND_WEBHOOK_SECRET|MAIL_JOB_TOKEN|SERVICE_ROLE_KEY|CLOUDINARY_API_SECRET|LOVABLE_API_KEY|MAIL_LINK_SECRET/.test(
      code,
    ),
    "Server setting in " + file,
  );
}
console.log(scripts.length, "client scripts checked for server setting names");

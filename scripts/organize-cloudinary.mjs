// Run with Node 22.18+ and server-only environment variables. Default is read-only.
import process from "node:process";
import { setTimeout as pause } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { mediaFolder, reconcileFolder } from "../src/lib/cms/media-folder.ts";

const apply = process.argv.includes("--apply");
function env(name) {
  const value = process.env[name];
  if (!value) throw new Error("Missing " + name);
  return value;
}
const cloud = env("CLOUDINARY_CLOUD_NAME");
const auth = "Basic " + btoa(env("CLOUDINARY_API_KEY") + ":" + env("CLOUDINARY_API_SECRET"));
const serviceKey = process.env.SERVICE_ROLE_KEY || env("SUPABASE_SERVICE_ROLE_KEY");
const db = createClient(env("SUPABASE_URL"), serviceKey, {
  global: {
    fetch: (url, init) => {
      const headers = new Headers(init?.headers);
      if (
        serviceKey.startsWith("sb_secret_") &&
        headers.get("authorization") === `Bearer ${serviceKey}`
      )
        headers.delete("authorization");
      return fetch(url, { ...init, headers });
    },
  },
  auth: { persistSession: false, autoRefreshToken: false },
});
const root = "https://api.cloudinary.com/v1_1/" + encodeURIComponent(cloud);
async function admin(path, body) {
  return fetch(root + path, {
    headers: { Authorization: auth },
    ...(body ? { method: "PUT", body } : {}),
    signal: AbortSignal.timeout(30000),
  });
}
async function read(path, payload) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const response = payload
        ? await fetch(root + path, {
            method: "POST",
            headers: { Authorization: auth, "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(30000),
          })
        : await admin(path);
      if (response.ok) return await response.json();
      if (response.status < 500 && ![420, 429].includes(response.status)) break;
    } catch {
      /* retry transport errors */
    }
    await pause(attempt * 1000);
  }
  throw new Error("Cloudinary read failed. Check access and rate limits.");
}

const records = new Map();
for (let offset = 0; ; offset += 500) {
  const { data, error } = await db
    .from("media_assets")
    .select(
      "id,cloudinary_public_id,cloudinary_asset_id,secure_url,version,folder,resource_type,delivery_type",
    )
    .eq("status", "ready")
    .order("id")
    .range(offset, offset + 499);
  if (error) throw new Error("Could not read the media inventory.");
  for (const row of data) {
    if (!row.secure_url.startsWith("https://res.cloudinary.com/" + cloud + "/"))
      throw new Error("Cloudinary and Supabase environments do not match.");
    records.set(row.cloudinary_asset_id, row);
  }
  if (data.length < 500) break;
}
const inventory = new Map();
let cursor;
let count;
do {
  const result = await read("/resources/search", {
    max_results: 500,
    with_field: ["context", "tags", "metadata"],
    next_cursor: cursor,
  });
  count = result.total_count;
  for (const item of result.resources) inventory.set(item.asset_id, item);
  cursor = result.next_cursor;
} while (cursor);
if (inventory.size !== count)
  throw new Error("Cloudinary inventory changed during pagination. Run the audit again.");
const stats = {
  scanned: inventory.size,
  matched: 0,
  wrongFolder: 0,
  moved: 0,
  verified: 0,
  dbDrift: 0,
  failed: 0,
};
const project = /^(?:hindustan-janmat|HindustanJanmat)(?:\/|$)/;
for (const id of new Set([...inventory.keys(), ...records.keys()])) {
  const row = records.get(id);
  const item = inventory.get(id);
  if (!row && !project.test(item?.public_id) && !project.test(item?.asset_folder)) continue;
  stats.matched++;
  try {
    if (!item || !/^[a-f0-9]{32}$/.test(id)) throw new Error("Active Supabase asset unavailable.");
    const source = await read("/resources/" + id);
    if (
      source.asset_id !== id ||
      source.public_id !== item.public_id ||
      (row &&
        (row.cloudinary_public_id !== source.public_id ||
          row.secure_url !== source.secure_url ||
          row.version !== source.version ||
          row.resource_type !== source.resource_type ||
          row.delivery_type !== source.type))
    )
      throw new Error("Identity or delivery changed. Review manually.");
    const folder = mediaFolder(new Date(source.created_at));
    const move = folder !== source.asset_folder;
    if (move) {
      stats.wrongFolder++;
      console.info(apply ? "Moving" : "Would move", id, folder);
      if (!apply) continue;
    }
    const verified = await reconcileFolder(source, admin);
    for (const field of [
      "display_name",
      "original_filename",
      "etag",
      "tags",
      "metadata",
      "context",
      "width",
      "height",
    ]) {
      if (JSON.stringify(verified[field]) !== JSON.stringify(source[field]))
        throw new Error("Metadata mismatch in " + field);
    }
    if (
      !(source.derived ?? []).every((x) =>
        verified.derived?.some((y) => y.id === x.id && y.transformation === x.transformation),
      )
    )
      throw new Error("Derived asset mismatch.");
    if (move) stats.moved++;
    if (row) {
      const requests = await db
        .from("media_upload_requests")
        .select("id,folder")
        .eq("media_asset_id", row.id)
        .eq("expected_public_id", source.public_id);
      if (requests.error) throw new Error("Cannot check upload references.");
      for (const [table, entry] of [
        ["media_assets", row],
        ...requests.data.map((x) => ["media_upload_requests", x]),
      ]) {
        if (entry.folder === folder) continue;
        stats.dbDrift++;
        if (!apply) continue;
        const result = await db
          .from(table)
          .update({ folder })
          .eq("id", entry.id)
          .eq("folder", entry.folder)
          .select("folder")
          .single();
        if (result.error || result.data.folder !== folder)
          throw new Error("Folder reference changed. Run the audit again.");
      }
    }
    stats.verified++;
  } catch (e) {
    stats.failed++;
    console.error(id, e.message);
  }
}
console.info(JSON.stringify(stats));
if (stats.failed || (!apply && (stats.wrongFolder || stats.dbDrift))) process.exitCode = 1;

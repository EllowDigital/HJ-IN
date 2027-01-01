import { cloudinaryConfig } from "./cloudinary.server";
import { control, type NewsClient } from "./control.server";

type Identity = {
  cloudinary_asset_id: string;
  cloudinary_public_id: string;
  secure_url: string;
  version: number;
  resource_type: string;
  delivery_type: string;
};
export class CleanupIssue extends Error {}

function provider(asset: Identity) {
  const { cloud, key, secret } = cloudinaryConfig();
  const id = asset.cloudinary_asset_id;
  if (
    !/^[a-f0-9]{32}$/i.test(id) ||
    !asset.secure_url.startsWith("https://res.cloudinary.com/" + cloud + "/")
  )
    throw new Error("Unverified provider identity.");
  const base = "https://api.cloudinary.com/v1_1/" + encodeURIComponent(cloud) + "/resources";
  const headers = { Authorization: "Basic " + btoa(key + ":" + secret) };
  const read = () =>
    fetch(base + "/" + id, {
      headers,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
  return { read, base, headers, id };
}

// Only the authenticated Admin API can confirm absence. A CDN thumbnail error is
// also possible for a bad transformation, credentials, or a network outage.
export async function verifyProvider(asset: Identity) {
  const { id, read } = provider(asset);
  const before = await read();
  if (before.status === 404) {
    const body = await before.text();
    if (!body || /not found|does not exist/i.test(JSON.parse(body)?.error?.message ?? ""))
      return "missing";
  }
  if (!before.ok)
    throw new CleanupIssue("Cloudinary verification failed. Check access or retry later.");
  const found = (await before.json()) as Record<string, unknown>;
  if (
    found["asset_id"] !== id ||
    found["public_id"] !== asset.cloudinary_public_id ||
    found["version"] !== asset.version ||
    found["type"] !== asset.delivery_type ||
    found["resource_type"] !== asset.resource_type ||
    typeof found["asset_folder"] !== "string" ||
    !found["asset_folder"].startsWith("HindustanJanmat/")
  )
    throw new CleanupIssue(
      "Provider identity changed. No file removed. Reconcile the asset ID, version and folder.",
    );
  return "present";
}

export async function removeFromProvider(asset: Identity, missingOnly = false) {
  if ((await verifyProvider(asset)) === "missing") return "missing";
  if (missingOnly)
    throw new CleanupIssue("The file is present again. No Cloudinary deletion was requested.");
  const { id, base, headers } = provider(asset);
  const params = new URLSearchParams({ "asset_ids[]": id, invalidate: "true" });
  const response = await fetch(base + "?" + params, {
    method: "DELETE",
    redirect: "error",
    headers,
    signal: AbortSignal.timeout(8000),
  });
  if ((!response.ok && response.status !== 404) || (await verifyProvider(asset)) !== "missing")
    throw new CleanupIssue(
      "Cleanup incomplete. Cloudinary removal is unconfirmed. Retry under Incomplete deletions.",
    );
  return "removed";
}

async function removedAlready(db: NewsClient, id: string) {
  const check = await db.from("media_assets").select("id").eq("id", id).maybeSingle();
  return !check.error && !check.data;
}

/** A failed provider operation stays locked and visible in the admin retry queue. */
export async function removeFile(db: NewsClient, actor: string, id: string, missingOnly = false) {
  const { data: assetId, error } = await control(db, "hj_claim_media", { _actor: actor, _id: id });
  if (error) {
    if (error.code === "P0001" && (await removedAlready(db, id))) return "absent";
    if (error.code === "42501")
      throw new CleanupIssue("Administrator access is required. Sign in again.");
    if (error.code === "PGRST202" || error.code === "42883")
      throw new CleanupIssue(
        "The database cleanup function is unavailable. Check the newsroom controls release.",
      );
    throw new CleanupIssue(
      "Could not lock the media record. Refresh the library and check permissions.",
    );
  }
  if (!assetId)
    throw new CleanupIssue(
      "Protected by references in a story, revision, profile, site branding or mail attachment. Restore a missing original from backup or review its usage.",
    );
  const { data: asset, error: lookup } = await db
    .from("media_assets")
    .select(
      "cloudinary_asset_id,cloudinary_public_id,secure_url,version,resource_type,delivery_type",
    )
    .eq("id", id)
    .eq("status", "deleting")
    .maybeSingle();
  if (!lookup && !asset && (await removedAlready(db, id))) return "absent";
  if (lookup || !asset || asset.cloudinary_asset_id !== assetId)
    throw new Error("The media record changed.");
  try {
    const resultAtProvider = await removeFromProvider(asset, missingOnly);
    const result = await control(db, "hj_finish_media", {
      _actor: actor,
      _id: id,
      _asset_id: assetId,
    });
    if (result.error && (await removedAlready(db, id))) return "absent";
    if (result.error)
      throw new CleanupIssue(
        "Cloudinary file absent. Database cleanup incomplete. Retry under Incomplete deletions.",
      );
    return resultAtProvider;
  } catch (error) {
    if (error instanceof CleanupIssue) throw error;
    console.warn("Media cleanup awaiting verification", id);
    throw new CleanupIssue("Cleanup incomplete. Retry under Incomplete deletions.");
  }
}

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
export async function removeFromProvider(asset: Identity) {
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
    fetch(base + "/" + id, { headers, cache: "no-store", signal: AbortSignal.timeout(6000) });
  const before = await read();
  // A retry can occur after provider confirmation and before the database commit.
  if (before.status === 404) return;
  if (!before.ok) throw new Error("Cloudinary verification failed.");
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
    throw new Error("Provider identity changed. No file removed.");
  const params = new URLSearchParams({ "asset_ids[]": id, invalidate: "true" });
  const response = await fetch(base + "?" + params, {
    method: "DELETE",
    headers,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || (await read()).status !== 404)
    throw new Error("Cloudinary deletion could not be confirmed.");
}

/** A failed provider operation stays locked and visible in the admin retry queue. */
export async function removeFile(db: NewsClient, actor: string, id: string) {
  const { data: assetId, error } = await control(db, "hj_claim_media", { _actor: actor, _id: id });
  if (error || !assetId)
    throw new Error("Check permissions and references, including article revisions.");
  const { data: asset, error: lookup } = await db
    .from("media_assets")
    .select(
      "cloudinary_asset_id,cloudinary_public_id,secure_url,version,resource_type,delivery_type",
    )
    .eq("id", id)
    .eq("status", "deleting")
    .maybeSingle();
  if (lookup || !asset || asset.cloudinary_asset_id !== assetId)
    throw new Error("The media record changed.");
  try {
    await removeFromProvider(asset);
    const result = await control(db, "hj_finish_media", {
      _actor: actor,
      _id: id,
      _asset_id: assetId,
    });
    if (result.error) throw new Error("Database confirmation failed.");
  } catch {
    console.warn("Media cleanup awaiting verification", id);
    throw new Error("Cleanup incomplete. Retry in Media library.");
  }
}

import { cloudinaryConfig } from "./cloudinary.server";
import { control, type NewsClient } from "./control.server";

export type Identity = {
  cloudinary_asset_id: string;
  cloudinary_public_id: string;
  secure_url: string;
  version: number;
  resource_type: string;
  delivery_type: string;
};
export class CleanupIssue extends Error {}

export function provider(asset: Identity, deadline?: AbortSignal) {
  const { cloud, key, secret } = cloudinaryConfig();
  const id = asset.cloudinary_asset_id;
  if (
    !/^[a-f0-9]{32}$/i.test(id) ||
    !asset.secure_url.startsWith("https://res.cloudinary.com/" + cloud + "/")
  )
    throw new Error("Unverified provider identity.");
  const base = "https://api.cloudinary.com/v1_1/" + encodeURIComponent(cloud) + "/resources";
  const headers = { Authorization: "Basic " + btoa(key + ":" + secret) };
  const get = (path: string) =>
    fetch(base + "/" + path, {
      headers,
      redirect: "error",
      cache: "no-store",
      signal: deadline
        ? AbortSignal.any([deadline, AbortSignal.timeout(6000)])
        : AbortSignal.timeout(6000),
    });
  const read = () => get(id);
  const byPublicId = () =>
    get(
      [asset.resource_type, asset.delivery_type, asset.cloudinary_public_id]
        .map(encodeURIComponent)
        .join("/") + "?context=true",
    );
  return { read, byPublicId, base, headers, id };
}

// Only the authenticated Admin API can confirm absence. A CDN thumbnail error is
// also possible for a bad transformation, credentials, or a network outage.
export function sameIdentity(asset: Identity, found: Record<string, unknown>) {
  return (
    found["asset_id"] === asset.cloudinary_asset_id &&
    found["public_id"] === asset.cloudinary_public_id &&
    found["version"] === asset.version &&
    found["type"] === asset.delivery_type &&
    found["resource_type"] === asset.resource_type &&
    typeof found["asset_folder"] === "string" &&
    /^(?:HindustanJanmat|hindustan-janmat)\//.test(found["asset_folder"])
  );
}

export async function providerResponse(
  response: Response,
  allowEmpty = false,
): Promise<Record<string, unknown> | null> {
  if (response.status === 404) {
    const body = await response.text();
    if (
      (!body && allowEmpty) ||
      /(?:resource|asset|image|video|public id)[^\n]*(?:not found|does not exist)/i.test(
        (body ? JSON.parse(body)?.error?.message : "") ?? "",
      )
    )
      return null;
  }
  if (!response.ok)
    throw new CleanupIssue("Cloudinary verification failed. Check access or retry later.");
  const found = await response.json();
  if (!found || typeof found !== "object" || Array.isArray(found))
    throw new CleanupIssue("Cloudinary returned an invalid response.");
  return found;
}
export async function verifyProvider(asset: Identity, allowEmpty = false) {
  const found = await providerResponse(await provider(asset).read(), allowEmpty);
  if (!found) return "missing";
  if (!sameIdentity(asset, found))
    throw new CleanupIssue(
      "Provider identity changed. No file removed. Reconcile the asset ID, version and folder.",
    );
  return "present";
}

export async function removeFromProvider(asset: Identity, missingOnly = false) {
  if ((await verifyProvider(asset, !missingOnly)) === "missing") return "missing";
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
  if (
    (!response.ok && response.status !== 404) ||
    (await verifyProvider(asset, true)) !== "missing"
  )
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
export async function removeFile(
  db: NewsClient,
  actor: string,
  id: string,
  missingOnly = false,
  expectedVersion?: number,
) {
  let claimed: Awaited<ReturnType<typeof control>> | undefined;
  let confirmedMissing: Identity | undefined;
  if (missingOnly || expectedVersion !== undefined) {
    const current = await db
      .from("media_assets")
      .select(
        "cloudinary_asset_id,cloudinary_public_id,secure_url,version,resource_type,delivery_type,status",
      )
      .eq("id", id)
      .maybeSingle();
    if (current.error)
      throw new CleanupIssue("Unable to read the media record. Refresh and retry.");
    if (!current.data) return "absent";
    const row = current.data;
    if (
      row.status !== "ready" ||
      (expectedVersion !== undefined && expectedVersion !== row.version)
    )
      throw new CleanupIssue("This file changed. Refresh the library before confirming again.");
    if (missingOnly) {
      try {
        if (
          (await verifyProvider(row)) !== "missing" ||
          (await providerResponse(await provider(row).byPublicId()))
        )
          throw new CleanupIssue("The file or public ID is present again. Nothing removed.");
        confirmedMissing = row;
      } catch (error) {
        if (error instanceof CleanupIssue) throw error;
        throw new CleanupIssue("Absence could not be confirmed. No record removed.");
      }
    }
    const attempt = await control(db, "hj_media_removal", {
      _actor: actor,
      _id: id,
      _version: row.version,
      _missing: missingOnly,
      _asset_id: row.cloudinary_asset_id,
    });
    // Older workspaces retain the original two-phase, reference-checked procedure.
    if (!["PGRST202", "42883"].includes(attempt.error?.code ?? "")) {
      if (!attempt.error && attempt.data === row.cloudinary_asset_id && missingOnly)
        return "missing";
      if (attempt.error?.code === "HJ412" && (await removedAlready(db, id))) return "absent";
      claimed = attempt;
    }
  }
  const { data: assetId, error } =
    claimed ?? (await control(db, "hj_claim_media", { _actor: actor, _id: id }));
  if (error) {
    if (error.code === "P0001" && (await removedAlready(db, id))) return "absent";
    if (error.code === "HJ423")
      throw new CleanupIssue("Image replacement is in progress. Wait for it to finish.");
    if (error.code === "HJ412")
      throw new CleanupIssue("This file changed. Refresh before removing it.");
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
  if (
    lookup ||
    !asset ||
    asset.cloudinary_asset_id !== assetId ||
    (expectedVersion !== undefined && asset.version !== expectedVersion)
  )
    throw new Error("The media record changed.");
  try {
    // On the legacy two-phase path, reuse the two fresh absence checks only
    // for this exact locked target. Never fall through to a provider DELETE.
    if (
      confirmedMissing &&
      (confirmedMissing.cloudinary_asset_id !== asset.cloudinary_asset_id ||
        confirmedMissing.cloudinary_public_id !== asset.cloudinary_public_id ||
        confirmedMissing.delivery_type !== asset.delivery_type ||
        confirmedMissing.resource_type !== asset.resource_type ||
        confirmedMissing.secure_url !== asset.secure_url ||
        confirmedMissing.version !== asset.version)
    )
      throw new CleanupIssue("The media identity changed. No record removed.");
    const resultAtProvider = confirmedMissing
      ? ("missing" as const)
      : await removeFromProvider(asset, missingOnly);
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

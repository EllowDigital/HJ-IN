import { z } from "zod";
import {
  cloudinaryConfig,
  cloudinarySignature,
  mediaDeliveryUrl,
  verifyUploadPreset,
} from "./cloudinary.server";
import {
  CleanupIssue,
  provider,
  providerResponse,
  sameIdentity,
  type Identity,
} from "./cleanup.server";
import { control, type NewsClient } from "./control.server";
import { mediaDigest, replacementLimit, replacementMime, uploadPresets } from "./media";
import { mediaLimits } from "./permissions";

type Target = Identity & { folder: string; format: string };
type Input = { id: string; version: number; mode: "replace" | "restore" | "resume"; file: File };
const receipt = z.object({
  asset_id: z.string().regex(/^[0-9a-f]{32}$/),
  public_id: z.string(),
  asset_folder: z.string(),
  version: z.number().int().positive().safe(),
  bytes: z.number().int().positive().max(mediaLimits.image),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  type: z.enum(["authenticated", "upload"]),
  resource_type: z.literal("image"),
  secure_url: z.string().url(),
  format: z.enum(["jpg", "jpeg", "png", "avif", "webp"]),
});
const latest = z.object({ token: z.string().uuid(), restore: z.boolean(), resumed: z.boolean() });
const interrupted =
  "Image synchronization is unfinished. Run Verify All Media, then resume with the same file after 90 seconds.";
const changed = "The image identity changed. Refresh and verify the library before trying again.";

async function validateFile(file: File) {
  if (!replacementMime.includes(file.type) || !file.size || file.size > replacementLimit)
    throw new CleanupIssue("Choose a JPEG, PNG, WebP or AVIF image up to 4 MB.");
  const bytes = new Uint8Array(await file.slice(0, 48).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  const expected = header.startsWith("\xff\xd8\xff")
    ? "image/jpeg"
    : header.startsWith("\x89PNG\r\n\x1a\n")
      ? "image/png"
      : /^RIFF[\s\S]{4}WEBP/.test(header)
        ? "image/webp"
        : header.slice(4, 8) === "ftyp" && /avif|avis/.test(header.slice(8))
          ? "image/avif"
          : "";
  if (file.type !== expected) throw new CleanupIssue("The contents do not match the image format.");
}

function customFields(current: Record<string, unknown> | null) {
  return (
    z
      .object({ custom: z.record(z.string(), z.string()).optional() })
      .optional()
      .parse(current?.["context"] ?? undefined)?.custom ?? {}
  );
}
function replacementContext(fields: Record<string, string>, token: string) {
  const escape = (value: string) => value.replace(/[\\|=]/g, "\\$&");
  return Object.entries({ ...fields, hj_image_change: token })
    .map(([key, value]) => escape(key) + "=" + escape(value))
    .join("|");
}

export async function validatedReceipt(target: Target, raw: unknown, restore: boolean) {
  const next = receipt.parse(raw);
  if (
    next.public_id !== target.cloudinary_public_id ||
    next.asset_folder !== target.folder ||
    next.type !== target.delivery_type ||
    (!restore && next.asset_id !== target.cloudinary_asset_id) ||
    next.version <= target.version ||
    next.format.replace("jpeg", "jpg") !== target.format.replace("jpeg", "jpg")
  )
    throw new CleanupIssue(changed);
  await mediaDeliveryUrl(next);
  const path = decodeURIComponent(new URL(next.secure_url).pathname);
  if (
    !path.endsWith("/v" + next.version + "/" + next.public_id + "." + next.format) ||
    !path.startsWith("/" + cloudinaryConfig().cloud + "/image/" + next.type + "/")
  )
    throw new CleanupIssue(changed);
  return next;
}

// An overwrite signature must never reach the browser. Public ID, destination,
// output format and the overwrite decision are all derived from trusted state.
async function signedBody(
  row: Target,
  file: File,
  token: string,
  restore: boolean,
  fields: Record<string, string>,
) {
  const config = cloudinaryConfig();
  const values = {
    type: row.delivery_type,
    public_id: row.cloudinary_public_id,
    asset_folder: row.folder,
    format: row.format.replace("jpeg", "jpg"),
    overwrite: !restore,
    invalidate: true,
    upload_preset: uploadPresets.image,
    allowed_formats: "jpg,jpeg,png,webp,avif",
    context: replacementContext(fields, token),
    timestamp: Math.floor(Date.now() / 1000),
  };
  const form = new FormData();
  for (const [k, v] of Object.entries(values)) form.set(k, String(v));
  form.set("api_key", config.key);
  form.set("signature", await cloudinarySignature(values, config.secret));
  form.set("signature_algorithm", "sha256");
  form.set("file", file, "image." + file.type.split("/")[1]);
  return form;
}

export async function replaceImage(db: NewsClient, actor: string, input: Input) {
  await validateFile(input.file);
  const { data: row, error } = await db
    .from("media_assets")
    .select(
      "cloudinary_asset_id,cloudinary_public_id,delivery_type,resource_type,version,format,secure_url,folder",
    )
    .eq("id", input.id)
    .eq("status", "ready")
    .eq("resource_type", "image")
    .eq("version", input.version)
    .maybeSingle();
  if (
    error ||
    !row ||
    row.resource_type !== "image" ||
    !["upload", "authenticated"].includes(row.delivery_type) ||
    !/^(jpg|jpeg|webp|avif|png)$/.test(row.format) ||
    !/^(HindustanJanmat|hindustan-janmat)\/[a-zA-Z0-9/_-]+$/.test(row.folder) ||
    !/^[a-zA-Z0-9/_-]+$/.test(row.cloudinary_public_id)
  )
    throw new CleanupIssue(changed);
  const target = provider(row);
  await mediaDeliveryUrl(row);
  const args = {
    _actor: actor,
    _id: input.id,
    _version: input.version,
    _hash: await mediaDigest(input.file),
    _restore: input.mode === "restore",
    _token: crypto.randomUUID() as string,
  };
  const start = await control(db, "hj_image_change", {
    ...args,
    _action: input.mode === "resume" ? "resume" : "reserve",
    _asset: null,
  });
  if (start.error) {
    const reasons: Record<string, string> = {
      HJ409: "This image is already in the library or being uploaded.",
      HJ412: changed,
      HJ423: "An image change is pending. Wait 90 seconds and resume with the same file.",
      PGRST202: "Image replacement requires the managed media update. No upload was made.",
      "42501": "An active administrator account is required.",
    };
    throw new CleanupIssue(
      reasons[start.error.code] ?? "Could not reserve this image. Refresh and try again.",
    );
  }
  const job = latest.parse(start.data);
  args._token = job.token;
  args._restore = job.restore;
  let uncertain = job.resumed;
  try {
    const current = await providerResponse(await target.byPublicId());
    const fields = customFields(current);
    let verified;
    if (job.resumed && fields["hj_image_change"] === job.token) {
      // A prior response or database commit was lost. Never send those bytes twice.
      verified = await validatedReceipt(row, current, job.restore);
    } else {
      if (job.restore) {
        if (current || (await providerResponse(await target.read())))
          throw new CleanupIssue(
            "The original or its public ID is present again. Nothing overwritten.",
          );
      } else if (
        !current ||
        !sameIdentity(row, current) ||
        current["asset_folder"] !== row.folder
      ) {
        throw new CleanupIssue(changed);
      }
      uncertain = false;
      await verifyUploadPreset("image");
      const body = await signedBody(row, input.file, job.token, job.restore, fields);
      const url =
        "https://api.cloudinary.com/v1_1/" +
        encodeURIComponent(cloudinaryConfig().cloud) +
        "/image/upload";
      uncertain = true;
      const response = await fetch(url, {
        method: "POST",
        body,
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        if ([400, 401, 403, 413, 415, 420, 429].includes(response.status)) uncertain = false;
        throw new CleanupIssue(
          "Cloudinary rejected the image. Check the file, preset and permissions.",
        );
      }
      const uploaded = await response.json();
      if (uploaded.existing === true) {
        uncertain = false;
        throw new CleanupIssue("The public ID is already occupied. Nothing overwritten.");
      }
      const saved = await providerResponse(await target.byPublicId());
      verified = await validatedReceipt(row, saved, job.restore);
      if (
        uploaded.asset_id !== verified.asset_id ||
        uploaded.version !== verified.version ||
        uploaded.public_id !== verified.public_id ||
        customFields(saved)["hj_image_change"] !== job.token
      )
        throw new CleanupIssue(changed);
    }
    const done = await control(db, "hj_image_change", {
      ...args,
      _action: "commit",
      _asset: verified,
    });
    if (done.error || done.data !== job.token) throw new CleanupIssue(interrupted);
    return verified.version;
  } catch (error) {
    if (uncertain) throw new CleanupIssue(interrupted);
    const release = await control(db, "hj_image_change", {
      ...args,
      _action: "release",
      _asset: null,
    });
    if (release.error) throw new CleanupIssue(interrupted);
    if (error instanceof CleanupIssue) throw error;
    throw new CleanupIssue(
      "Could not verify the original or the signed image preset. No upload was made.",
    );
  }
}

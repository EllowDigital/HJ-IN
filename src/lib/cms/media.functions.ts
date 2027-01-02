import { uploadDestination } from "./media-folder";
import { mediaStem } from "./slug";
import { placeKey } from "@/data/locations";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import {
  cloudinaryConfig,
  cloudinarySignature,
  providerAsset,
  verifyUploadPreset,
  mediaDeliveryUrl,
} from "./cloudinary.server";
import { removeFile, CleanupIssue } from "./cleanup.server";
import {
  scanMedia,
  forgetVerification,
  loadMediaInventory,
  revisionLinks,
} from "./media-verification.server";
import { canAdminister, isReviewer, validateMedia } from "./permissions";
import { uploadPresets } from "./media";
import { setResponseHeader } from "@tanstack/react-start/server";
import type { Json } from "@/integrations/supabase/types";

export const authorizeUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      type: z.enum(["image", "video"]),
      original: z
        .string()
        .trim()
        .min(1)
        .max(255)
        .refine((n) => !n.includes("/") && !n.includes("\\")),
      hash: z.string().regex(/^[a-f0-9]{64}$/),
      title: z.string().max(500),
      number: z.number().int().positive().optional(),
      kind: z.enum(["body", "cover", "social", "media", "video"]),
      bytes: z.number().int().positive(),
      purpose: z.enum([
        "articles/images",
        "articles/videos",
        "authors",
        "galleries",
        "thumbnails",
        "branding",
      ]),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireStaff(context.supabase, context.userId);
    if (
      !validateMedia(data.type, data.bytes) ||
      (data.type === "video" && data.purpose !== "articles/videos")
    )
      throw new Error("Choose an allowed media type and size.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existing, error: checkError } = await context.supabase
      .from("media_catalog")
      .select("media_id,filename,media_assets!inner(status)")
      .eq("content_hash", data.hash)
      .eq("media_assets.status", "ready")
      .limit(1)
      .maybeSingle();
    if (checkError) throw new Error("Unable to check the file.");
    if (existing) throw new Error("File already uploaded. Look for " + existing.filename);
    // A duplicate or a failed catalog read does not need a Cloudinary request.
    const config = cloudinaryConfig();
    await verifyUploadPreset(data.type);
    const id = crypto.randomUUID();
    const { data: serial, error: serialError } = await supabaseAdmin.rpc("next_upload_serial");
    if (serialError || !serial) throw new Error("Could not assign a filename.");
    const destination = uploadDestination(mediaStem(data.title, data.number, data.kind, serial));
    const { error } = await supabaseAdmin.from("media_upload_requests").insert({
      id,
      requested_by: context.userId,
      original_name: data.original,
      content_hash: data.hash,
      expected_public_id: destination.public_id,
      resource_type: data.type,
      folder: destination.asset_folder,
      expires_at: new Date(Date.now() + 3600000).toISOString(),
    });
    let requestId: string = id;
    if (error?.code === "HJ409") {
      // An interrupted transfer may still have a live, non-overwriting reservation.
      // Only its uploader may resume that exact destination.
      const retry = await supabaseAdmin
        .from("media_upload_requests")
        .select("id,expected_public_id,folder")
        .eq("requested_by", context.userId)
        .eq("content_hash", data.hash)
        .eq("resource_type", data.type)
        .is("media_asset_id", null)
        .gt("expires_at", new Date().toISOString())
        .limit(1)
        .maybeSingle();
      if (retry.error || !retry.data)
        throw new Error(
          "File already uploaded or being transferred. Check the library before retrying.",
        );
      requestId = retry.data.id;
      destination.public_id = retry.data.expected_public_id;
      destination.asset_folder = retry.data.folder;
    } else if (error) throw new Error("Upload authorization could not be saved.");
    const params = {
      ...destination,
      type: "authenticated",
      overwrite: false,
      upload_preset: uploadPresets[data.type],
      allowed_formats: data.type === "image" ? "jpg,jpeg,png,webp,avif" : "mp4,webm,mov",
    };
    return {
      requestId,
      cloud: config.cloud,
      apiKey: config.key,
      type: data.type,
      params,
      signature: await cloudinarySignature(params, config.secret),
    };
  });
export const finalizeUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ requestId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await requireStaff(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: request } = await supabaseAdmin
      .from("media_upload_requests")
      .select("*")
      .eq("id", data.requestId)
      .eq("requested_by", context.userId)
      .maybeSingle();
    if (!request) throw new Error("Upload authorization not found.");
    if (request.media_asset_id) return { id: request.media_asset_id };
    if (new Date(request.expires_at).getTime() < Date.now())
      throw new Error("Upload authorization expired.");
    if (request.resource_type !== "image" && request.resource_type !== "video")
      throw new Error("Unsupported media type.");
    const asset = await providerAsset(request.expected_public_id, request.resource_type);
    if (request.folder !== asset.asset_folder) {
      const { error: folderError } = await supabaseAdmin
        .from("media_upload_requests")
        .update({ folder: asset.asset_folder })
        .eq("id", request.id)
        .is("media_asset_id", null);
      if (folderError)
        throw new Error("Could not record the verified upload folder. Retry finalization.");
    }
    const { data: id, error } = await supabaseAdmin.rpc("finalize_news_upload", {
      _request: request.id,
      _actor: context.userId,
      _asset: asset as unknown as Json,
    });
    if (error || !id) throw new Error("Media metadata could not be finalized.");
    return { id, version: asset.version };
  });
export const mediaPreview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await requireStaff(context.supabase, context.userId);
    const { data: asset } = await context.supabase
      .from("media_assets")
      .select("*")
      .eq("id", data.id)
      .eq("status", "ready")
      .maybeSingle();
    if (!asset) throw new Error("Media unavailable.");
    setResponseHeader("Cache-Control", "no-store");
    return { url: await mediaDeliveryUrl(asset) };
  });

const assetSchema = z.object({
  id: z.string().uuid(),
  secure_url: z.string(),
  resource_type: z.enum(["image", "video"]),
  bytes: z.number(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  format: z.string(),
  created_at: z.string(),
  uploaded_by: z.string().nullable(),
  alt_text_hi: z.string().nullable(),
  caption_hi: z.string().nullable(),
  credit: z.string().nullable(),
  title: z.string(),
  filename: z.string(),
  original_name: z.string().nullable(),
  stories: z.array(z.object({ number: z.number(), title: z.string() })),
  inUse: z.boolean(),
  retention: z.string().nullable().optional(),
});
export const listMedia = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      page: z.number().int().min(0).max(10000),
      q: z.string().max(120),
      type: z.enum(["all", "image", "video"]),
      article: z.string().max(15).regex(/^\d*$/).optional(),
      category: z.union([z.literal(""), z.string().uuid()]).optional(),
      location: z.string().max(80).optional(),
      uploader: z.union([z.literal(""), z.string().uuid()]).optional(),
      date: z.union([z.literal(""), z.string().date()]).optional(),
      min: z.number().nonnegative().int().optional(),
      max: z.number().nonnegative().int().optional(),
      used: z.enum(["", "true", "false"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const role = await requireStaff(context.supabase, context.userId);
    setResponseHeader("Cache-Control", "no-store");
    const { data: result, error } = await context.supabase.rpc("search_hindi_media", {
      _filters: {
        ...data,
        location: placeKey(data.location ?? ""),
        q: data.q.trim().replace(/^#(?=\d)/, ""),
      },
    });
    if (error) throw new Error("Could not load media.");
    const { rows, count } = z
      .object({ count: z.number(), rows: z.array(assetSchema) })
      .parse(result);
    return {
      count,
      canDelete: canAdminister(role),
      rows: await Promise.all(
        rows.map(async ({ secure_url, ...asset }) => ({
          ...asset,
          version: Number(/\/v(\d+)\//.exec(secure_url)?.[1] ?? 0),
          editable: isReviewer(role) || asset.uploaded_by === context.userId,
          url: await mediaDeliveryUrl(
            { secure_url, resource_type: asset.resource_type },
            480,
          ).catch(() => ""),
        })),
      ),
    };
  });
export const mediaFilters = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const role = await requireStaff(context.supabase, context.userId);
    const cats = await context.supabase
      .from("categories")
      .select("id,name_hi")
      .order("display_order")
      .limit(1000);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: roles, error: roleError } = await supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .limit(500);
    if (roleError) throw new Error("Team unavailable.");
    const staff = await supabaseAdmin
      .from("profiles")
      .select("id,full_name")
      .in(
        "id",
        roles.map((r) => r.user_id),
      )
      .eq("is_active", true)
      .limit(500);
    if (cats.error || staff.error) throw new Error("Filters unavailable.");
    return {
      categories: cats.data,
      uploaders: staff.data.map((u) => ({
        id: u.id,
        name: u.id === context.userId ? "My files" : u.full_name || "User " + u.id.slice(0, 6),
      })),
      role,
    };
  });
export const updateMediaMetadata = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: z.string().uuid(),
      title: z.string().trim().max(300),
      filename: z
        .string()
        .max(255)
        .regex(/^[a-z0-9][a-z0-9-]*[.][a-z0-9]+$/),
      alt_text_hi: z.string().max(500),
      caption_hi: z.string().max(2000),
      credit: z.string().max(500),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireStaff(context.supabase, context.userId);
    const { error } = await context.supabase.rpc("edit_media_details", {
      _id: data.id,
      _filename: data.filename,
      _title: data.title,
      _alt: data.alt_text_hi,
      _caption: data.caption_hi,
      _credit: data.credit,
    });
    if (error) throw new Error("Check the filename, file type and editing permissions.");
    return { ok: true };
  });

export const pendingMedia = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireStaff(context.supabase, context.userId, true);
    setResponseHeader("Cache-Control", "private, no-store");
    const { data, error } = await context.supabase
      .from("media_assets")
      .select("id,status,cloudinary_public_id,format")
      .in("status", ["deleting", "deleted"])
      .order("status", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) throw new Error("Unable to check incomplete deletions.");
    // Deleted entries retained solely for revision history are complete.
    // Keep the interrupted queue for real retries, including legacy orphans.
    const history = await revisionLinks(
      context.supabase,
      data.filter((row) => row.status === "deleted").map((row) => row.id),
    );
    if ([...history.values()].includes("unknown"))
      throw new Error("Unable to check deletion history.");
    return data
      .filter((row) => !history.get(row.id))
      .map((row) => ({
        id: row.id,
        legacy: row.status === "deleted",
        name: row.cloudinary_public_id.split("/").pop() + "." + row.format,
      }));
  });
export const mediaInventory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ after: z.string().uuid().nullable() }))
  .handler(async ({ context, data }) => {
    const role = await requireStaff(context.supabase, context.userId);
    setResponseHeader("Cache-Control", "private, no-store");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return loadMediaInventory(
      {
        db: context.supabase,
        service: supabaseAdmin,
        actor: context.userId,
        admin: canAdminister(role),
      },
      data.after,
    );
  });
export const verifyMediaBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      files: z
        .array(z.object({ id: z.string().uuid(), version: z.number().int().positive().safe() }))
        .min(1)
        .max(10),
      force: z.boolean(),
    }),
  )
  .handler(async ({ context, data }) => {
    const role = await requireStaff(context.supabase, context.userId, data.force);
    setResponseHeader("Cache-Control", "private, no-store");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return scanMedia(
      {
        db: context.supabase,
        service: supabaseAdmin,
        actor: context.userId,
        admin: canAdminister(role),
      },
      data.files,
      data.force,
    );
  });

export const replaceMediaImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((form: FormData) => {
    if (!(form instanceof FormData)) throw new Error("An image file is required.");
    return z
      .object({
        id: z.string().uuid(),
        version: z.coerce.number().int().positive().safe(),
        mode: z.enum(["replace", "restore", "resume"]),
        confirmed: z.literal("yes"),
        file: z.instanceof(File),
      })
      .parse(Object.fromEntries(form));
  })
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId, true);
    setResponseHeader("Cache-Control", "private, no-store");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { replaceImage } = await import("./media-replacement.server");
    try {
      const version = await replaceImage(supabaseAdmin, context.userId, data);
      return { ok: true as const, version };
    } catch (error) {
      return {
        ok: false as const,
        message:
          error instanceof CleanupIssue
            ? error.message
            : "Could not confirm replacement. Verify the file before trying again.",
      };
    } finally {
      forgetVerification(data.id);
    }
  });

export const deleteMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: z.string().uuid(),
      confirmed: z.literal(true),
      missingOnly: z.boolean().optional(),
      version: z.number().int().positive().safe().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId, true);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    setResponseHeader("Cache-Control", "private, no-store");
    try {
      const result = await removeFile(
        supabaseAdmin,
        context.userId,
        data.id,
        data.missingOnly,
        data.version,
      );
      forgetVerification(data.id);
      return { ok: true as const, result };
    } catch (error) {
      return {
        ok: false as const,
        message:
          error instanceof CleanupIssue
            ? error.message
            : "Media removal could not be verified. Refresh the library and check incomplete deletions.",
      };
    }
  });

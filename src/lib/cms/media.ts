export const uploadPresets = {
  image: "hj_signed_images_v1",
  video: "hj_signed_videos_v1",
} as const;
export function uploadGuard(type: "image" | "video") {
  return type === "image"
    ? "if (resource_info.bytes > 10485760) { upload_options.allowed_formats = ['hj_rejected']; }"
    : "if (resource_info.bytes > 52428800 || !resource_info.duration || resource_info.duration > 120) { upload_options.allowed_formats = ['hj_rejected']; }";
}
export type MediaChoice = {
  id: string;
  url: string;
  resource_type: string;
  alt_text_hi: string | null;
  caption_hi: string | null;
  credit: string | null;
};

export type UploadContext = {
  title: string;
  number?: number | undefined;
  kind: "cover" | "body" | "video" | "social" | "media";
};

export const mediaRightsFields = {
  credit: "Credit",
  source: "Source",
  rights: "Copyright or licence",
} as const;
type MediaRights = Record<keyof typeof mediaRightsFields, string>;
// Store the attribution as readable text in the existing public credit column.
export function mediaRightsLine(fields: MediaRights) {
  return [
    fields.credit.trim(),
    fields.source.trim() && "Source · " + fields.source.trim(),
    fields.rights.trim() && "© " + fields.rights.trim(),
  ]
    .filter(Boolean)
    .join("\n");
}
export function readMediaRights(value: string | null): MediaRights {
  const original = value ?? "";
  const rows = original.split("\n");
  const fields = { credit: "", source: "", rights: "" };
  if (rows.at(-1)?.startsWith("© ")) fields.rights = rows.pop()!.slice(2);
  if (rows.at(-1)?.startsWith("Source · ")) fields.source = rows.pop()!.slice(9);
  fields.credit = rows.join("\n");
  return mediaRightsLine(fields) === original
    ? fields
    : { credit: original, source: "", rights: "" };
}

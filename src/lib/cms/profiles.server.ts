import type { NewsClient } from "./control.server";
import { mediaDeliveryUrl } from "./cloudinary.server";

export const profileColumns =
  "id,full_name,email,is_active,avatar_media_id,updated_at,designation,contact_phone,staff_location,biography,suspended_at";
export type StaffProfile = {
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  avatar_media_id: string | null;
  updated_at: string;
  designation: string;
  contact_phone: string;
  staff_location: string;
  biography: string;
  suspended_at: string | null;
};
export async function withPhotos<T extends { avatar_media_id: string | null }>(
  db: NewsClient,
  rows: T[],
) {
  const ids = Array.from(
    new Set(rows.flatMap((p) => (p.avatar_media_id ? [p.avatar_media_id] : []))),
  );
  const photos = new Map<string, string>();
  if (ids.length) {
    const assets = await db
      .from("media_assets")
      .select("id,secure_url,resource_type")
      .in("id", ids)
      .eq("resource_type", "image")
      .eq("status", "ready");
    await Promise.all(
      (assets.data ?? []).map(async (asset) => {
        const url = await mediaDeliveryUrl(asset, 160).catch(() => null);
        if (url) photos.set(asset.id, url);
      }),
    );
  }
  return rows.map((p) => ({
    ...p,
    photo: p.avatar_media_id ? (photos.get(p.avatar_media_id) ?? null) : null,
  }));
}
export async function ensureSuperAdminSlot(db: NewsClient) {
  const { count, error } = await db
    .from("user_roles")
    .select("id", { head: true, count: "exact" })
    .eq("role", "super_admin");
  if (error || count === null) throw new Error("Could not verify available Super Admin accounts.");
  if (count >= 3)
    throw new Error(
      "All three Super Admin positions are assigned. Inactive accounts count toward this limit.",
    );
}

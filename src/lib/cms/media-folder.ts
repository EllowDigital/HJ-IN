// India is the publication's calendar, irrespective of the uploader or server region.
const calendar = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "long",
});
export function mediaFolder(instant: Date) {
  const parts = calendar.formatToParts(instant);
  const month = parts.find((p) => p.type === "month")!.value;
  const year = parts.find((p) => p.type === "year")!.value;
  if (!/^\d{4}$/.test(year)) throw new Error("Invalid upload year.");
  return `HindustanJanmat/${year}/${month}`;
}

type CloudAsset = {
  asset_id: string;
  public_id: string;
  asset_folder: string;
  created_at: string;
  secure_url: string;
  version: number;
  resource_type: string;
  type: string;
  bytes: number;
  format?: string;
};

export function uploadDestination(stem: string, now = new Date()) {
  if (!/^[a-z0-9-]+$/.test(stem)) throw new Error("Invalid upload filename.");
  const asset_folder = mediaFolder(now);
  return {
    asset_folder,
    public_id: asset_folder + "/" + stem,
    timestamp: Math.floor(now.valueOf() / 1000),
  };
}

// A request may be signed before midnight and finish in the following month.
// Only change the dynamic folder. A renamed public ID would invalidate signed URLs.
export async function reconcileFolder<T extends CloudAsset>(
  original: T,
  admin: (path: string, body?: URLSearchParams) => Promise<Response>,
): Promise<T> {
  const folder = mediaFolder(new Date(original.created_at));
  if (original.asset_folder === folder) return original;
  if (!/^[a-f0-9]{32}$/i.test(original.asset_id)) throw new Error("Missing Cloudinary asset ID.");
  const path = "/resources/" + original.asset_id;
  const read = async () => {
    const response = await admin(path);
    if (!response.ok) throw new Error("Cannot read Cloudinary folder.");
    return (await response.json()) as T;
  };
  const assertIdentity = (asset: T) => {
    for (const key of [
      "asset_id",
      "public_id",
      "version",
      "resource_type",
      "type",
      "bytes",
      "format",
      "secure_url",
      "created_at",
    ] as const) {
      if (original[key] !== asset[key])
        throw new Error("Cloudinary asset changed during verification.");
    }
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (attempt) {
        const current = await read();
        assertIdentity(current);
        if (current.asset_folder === folder) return current;
      }
      const result = await admin(path, new URLSearchParams({ asset_folder: folder }));
      if (!result.ok) throw new Error("Cloudinary rejected the folder change.");
      const verified = await read();
      assertIdentity(verified);
      if (verified.asset_folder === folder) return verified;
    } catch (error) {
      if (attempt === 2 || (error instanceof Error && error.message.includes("asset changed")))
        throw error;
    }
    console.warn("Retrying Cloudinary folder verification", original.asset_id, attempt + 1);
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
  }
  throw new Error("Cloudinary folder was not verified.");
}

import card from "@/assets/press-card.jpg?inline";
import { publicDb } from "./publication.server";
import { isArticleNumber } from "@/lib/share";
import { newsroomEnabled } from "@/lib/cms/desk.server";
import { mediaDeliveryUrl } from "@/lib/cms/cloudinary.server";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const limit = 3_500_000;
const fallback = Uint8Array.from(atob(card.split(",")[1]!), (c) => c.charCodeAt(0));

async function picture(url: string) {
  const res = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(4000),
    headers: { Accept: "image/jpeg" },
  });
  if (
    !res.ok ||
    res.headers.get("content-type")?.split(";")[0] !== "image/jpeg" ||
    Number(res.headers.get("content-length")) > limit ||
    !res.body
  ) {
    await res.body?.cancel();
    return;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      return;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of chunks) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  if (
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255 &&
    bytes.at(-2) === 255 &&
    bytes.at(-1) === 217
  )
    return bytes;
  return undefined;
}

// The caller supplies only a story number. The public, sessionless query resolves
// both image identities and enforces the same release gate as the reader page.
export async function shareImage(file: string, head = false) {
  const number = /^(\d+)\.jpg$/.exec(file)?.[1];
  const absent = () => new Response(null, { status: 404, headers });
  if (!number || !isArticleNumber(number)) return absent();
  try {
    const base = publicDb()
      .from("articles")
      .select(
        "article_number,section:categories!articles_category_id_fkey!inner(is_active),social:media_assets!articles_social_media_id_fkey(secure_url,resource_type),cover:media_assets!articles_featured_media_id_fkey(secure_url,resource_type)",
      )
      .eq("section.is_active", true)
      .eq("article_number", Number(number))
      .eq("status", "published")
      .lte("published_at", new Date().toISOString());
    const { data, error } = await (
      newsroomEnabled()
        ? base.or("language.eq.hi,edition_ready.eq.true")
        : base.eq("language", "hi")
    ).maybeSingle();
    if (error) throw new Error("Public media unavailable");
    if (!data) return absent();
    const imageHeaders = { ...headers, "Content-Type": "image/jpeg" };
    if (head) return new Response(null, { headers: imageHeaders });
    const tried = new Set<string>();
    for (const asset of [data.social, data.cover]) {
      if (!asset || asset.resource_type !== "image" || tried.has(asset.secure_url)) continue;
      tried.add(asset.secure_url);
      try {
        const bytes = await picture(await mediaDeliveryUrl(asset, "social"));
        if (bytes) return new Response(bytes, { headers: imageHeaders });
      } catch {
        /* A missing asset or failed rendition must not break the remaining candidates. */
      }
    }
    if (tried.size) console.warn("No social rendition available for published story", number);
    return new Response(fallback, { headers: imageHeaders });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}

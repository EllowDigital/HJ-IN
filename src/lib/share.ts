import { absoluteSiteUrl, SITE_ORIGIN } from "./site-url";
/** Legacy number and UUID links continue to resolve after a slug change. */
const SHARE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isShareId = (value: string) => SHARE_ID.test(value) || isArticleNumber(value);
export const isArticleNumber = (value: string) => /^[1-9]\d{3,14}$/.test(value);
export function canonicalSlug(a: { slug: string; articleNumber: number }) {
  return `${a.slug}-${a.articleNumber}`;
}
export function parseNewsSlug(slug: string) {
  const id = slug.slice(slug.lastIndexOf("-") + 1);
  return slug.includes("-") && isArticleNumber(id) ? Number(id) : null;
}
export type StoryPath = { slug: string; articleNumber: number };
export const articleSharePath = (story: StoryPath | number | string) =>
  typeof story === "object" ? "/news/" + encodeURIComponent(canonicalSlug(story)) : `/n/${story}`;

export function articleCanonical(story: StoryPath & { canonical?: string | undefined }) {
  const local = absoluteSiteUrl(articleSharePath(story));
  // Respect an editor's external syndication source. A stale local override
  // must never point a story at another number, an old slug or a staff route.
  if (story.canonical) {
    try {
      const url = new URL(story.canonical);
      if (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        ![SITE_ORIGIN, "https://www.hindustanjanmat.com"].includes(url.origin)
      ) {
        url.hash = "";
        return url.href;
      }
    } catch {
      /* Ignore malformed legacy metadata. */
    }
  }
  return local;
}
export function previewUrl(number: number, updated?: string) {
  const stamp = updated ? Date.parse(updated) : NaN;
  return absoluteSiteUrl(`/share/${number}.jpg` + (Number.isFinite(stamp) ? "?v=" + stamp : ""));
}
export const sectionSharePath = (slug: string) => `/category/${encodeURIComponent(slug)}`;

export function shareTargets(url: string, title: string) {
  const u = encodeURIComponent(url);
  const text = encodeURIComponent(title.trim());
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${title.trim()} ${url}`.trim())}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
    telegram: `https://t.me/share/url?url=${u}&text=${text}`,
    x: `https://twitter.com/intent/tweet?text=${text}&url=${u}`,
  };
}

/** Permanent share links: a story keeps one address even when its headline or slug is edited. */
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
export const articleSharePath = (id: number | string) => `/n/${id}`;
export const sectionSharePath = (slug: string) => `/category/${encodeURIComponent(slug)}`;

export function shareTargets(url: string, title: string) {
  const u = encodeURIComponent(url);
  const text = encodeURIComponent(title.trim());
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${title.trim()} ${url}`.trim())}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
    telegram: `https://t.me/share/url?url=${u}&text=${text}`,
    x: `https://twitter.com/intent/tweet?text=${text}&url=${u}`,
  };
}

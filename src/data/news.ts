/** Published-news models and query helpers. No sample reporting is bundled. */
import type { CoverageLocation } from "@/lib/cms/classification";
import type { ArticleNode } from "@/lib/cms/content";

export type ArticleContent = {
  slug?: string;
  title: string;
  subtitle?: string;
  summary?: string;
  updatedAt?: string;
  excerpt: string;
  body: string[];
  structuredBody?: ArticleNode[];
};
export type Article = ArticleContent & {
  seoTitle?: string;
  seoDescription?: string;
  id: string;
  articleNumber: number;
  videoUrl?: string;
  socialImage?: string;
  slug: string;
  category: string;
  categories?: string[];
  categoryAncestors?: string[];
  coverageLevel?: string;
  coverageLocations?: CoverageLocation[];
  tags: string[];
  image: string;
  imageSmall?: string;
  imageAlt: string;
  imageCaption?: string;
  imageCredit?: string;
  author: string;
  location: string;
  publishedAt: string; // ISO
  readMins: number;
  isBreaking?: boolean;
  isFeatured?: boolean;
  isVideo?: boolean;
  videoDuration?: string;
  views: number;
};

/** Helpers only use records supplied by the publication queries. */
const sorted = (source: Article[] = []) =>
  [...source].sort((x, y) => y.publishedAt.localeCompare(x.publishedAt));
export const getLatest = (limit = 8, source?: Article[]) =>
  sorted(source)
    .filter((x) => !x.isVideo)
    .slice(0, limit);
export const getBreaking = (source?: Article[]) => sorted(source).filter((x) => x.isBreaking);
export const getFeatured = (source?: Article[]) => sorted(source).filter((x) => x.isFeatured);
export const getVideos = (source?: Article[]) => sorted(source).filter((x) => x.isVideo);
export const getTrending = (limit = 6, source?: Article[]) =>
  sorted(source)
    .filter((x) => !x.isVideo)
    .sort((x, y) => y.views - x.views)
    .slice(0, limit);
export const getByCategory = (slug: string, limit?: number, source?: Article[]) => {
  const list = sorted(source).filter(
    (x) =>
      !x.isVideo &&
      (x.category === slug || x.categories?.includes(slug) || x.categoryAncestors?.includes(slug)),
  );
  return limit ? list.slice(0, limit) : list;
};
export const getBySlug = (slug: string, source?: Article[]) =>
  sorted(source).find((x) => x.slug === slug);
export const searchArticles = (q: string, source?: Article[]) => {
  const term = q.trim().toLowerCase();
  if (!term) return [];
  return sorted(source).filter((x) =>
    [x.title, x.excerpt, x.location, x.author, x.category].some((f) =>
      f.toLowerCase().includes(term),
    ),
  );
};

const publicationDate = new Intl.DateTimeFormat("hi-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  hourCycle: "h23",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});
export function formatDate(iso: string) {
  return publicationDate.format(new Date(iso));
}

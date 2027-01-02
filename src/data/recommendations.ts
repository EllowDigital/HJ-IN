import type { Article } from "./news";

// Only accepts stories returned by the public, edition-specific publication queries.
function candidates(edition: "hi" | "en", pool: Article[], exclude: Article[]) {
  const ids = new Set(exclude.map((s) => s.id));
  const numbers = new Set(exclude.map((s) => s.articleNumber));
  return pool
    .filter((s) => {
      if ((s.language ?? "hi") !== edition || ids.has(s.id) || numbers.has(s.articleNumber))
        return false;
      ids.add(s.id);
      numbers.add(s.articleNumber);
      return true;
    })
    .sort(
      (a, b) =>
        Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || b.articleNumber - a.articleNumber,
    );
}
function mostRead(stories: Article[], limit: number) {
  return stories
    .filter((s) => s.views > 0)
    .sort((a, b) => b.views - a.views)
    .slice(0, limit);
}
export function sectionPicks(visible: Article[], edition: "hi" | "en", pool: Article[]) {
  const remaining = candidates(edition, pool, visible);
  const popular = mostRead(remaining, 5);
  return popular.length >= 3
    ? { kind: "popular" as const, stories: popular }
    : { kind: "latest" as const, stories: remaining.slice(0, 4) };
}

const categorySet = (story: Article) =>
  new Set([story.category, ...(story.categories ?? [])].filter((key) => key && key !== "latest"));

export function storyPicks(story: Article, pool: Article[]) {
  const edition = story.language ?? "hi";
  const choices = candidates(edition, pool, [story]).filter(
    (s) => s.articleNumber !== story.translation?.articleNumber,
  );
  const ordered = story.related ?? [];
  const tags = new Set(story.topics?.map((t) => t.slug));
  const sections = categorySet(story);
  const subregions = new Set(
    story.coverageLocations?.flatMap((l) => [l.city, l.district].filter(Boolean)),
  );
  // A deliberate editorial link always comes first. Shared topics outrank
  // sections. Local coverage breaks ties without treating a country as a match.
  const related = choices
    .map((item) => {
      const manual = ordered.indexOf(item.articleNumber);
      const topics = (item.topics ?? []).filter((t) => tags.has(t.slug)).length;
      const category = [...categorySet(item)].some((c) => sections.has(c));
      const parent =
        item.categoryAncestors?.some((c) => sections.has(c)) ||
        story.categoryAncestors?.includes(item.category);
      const local = item.coverageLocations?.some(
        (l) => (l.city && subregions.has(l.city)) || (l.district && subregions.has(l.district)),
      );
      const score =
        manual >= 0
          ? 10000 - manual
          : topics * 100 + (category ? 20 : parent ? 10 : 0) + (local ? 5 : 0);
      return { item, score };
    })
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((match) => match.item);
  const remaining = choices.filter((item) => !related.includes(item));
  const popular = mostRead(remaining, 5);
  const recent = remaining.filter((item) => !popular.includes(item));
  // With few matches keep one useful column, and never repeat a link to fill space.
  const latest = related.length ? [] : recent.slice(0, 4);
  return { related, latest, popular, more: recent.slice(latest.length, latest.length + 4) };
}

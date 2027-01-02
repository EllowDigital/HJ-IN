import type { Article } from "./news";
import { placeKey } from "./locations";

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

function localAreas(story: Article) {
  const key = (name: string) => placeKey(name).normalize("NFC").toLowerCase();
  return (story.coverageLocations ?? [])
    .filter((area) => area.district || area.city)
    .map(({ country, state, district, city }) => ({
      country: key(country),
      state: key(state),
      district: key(district),
      city: key(city),
    }));
}

function localMatch(areas: ReturnType<typeof localAreas>, candidate: Article) {
  if (!areas.length) return 0;
  let district = false;
  for (const other of localAreas(candidate)) {
    for (const area of areas) {
      if (area.country && other.country && area.country !== other.country) continue;
      if (area.state && other.state && area.state !== other.state) continue;
      if (area.district && other.district && area.district !== other.district) continue;
      if (area.city && area.city === other.city) return 6;
      if (area.district && area.district === other.district) district = true;
    }
  }
  return district ? 3 : 0;
}

// A popular section can fill the front page while older reports on the
// specific topic are still relevant. Only request one archive page.
export function recommendationArchive(story: Article, recent: Article[]) {
  const available = candidates(story.language ?? "hi", recent, [story]);
  const links = new Set(
    story.related?.filter(
      (number) => number !== story.articleNumber && number !== story.translation?.articleNumber,
    ),
  );
  if (links.size >= 4) return null;
  const tags = new Set(story.topics?.map((tag) => tag.slug));
  const topic = story.topics?.[0]?.slug;
  if (topic) {
    const matches = available.filter(
      (other) => !links.has(other.articleNumber) && other.topics?.some((tag) => tags.has(tag.slug)),
    );
    return matches.length + links.size < 4 ? { tag: topic } : null;
  }
  return storyPicks(story, recent).related.length < 4 ? { category: story.category } : null;
}

export function storyPicks(story: Article, pool: Article[]) {
  const edition = story.language ?? "hi";
  const choices = candidates(edition, pool, [story]).filter(
    (s) => s.articleNumber !== story.translation?.articleNumber,
  );
  const ordered = story.related ?? [];
  const tags = new Set(story.topics?.map((t) => t.slug));
  const sections = categorySet(story);
  const areas = localAreas(story);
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
      const score =
        manual >= 0
          ? 10000 - manual
          : topics * 100 + (category ? 20 : parent ? 10 : 0) + localMatch(areas, item);
      return { item, score };
    })
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((match) => match.item);
  const remaining = choices.filter((item) => !related.includes(item));
  const popular = mostRead(remaining, 5);
  const recent = remaining.filter((item) => !popular.includes(item));
  // Use a latest column when the edition has no measured readership yet.
  const latest = related.length && popular.length ? [] : recent.slice(0, 4);
  return { related, latest, popular, more: recent.slice(latest.length, latest.length + 4) };
}

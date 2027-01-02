import { expect, it } from "vitest";
import type { Article } from "@/data/news";
import { recommendationArchive, storyPicks, sectionPicks } from "@/data/recommendations";
function story(articleNumber: number, fields: Partial<Article> = {}): Article {
  return {
    articleNumber,
    id: "id" + articleNumber,
    language: "hi",
    slug: "news" + articleNumber,
    category: "local",
    title: "ख़बर " + articleNumber,
    tags: [],
    excerpt: "",
    body: [],
    image: "",
    imageAlt: "",
    author: "",
    location: "",
    readMins: 2,
    publishedAt: "2026-12-" + String(articleNumber).padStart(2, "0") + "T12:00:00Z",
    views: 0,
    ...fields,
  };
}
it("ranks editorial links, topics and section matches without repeating or mixing editions", () => {
  const topics = [{ slug: "sbi", name_hi: "SBI" }];
  const main = story(1, { topics, related: [4, 3] });
  const data = [
    main,
    story(2, { language: "en", views: 100 }),
    story(3),
    story(4, { category: "other" }),
    story(5, { category: "business", topics }),
    story(6, { categories: ["local"], category: "other" }),
    story(7, { category: "other", views: 20 }),
    story(8, { category: "other", views: 55 }),
    story(9, { category: "other" }),
    story(3, { id: "dup" }),
    story(10, { id: main.id }),
  ];
  const { related, latest, popular, more } = storyPicks(main, data);
  expect(related.map((s) => s.articleNumber)).toEqual([4, 3, 5, 6]);
  expect(popular.map((s) => s.articleNumber)).toEqual([8, 7]);
  expect(more.map((s) => s.articleNumber)).toEqual([9]);
  expect(latest).toEqual([]);
  expect(data[0]).toBe(main);
});
it("collapses empty lists and shows recent stories without inventing readership", () => {
  const main = story(1);
  expect(storyPicks(main, [main])).toEqual({ related: [], popular: [], latest: [], more: [] });
  const more = story(2, { category: "other" });
  expect(sectionPicks([main], "hi", [main, more, story(3, { language: "en" })])).toEqual({
    kind: "latest",
    stories: [more],
  });
  expect(storyPicks(main, [more]).latest).toEqual([more]);
  const match = story(3);
  expect(storyPicks(main, [match, more])).toEqual({
    related: [match],
    latest: [more],
    popular: [],
    more: [],
  });
});
it("matches a city across scripts, then its district, while respecting state and country boundaries", () => {
  const area = { country: "India", state: "Uttar Pradesh", district: "Lucknow", city: "Lucknow" };
  const main = story(1, { coverageLocations: [area] });
  const city = story(2, {
    category: "business",
    coverageLocations: [{ country: "भारत", state: "उत्तर प्रदेश", district: "लखनऊ", city: "लखनऊ" }],
  });
  const district = story(3, { category: "other", coverageLocations: [{ ...area, city: "" }] });
  const otherState = story(4, {
    category: "other",
    coverageLocations: [{ ...area, state: "Bihar" }],
  });
  const otherCountry = story(5, {
    category: "other",
    coverageLocations: [{ ...area, country: "Canada" }],
  });
  expect(storyPicks(main, [district, otherState, otherCountry, city]).related).toEqual([
    city,
    district,
  ]);
});
it("looks beyond a busy section for the story topic only when there are too few matches", () => {
  const topics = [{ slug: "sbi", name_hi: "SBI" }];
  const tagged = story(1, { topics });
  const recent = [2, 3, 4, 5].map((n) => story(n));
  expect(recommendationArchive(tagged, recent)).toEqual({ tag: "sbi" });
  expect(
    recommendationArchive(
      tagged,
      recent.map((s) => ({ ...s, topics })),
    ),
  ).toBeNull();
  expect(recommendationArchive({ ...tagged, related: [1, 2, 3, 4] }, recent)).toEqual({
    tag: "sbi",
  });
  expect(recommendationArchive({ ...tagged, related: [2, 3, 4, 5] }, recent)).toBeNull();
  expect(recommendationArchive(story(1), [])).toEqual({ category: "local" });
  expect(recommendationArchive(story(1), recent)).toBeNull();
});
it("reserves the section sidebar for other published stories", () => {
  const data = [1, 2, 3, 4, 5, 6].map((i) => story(i, { views: i }));
  const result = sectionPicks(data.slice(-2), "hi", data);
  expect(result.kind).toBe("popular");
  expect(result.stories.map((item) => item.articleNumber)).toEqual([4, 3, 2, 1]);
});

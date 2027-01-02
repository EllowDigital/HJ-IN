import { storySlug } from "./slug";

export type TermTable = "categories" | "tags";
export type Term = {
  id: string;
  name_hi: string;
  slug: string;
  is_active: boolean;
  parent_id?: string | null;
  display_order?: number;
};
export const termName = (name: string) =>
  name
    .normalize("NFC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .normalize("NFC");
export const termKey = (text: string) => termName(text).toLowerCase();
export const termSlug = (name: string) => storySlug(termName(name));
export function validateTermName(name: string) {
  const clean = termName(name);
  if (!/[ऄ-हक़-ॡ]/u.test(clean)) return "Enter a Hindi name in Devanagari.";
  if (clean.length > 200 || /[,<>]/.test(clean))
    return "Use up to 200 characters without commas or angle brackets.";
  return "";
}
export function splitTags(value: string) {
  return [
    ...new Map(
      value
        .split(/[,，\n]/)
        .map(termName)
        .filter(Boolean)
        .map((name) => [termKey(name), name]),
    ).values(),
  ];
}
export const matchingTerm = <T extends { name_hi: string }>(rows: readonly T[], name: string) => {
  const key = termKey(name);
  return rows.find((row) => termKey(row.name_hi) === key);
};
export function sortTerms<
  T extends { name_hi: string; id: string; display_order?: number; usage: number },
>(items: T[], sort: "manual" | "name" | "used") {
  const names = new Intl.Collator("hi", { numeric: true });
  return [...items].sort(
    (a, b) =>
      (sort === "manual"
        ? (a.display_order ?? 0) - (b.display_order ?? 0)
        : sort === "used"
          ? b.usage - a.usage
          : 0) ||
      (sort === "manual" ? 0 : names.compare(a.name_hi, b.name_hi)) ||
      a.id.localeCompare(b.id),
  );
}
export function editorialDay(now: Date) {
  const start = new Date(now.getTime() + 19800000).toISOString().slice(0, 10);
  return start;
}

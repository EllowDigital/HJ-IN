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
// Common newsroom terms have conventional URL spellings. Preserve the display
// name and existing slugs. Other Hindi words use the normal Roman transliteration.
const tagWords = new Map(
  Object.entries({
    एसबीआई: "sbi",
    आरबीआई: "rbi",
    यूपीआई: "upi",
    सीबीआई: "cbi",
    बीजेपी: "bjp",
    भाजपा: "bjp",
    आईसीसी: "icc",
    आईपीएल: "ipl",
    जीएसटी: "gst",
    एआई: "ai",
    ईडी: "ed",
    यूपी: "up",
    साइबर: "cyber",
    सुरक्षा: "security",
    अपराध: "crime",
    डेटा: "data",
    लीक: "leak",
    बैंक: "bank",
    बैंकिंग: "banking",
    डिजिटल: "digital",
    फ्रॉड: "fraud",
    धोखाधड़ी: "fraud",
    पुलिस: "police",
    टेक्नोलॉजी: "technology",
    तकनीक: "technology",
    इंटरनेट: "internet",
    मोबाइल: "mobile",
    राजनीति: "politics",
    चुनाव: "election",
    स्वास्थ्य: "health",
    मनोरंजन: "entertainment",
    व्यापार: "business",
    कारोबार: "business",
    मौसम: "weather",
    रोजगार: "employment",
    क्रिकेट: "cricket",
    मुंबई: "mumbai",
    भोपाल: "bhopal",
    बेंगलुरु: "bengaluru",
    कोलकाता: "kolkata",
    मध्य: "madhya",
    महाराष्ट्र: "maharashtra",
    बिहार: "bihar",
    राजस्थान: "rajasthan",
    ताजा: "latest",
    ताज़ा: "latest",
    खबर: "news",
    ख़बर: "news",
    खबरें: "news",
    ख़बरें: "news",
  }).map(([word, slug]) => [termKey(word), slug] as const),
);

export function tagSlug(name: string) {
  const words = termName(name)
    .replace(
      /(^|[^a-zA-Z0-9])((?:[A-Za-z]\.)+[A-Za-z]\.?)(?=$|[^a-zA-Z0-9])/g,
      (_, lead: string, abbr: string) => lead + abbr.replaceAll(".", ""),
    )
    .replace(/एस[. ]+बी[. ]+आई/g, "एसबीआई")
    .replace(/आर[. ]+बी[. ]+आई/g, "आरबीआई")
    .replace(/[ऀ-ॿ]+/gu, (word) => tagWords.get(word) ?? word);
  return storySlug(words);
}

export const termLanguage = (label: string) => (/[ऄ-हक़-ॡ]/u.test(label) ? "hi" : "en");

export function validateTermName(name: string, table: TermTable = "categories") {
  const clean = termName(name);
  if (table === "tags" ? !/[a-zA-Zऄ-हक़-ॡ]/u.test(clean) : !/[ऄ-हक़-ॡ]/u.test(clean))
    return table === "tags" ? "Enter a Hindi or English tag." : "Enter a Hindi name in Devanagari.";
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

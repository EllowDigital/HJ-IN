// Readable URL stems. Editors can refine proper names before publishing.
const letters: Record<string, string> = {
  अ: "a",
  आ: "a",
  इ: "i",
  ई: "ee",
  उ: "u",
  ऊ: "oo",
  ऋ: "ri",
  ए: "e",
  ऐ: "ai",
  ओ: "o",
  औ: "au",
  क: "k",
  ख: "kh",
  ग: "g",
  घ: "gh",
  ङ: "n",
  च: "ch",
  छ: "chh",
  ज: "j",
  झ: "jh",
  ञ: "n",
  ट: "t",
  ठ: "th",
  ड: "d",
  ढ: "dh",
  ण: "n",
  त: "t",
  थ: "th",
  द: "d",
  ध: "dh",
  न: "n",
  प: "p",
  फ: "ph",
  ब: "b",
  भ: "bh",
  म: "m",
  य: "y",
  र: "r",
  ल: "l",
  व: "v",
  श: "sh",
  ष: "sh",
  स: "s",
  ह: "h",
  "ा": "a",
  "ि": "i",
  "ी": "i",
  "ु": "u",
  "ू": "u",
  "ृ": "ri",
  "े": "e",
  "ै": "ai",
  "ो": "o",
  "ौ": "au",
  "ं": "n",
  "ँ": "n",
  "्": "",
  "ः": "h",
  "़": "",
};
const words: Record<string, string> = {
  लखनऊ: "lucknow",
  उत्तर: "uttar",
  प्रदेश: "pradesh",
  समाचार: "samachar",
  राष्ट्रीय: "rashtriya",
  शिक्षा: "shiksha",
  भारत: "bharat",
  दिल्ली: "delhi",
  हिन्दुस्तान: "hindustan",
  जनमत: "janmat",
  खेल: "khel",
};
export function storySlug(title: string) {
  return title
    .normalize("NFC")
    .toLowerCase()
    .replace(/[०-९]/g, (n) => String(n.charCodeAt(0) - 2406))
    .replace(
      /[ऀ-ॿ]+/gu,
      (word) =>
        words[word] ??
        Array.from(
          word,
          (c, i) =>
            (letters[c] ?? "") + (/[क-ह]/.test(c) && /[क-ह]|ं|ँ/u.test(word[i + 1] ?? "") ? "a" : ""),
        ).join(""),
    )
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 120)
    .replace(/^-+|-+$/g, "");
}
export function mediaStem(
  title: string,
  number: number | undefined,
  kind: "cover" | "body" | "video" | "social" | "media",
  serial: number,
) {
  const stem = storySlug(title).split("-").slice(0, 6).join("-") || "janmat";
  return [stem, number, kind, serial.toString().padStart(2, "0")].filter(Boolean).join("-");
}

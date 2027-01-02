import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { searchFilters } from "@/data/public-filters";
import { normalizeArticleFilters } from "@/lib/cms/listing";
import {
  tagSlug,
  termName,
  termKey,
  termSlug,
  splitTags,
  sortTerms,
  editorialDay,
  validateTermName,
} from "@/lib/cms/taxonomy";
import { readTerms, storeTerm } from "@/lib/cms/taxonomy.server";

describe("Newsroom names and filters", () => {
  it("shares Hindi labels between editions, normalizes input and keeps Roman URL stems", () => {
    expect(termName(" \u200Bउत्तर \u00a0 प्रदेश\t")).toBe("उत्तर प्रदेश");
    expect(termKey("क़लम")).toBe(termKey("क़लम"));
    expect(splitTags("उत्तर प्रदेश, उत्तर  प्रदेश，शिक्षा\nलखनऊ,शि\u200dक्षा,")).toEqual([
      "उत्तर प्रदेश",
      "शिक्षा",
      "लखनऊ",
    ]);
    expect(termSlug("उत्तर प्रदेश २०२७")).toBe("uttar-pradesh-2027");
    for (const invalid of ["English only", "   ", "खेल,शिक्षा", "खेल <img>", "अ".repeat(201)])
      expect(validateTermName(invalid)).toBeTruthy();
    expect(validateTermName("खेल 2027")).toBe("");
  });
  it("accepts English and mixed tags, keeps Hindi categories and creates readable slugs", () => {
    for (const [label, slug] of [
      ["SBI", "sbi"],
      ["S.B.I.", "sbi"],
      ["SBI डेटा लीक", "sbi-data-leak"],
      ["एसबीआई", "sbi"],
      ["साइबर सुरक्षा", "cyber-security"],
      ["शिक्षा २०२७", "shiksha-2027"],
      ["UPI Fraud", "upi-fraud"],
    ] as const) {
      expect(validateTermName(label, "tags")).toBe("");
      expect(tagSlug(label)).toBe(slug);
    }
    expect(validateTermName("SBI", "categories")).toBeTruthy();
    expect(validateTermName("123", "tags")).toBeTruthy();
    expect(splitTags("SBI, sbi, SBI,लखनऊ")).toEqual(["SBI", "लखनऊ"]);
  });
  it("orders ties deterministically and counts publication days at midnight in India", () => {
    const rows = [
      { id: "b", name_hi: "भारत", display_order: 10, usage: 1 },
      { id: "a", name_hi: "खेल", display_order: 10, usage: 2 },
      { id: "c", name_hi: "उत्तर प्रदेश", display_order: 5, usage: 1 },
    ];
    expect(sortTerms(rows, "manual").map((row) => row.id)).toEqual(["c", "a", "b"]);
    expect(sortTerms(rows, "used")[0]?.id).toBe("a");
    expect(sortTerms(rows, "name")[0]?.id).toBe("c");
    expect(rows[0]?.id).toBe("b");
    expect(editorialDay(new Date("2027-01-01T18:29:59Z"))).toBe("2027-01-01");
    expect(editorialDay(new Date("2027-01-01T18:30:00Z"))).toBe("2027-01-02");
  });
  it("preserves staff filters, rejects invalid flags and keeps public tag URLs edition-specific", () => {
    const input = {
      flag: "breaking",
      tag: "uuid",
      category: "region",
      author: "author",
      status: "draft",
      q: "1036",
      page: 3,
      sort: "oldest",
      from: "2027-01-01",
      to: "2027-01-02",
    };
    expect(normalizeArticleFilters(input)).toMatchObject(input);
    expect(normalizeArticleFilters({ flag: "misc" })).not.toHaveProperty("flag");
    expect(searchFilters({ q: "#1036", tag: "uttar-pradesh", lang: "en", page: 2 })).toEqual({
      q: "1036",
      tag: "uttar-pradesh",
      lang: "en",
      page: 2,
    });
    expect(searchFilters({ tag: "news/other", lang: "hi" })).not.toHaveProperty("tag");
  });
});

const record = { name_hi: "उत्तर प्रदेश", slug: "uttar-pradesh", is_active: true, inline: true };
const row = {
  id: "11111111-1111-4111-8111-111111111111",
  updated_at: "2027-01-01T00:00:00Z",
  name_hi: record.name_hi,
  slug: record.slug,
  is_active: true,
};
const conflict = (message: string) => Response.json({ code: "23505", message }, { status: 409 });
function client(...responses: Response[]) {
  const writes: Record<string, unknown>[] = [];
  const requests: Request[] = [];
  const db = createClient<Database>("https://example.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        const req = new Request(input, init);
        requests.push(req);
        if (req.method !== "GET") writes.push(await req.json());
        const reply = responses.shift();
        if (!reply) throw new Error("Unexpected extra request");
        return reply;
      },
    },
  });
  return { db, writes, requests };
}
describe("Central tag storage", () => {
  it("keeps every active label at an exact page boundary and surfaces genuine errors", async () => {
    const first = Array.from({ length: 500 }, (_, i) => ({ ...row, id: String(i) }));
    const { db, requests } = client(
      Response.json(first),
      Response.json({ code: "PGRST103" }, { status: 416 }),
      Response.json({ code: "42501" }, { status: 403 }),
    );
    const labels = await readTerms(db, "tags", "picker");
    expect(labels).toHaveLength(500);
    expect(requests.map((r) => new URL(r.url).searchParams.get("offset"))).toEqual(["0", "500"]);
    expect(requests.every((r) => new URL(r.url).searchParams.get("is_active") === "eq.true")).toBe(
      true,
    );
    await expect(readTerms(db, "tags", "manage")).rejects.toThrow(/Unable to load tags/);
  });
  it("saves an English acronym and reuses its case-insensitive match", async () => {
    const saved = { ...row, name_hi: "SBI", slug: "sbi" };
    const { db, writes } = client(
      Response.json([]),
      Response.json([saved]),
      Response.json([saved]),
    );
    await storeTerm(db, "tags", { name_hi: "SBI", slug: "sbi", inline: true });
    expect(
      await storeTerm(db, "tags", { name_hi: "sbi", slug: "sbi", inline: true }),
    ).toMatchObject({ id: row.id, name_hi: "SBI", reused: true });
    expect(writes).toEqual([{ name_hi: "SBI", name_en: "SBI", slug: "sbi", is_active: true }]);
  });
  it("reuses the winner when another writer created the same name", async () => {
    const { db, writes } = client(
      Response.json([]),
      conflict("duplicate key"),
      Response.json([row]),
    );
    expect(await storeTerm(db, "tags", record)).toMatchObject({ id: row.id, reused: true });
    expect(writes).toEqual([
      { name_hi: record.name_hi, name_en: record.name_hi, slug: record.slug, is_active: true },
    ]);
  });
  it("resolves normalized historical collisions without issuing repeated writes", async () => {
    const { db, writes } = client(
      Response.json([]),
      conflict("Name in use"),
      Response.json([{ ...row, name_hi: "उत्तर  प्रदेश" }]),
    );
    expect(await storeTerm(db, "tags", record)).toMatchObject({ id: row.id, reused: true });
    expect(writes).toHaveLength(1);
  });
  it("suffixes automatic slug collisions but respects a slug chosen by the editor", async () => {
    const slug = "uttar-pradesh-2";
    const auto = client(
      Response.json([]),
      conflict("duplicate slug"),
      Response.json([]),
      Response.json([{ ...row, slug }]),
    );
    expect(await storeTerm(auto.db, "tags", record)).toMatchObject({ slug, reused: false });
    expect(auto.writes.map((i) => i["slug"])).toEqual([record.slug, slug]);
    const manual = client(Response.json([]), conflict("duplicate slug"), Response.json([]));
    await expect(storeTerm(manual.db, "tags", { ...record, slug: "manual" })).rejects.toThrow(
      /already in use/,
    );
    expect(manual.writes).toHaveLength(1);
  });
  it("refuses silent reactivation, reserved section paths and stale updates", async () => {
    const { db, writes, requests } = client(
      Response.json([{ ...row, is_active: false }]),
      Response.json([]),
      Response.json([]),
    );
    await expect(storeTerm(db, "tags", record)).rejects.toThrow(/inactive/);
    await expect(storeTerm(db, "categories", { ...record, slug: "latest" })).rejects.toThrow(
      /already uses/,
    );
    expect(writes).toHaveLength(0);
    await expect(storeTerm(db, "tags", row)).rejects.toThrow(/changed/);
    const params = new URL(requests.at(-1)!.url).searchParams;
    expect(params.get("id")).toBe("eq." + row.id);
    expect(params.get("updated_at")).toBe("eq." + row.updated_at);
  });
});

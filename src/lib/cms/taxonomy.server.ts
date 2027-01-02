import { readDirectory } from "@/lib/read-directory.server";
import { z } from "zod";
import {
  tagSlug,
  termKey,
  termName,
  termSlug,
  validateTermName,
  type TermTable,
  type Term,
} from "./taxonomy";
import type { NewsClient } from "./control.server";

const common = {
  name_hi: z.string().transform(termName),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  is_active: z.boolean().default(true),
};
const category = z.object({
  ...common,
  description_hi: z.string().trim().max(2000).nullable().default(null),
  parent_id: z.string().uuid().nullable().default(null),
  display_order: z.number().int().min(-2147483648).max(2147483647).default(0),
});
const tag = z.object(common);
const identity = "id,name_hi,slug,is_active,updated_at";
const fields = (table: TermTable) =>
  identity + (table === "categories" ? ",parent_id,display_order" : "");
type Saved = Term & { updated_at: string };
export type ManagedTerm = Saved & { description_hi?: string | null; usage: number };

// Fetch only the columns the caller needs. Never truncate a saved selection at
// PostgREST's maximum page size. Relation counts run under the caller's RLS.
export async function readTerms(
  db: NewsClient,
  table: TermTable,
  mode: "picker" | "manage" | "stats" | "filter",
) {
  const columns =
    fields(table) +
    (mode === "picker" || mode === "filter"
      ? ""
      : table === "categories"
        ? ",uses:article_categories(count)" + (mode === "manage" ? ",description_hi" : "")
        : ",uses:article_tags(count)");
  const rows = await readDirectory(
    (first, last) => {
      let q = db.from(table).select(columns).range(first, last);
      if (mode === "picker" || mode === "stats") q = q.eq("is_active", true);
      return q
        .order(table === "categories" ? "display_order" : "name_hi")
        .order("id")
        .returns<(Saved & { description_hi?: string | null; uses?: { count: number }[] })[]>();
    },
    "Unable to load " + table + ". Try again.",
  );
  return rows.map(({ uses, ...row }): ManagedTerm => ({ ...row, usage: uses?.[0]?.count ?? 0 }));
}

export async function storeTerm(db: NewsClient, table: TermTable, record: Record<string, unknown>) {
  const inline = record["inline"] === true;
  const schema = table === "categories" ? category : tag;
  const parsed = schema.safeParse(record);
  if (!parsed.success)
    throw new Error(
      table === "tags"
        ? "Check the tag and lowercase URL slug."
        : "Check the Hindi name, lowercase slug and display order.",
    );
  const item = parsed.data;
  const invalid = validateTermName(item.name_hi, table);
  if (invalid) throw new Error(invalid);
  if (
    "description_hi" in item &&
    typeof item.description_hi === "string" &&
    item.description_hi &&
    !/[ऄ-हक़-ॡ]/u.test(item.description_hi)
  )
    throw new Error("Write the description in Hindi.");
  if (table === "categories" && item.slug === "latest")
    throw new Error("The latest section already uses this slug.");
  const id = record["id"] === undefined ? null : z.string().uuid().parse(record["id"]);
  const version = id ? z.string().datetime({ offset: true }).parse(record["updated_at"]) : null;
  async function existing(normalized = false) {
    // Old spellings with extra whitespace or joiners can bypass an exact lookup.
    // Only read the full index after the database reports a normalized collision.
    const found = normalized
      ? { data: await readTerms(db, table, "filter"), error: null }
      : await db
          .from(table)
          .select(fields(table))
          .ilike("name_hi", item.name_hi.replace(/[\\%_]/g, "\\$&"))
          .order("id")
          .limit(2)
          .returns<Saved[]>();
    if (found.error) throw new Error("Unable to check existing names.");
    const match = found.data.find(
      (row) => row.id !== id && termKey(row.name_hi) === termKey(item.name_hi),
    );
    if (!match) return null;
    if (!inline || id) throw new Error("This name already exists. Edit the existing record.");
    if (!match.is_active)
      throw new Error("This name is inactive. Ask an administrator to reactivate it.");
    return { ...match, reused: true };
  }
  const duplicate = await existing();
  if (duplicate) return duplicate;
  const automatic = !id && item.slug === (table === "tags" ? tagSlug : termSlug)(item.name_hi);
  for (let attempt = 0; attempt < 12; attempt++) {
    const slug = attempt ? item.slug + "-" + (attempt + 1) : item.slug;
    const write = id
      ? db.from(table).update(item).eq("id", id).eq("updated_at", version!)
      : db.from(table).insert({ ...item, slug, name_en: item.name_hi });
    const { data, error } = await write.select(fields(table)).maybeSingle<Saved>();
    if (!error && data) return { ...data, reused: false };
    if (!error) throw new Error("This record changed. Reload before editing it again.");
    if (error.code === "23505") {
      const nameConflict =
        error.message.includes("Name in use") || error.message.includes("hj_" + table + "_term");
      const reused = await existing(nameConflict);
      if (reused) return reused;
      if (automatic && !nameConflict) continue;
      throw new Error("The name or slug is already in use.");
    }
    if (error.code === "42501")
      throw new Error(
        "Creating or editing this item requires an authorized editorial account and the current database permissions.",
      );
    throw new Error("Could not save. Check permissions and the parent category.");
  }
  throw new Error("Choose another URL slug.");
}

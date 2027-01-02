import type { Subscriber } from "./mail";

type Row = Pick<Subscriber, "id" | "email" | "lang" | "status" | "categories">;
type Batch = { rows: Row[]; remaining: number };
const header = "email,language,status,category_ids\r\n";

function csvRows(rows: Row[]) {
  return rows
    .map(
      (row) =>
        [row.email, row.lang, row.status, row.categories.join("|")]
          .map((text) => {
            // Quoting alone leaves spreadsheet formulas active on open.
            const safe = /^[\s\uFEFF]*[=+@-]/u.test(text) ? "'" + text : text;
            return '"' + safe.replaceAll('"', '""') + '"';
          })
          .join(",") + "\r\n",
    )
    .join("");
}

export const subscriberPageCsv = (rows: Row[]) => [header, csvRows(rows)];

export async function subscriberCsv(
  total: number,
  next: (after?: string) => Promise<Batch>,
  progress: (count: number) => void,
  signal: AbortSignal,
) {
  const parts = [header];
  let count = 0;
  let after: string | undefined;
  while (count < total) {
    signal.throwIfAborted();
    const batch = await next(after);
    signal.throwIfAborted();
    // Fail closed if the filter result shrank, grew or stopped advancing.
    if (
      batch.remaining !== total - count ||
      !batch.rows.length ||
      batch.rows.length > batch.remaining
    )
      throw new Error("Subscriber list changed.");
    for (const row of batch.rows) {
      if (after && row.id <= after) throw new Error("Subscriber order changed.");
      after = row.id;
    }
    parts.push(csvRows(batch.rows));
    count += batch.rows.length;
    progress(count);
  }
  return parts;
}

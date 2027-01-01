import { provider, providerResponse, sameIdentity, type Identity } from "./cleanup.server";
import type { NewsClient } from "./control.server";
import type { MediaHealth, MediaScanPage } from "./media";

type Row = Identity & { id: string };
type Result = Omit<MediaHealth, "history">;
type Group = { results: Result[]; warning: string };
const batchSize = 10;
const recent = new Map<string, { at: number; result: Result }>();
const checking = new Map<string, Promise<Group>>();
let retryAfter = 0;
const unavailable = "Could not verify with Cloudinary. Check access or retry.";
const throttled = "Cloudinary rate limit reached. Wait a minute before checking again.";
const mismatch =
  "The saved identity, version or folder differs. Review the asset before making changes.";

export function forgetVerification(id: string) {
  recent.delete(id);
}
function result(row: Row, status: Result["status"], reason = ""): Result {
  return { id: row.id, version: row.version, status, reason };
}

async function requestGroup(rows: Row[]): Promise<Group> {
  const fail = (warning: string) => ({
    results: rows.map((row) => result(row, "failed", warning)),
    warning,
  });
  if (Date.now() < retryAfter) return fail(throttled);
  retryAfter = 0;
  try {
    const deadline = AbortSignal.timeout(15000);
    const { base, headers } = provider(rows[0]!);
    const url = new URL(base + "/by_asset_ids");
    for (const row of rows) url.searchParams.append("asset_ids[]", row.cloudinary_asset_id);
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(7000),
      redirect: "error",
      cache: "no-store",
    });
    if (res.status === 420 || res.status === 429) {
      retryAfter = Date.now() + 60_000;
      return fail(throttled);
    }
    if (!res.ok) return fail(unavailable);
    const body = await res.json();
    if (!Array.isArray(body?.resources) || body.next_cursor) return fail(unavailable);
    const found = new Map<string, Record<string, unknown>>();
    for (const item of body.resources) {
      if (
        !item?.asset_id ||
        found.has(item.asset_id) ||
        !rows.some((row) => row.cloudinary_asset_id === item.asset_id)
      )
        return fail(unavailable);
      found.set(item.asset_id, item);
    }
    // Batch omissions alone are not proof of absence. Confirm them by both
    // immutable ID and delivery path, with at most two concurrent lookups.
    const results: Result[] = [];
    let cursor = 0;
    async function read(response: Response) {
      if (response.status === 420 || response.status === 429) retryAfter = Date.now() + 60_000;
      return providerResponse(response);
    }
    async function worker() {
      while (cursor < rows.length) {
        const row = rows[cursor++]!;
        try {
          if (Date.now() < retryAfter || deadline.aborted) throw new Error("Scan paused");
          const target = provider(row, deadline);
          const value = found.get(row.cloudinary_asset_id) ?? (await read(await target.read()));
          if (value)
            results.push(
              sameIdentity(row, value) ? result(row, "present") : result(row, "failed", mismatch),
            );
          else if (await read(await target.byPublicId()))
            results.push(
              result(
                row,
                "failed",
                "This public ID is occupied by another version. Reconcile the stored identity.",
              ),
            );
          else results.push(result(row, "missing"));
        } catch {
          results.push(result(row, "failed", unavailable));
        }
      }
    }
    await Promise.all([worker(), worker()]);
    return {
      results,
      warning: Date.now() < retryAfter ? throttled : deadline.aborted ? unavailable : "",
    };
  } catch {
    return fail(unavailable);
  }
}

// A warm-instance cache limits automatic repeat scans. Destructive actions
// never trust this cache and always perform fresh provider and database checks.
export async function inspectBatch(rows: Row[], force: boolean): Promise<Group> {
  if (rows.length > batchSize) throw new Error("Verification batch too large.");
  const results: Result[] = [];
  const needed: Row[] = [];
  for (const row of rows) {
    try {
      provider(row);
    } catch {
      results.push(
        result(row, "failed", "Check Cloudinary configuration and stored asset identity."),
      );
      continue;
    }
    const cached = recent.get(row.id);
    if (
      !force &&
      cached &&
      cached.result.version === row.version &&
      Date.now() - cached.at < 180_000
    )
      results.push(cached.result);
    else needed.push(row);
  }
  if (!needed.length) return { results, warning: "" };
  const key = needed.map((r) => [r.id, r.cloudinary_asset_id, r.version].join(":")).join(",");
  let running = checking.get(key);
  if (!running) {
    running = requestGroup(needed).finally(() => checking.delete(key));
    checking.set(key, running);
  }
  const group = await running;
  for (const item of group.results) {
    recent.delete(item.id);
    if (item.status !== "failed") {
      if (recent.size >= 3000) recent.delete(recent.keys().next().value!);
      recent.set(item.id, { at: Date.now(), result: item });
    }
  }
  return {
    results: [...results, ...group.results],
    warning: group.warning,
  };
}

async function revisionLink(db: NewsClient, id: string) {
  const history = await db
    .from("article_revisions")
    .select("revision,articles(article_number)")
    .or(
      `snapshot->>featured_media_id.eq.${id},snapshot->>social_media_id.eq.${id},snapshot->media.cs.["${id}"]`,
    )
    .limit(1)
    .maybeSingle();
  if (history.error) return "unknown";
  const h = history.data;
  return h
    ? "Revision " + h.revision + (h.articles ? " of #" + h.articles.article_number : "")
    : "";
}

// A stable keyset over the entire ready inventory, independent of the UI's
// search, 20-row pagination and usage filters. Tombstones stay in cleanup.
export async function scanMedia(
  db: NewsClient,
  after: string | null,
  force: boolean,
  admin: boolean,
): Promise<MediaScanPage> {
  let query = db
    .from("media_assets")
    .select(
      "id,cloudinary_asset_id,cloudinary_public_id,secure_url,version,resource_type,delivery_type,media_catalog(filename)",
      after ? {} : { count: "exact" },
    )
    .eq("status", "ready")
    .order("id")
    .limit(batchSize + 1);
  if (after) query = query.gt("id", after);
  const { data, error, count } = await query;
  if (error || !data) throw new Error("Unable to read the media inventory.");
  const rows = data.slice(0, batchSize);
  const [group, jobs] = await Promise.all([
    inspectBatch(rows, admin && force),
    admin && rows.length
      ? (db.rpc(
          "hj_pending_images" as never,
          { _ids: rows.map((row) => row.id) } as never,
        ) as unknown as PromiseLike<{ data: string[] | null; error: unknown }>)
      : null,
  ]);
  const pending = new Set(jobs?.data ?? []);
  const results = await Promise.all(
    group.results.map(async (item) => ({
      ...item,
      filename: rows.find((row) => row.id === item.id)?.media_catalog?.filename ?? "",
      pending: pending.has(item.id),
      history:
        admin && item.status === "missing"
          ? await revisionLink(db, item.id).catch(() => "unknown")
          : "",
    })),
  );
  return {
    results,
    total: count,
    next: data.length > batchSize ? rows.at(-1)!.id : null,
    warning: group.warning,
    replacementReady: !!jobs && !jobs.error && Array.isArray(jobs.data),
  };
}

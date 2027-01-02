import { provider, providerResponse, sameIdentity, type Identity } from "./cleanup.server";
import type { NewsClient } from "./control.server";
import type { MediaHealth, MediaScanPage, MediaInventory } from "./media";
import { z } from "zod";

type Row = Identity & { id: string };
type Result = Omit<MediaHealth, "history">;
type Group = { results: Result[]; warning: string };
const batchSize = 10;
const recent = new Map<
  string,
  { identity: string; result: Result; verifiedOnce: boolean; at: number }
>();
function identity(row: Row) {
  return JSON.stringify([
    row.cloudinary_asset_id,
    row.cloudinary_public_id,
    row.delivery_type,
    row.resource_type,
    row.version,
  ]);
}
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

// Compatibility for older projects. Durable claims are authoritative when
// installed. No successful check has a time-based expiration.
export async function inspectBatch(rows: Row[], force: boolean): Promise<Group> {
  if (rows.length > batchSize) throw new Error("Verification batch too large.");
  if (new Set(rows.map((row) => row.id)).size !== rows.length)
    throw new Error("Duplicate media in batch.");
  const results: Result[] = [];
  const needed: Row[] = [];
  const waiting = new Set<Promise<Group>>();
  const pending = new Set<string>();
  const keyOf = (row: Row) => row.id + ":" + identity(row);
  for (const row of rows) {
    pending.add(row.id);
    const active = checking.get(keyOf(row));
    if (active) {
      waiting.add(active);
      continue;
    }
    const cached = recent.get(row.id);
    if (
      !force &&
      cached?.identity === identity(row) &&
      (cached.result.status !== "failed" || cached.verifiedOnce || Date.now() - cached.at < 300000)
    ) {
      results.push(cached.result);
      pending.delete(row.id);
      continue;
    }
    try {
      provider(row);
      needed.push(row);
    } catch {
      results.push(
        result(row, "failed", "Check Cloudinary configuration and stored asset identity."),
      );
      pending.delete(row.id);
    }
  }
  if (needed.length) {
    // A second tab may ask for a different batch containing some of the same
    // records. Share work per identity, and return only this caller's results.
    const running = requestGroup(needed)
      .then((group) => {
        for (const row of needed) {
          const item = group.results.find((v) => v.id === row.id);
          if (!item) continue;
          const prior = recent.get(row.id);
          const verifiedOnce =
            item.status === "present" || (prior?.identity === identity(row) && prior.verifiedOnce);
          recent.delete(row.id);
          if (recent.size >= 3000) recent.delete(recent.keys().next().value!);
          recent.set(row.id, {
            identity: identity(row),
            result: item,
            verifiedOnce,
            at: Date.now(),
          });
        }
        return group;
      })
      .finally(() => {
        for (const row of needed) checking.delete(keyOf(row));
      });
    for (const row of needed) checking.set(keyOf(row), running);
    waiting.add(running);
  }
  let warning = "";
  for (const group of await Promise.all(waiting)) {
    for (const item of group.results) if (pending.delete(item.id)) results.push(item);
    warning ||= group.warning;
  }
  return { results, warning };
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

const states = z.array(
  z.object({
    id: z.string(),
    version: z.number(),
    status: z.enum(["present", "missing", "failed", "unchecked", "busy"]),
    reason: z.string(),
  }),
);
type Scope = { db: NewsClient; service: NewsClient; actor: string; admin: boolean };
type Item = { id: string; version: number };
async function savedChecks(
  scope: Scope,
  action: "read" | "claim" | "save",
  items: Item[],
  run: string,
  force = false,
  results: Result[] = [],
) {
  if (!items.length) return [];
  const { data, error } = await scope.service.rpc(
    "hj_media_verification" as never,
    {
      _actor: scope.actor,
      _action: action,
      _ids: items.map((row) => row.id),
      _force: force,
      _run: run,
      _results: results,
    } as never,
  );
  // Missing function means the legacy contract. Never interpret a database
  // outage or permission failure as permission to rescan the entire cloud.
  if (error) {
    if (action !== "save" && (error.code === "PGRST202" || error.code === "42883")) return null;
    throw new Error("The verification history is unavailable.");
  }
  const parsed = states.parse(data);
  if (
    parsed.length !== items.length ||
    items.some((row) => !parsed.some((item) => item.id === row.id && item.version === row.version))
  )
    throw new Error("Media changed. Reload the inventory.");
  return parsed;
}
// Batch the revision read as well. A saved missing file may still have acquired
// a new reference since verification. Never treat an unreadable history as empty.
export async function revisionLinks(db: NewsClient, ids: string[]) {
  const links = new Map<string, string>();
  if (!ids.length) return links;
  if (ids.length > 100) throw new Error("Too many media references.");
  const { data, error } = await db.rpc("hj_media_revision_links" as never, { _ids: ids } as never);
  if (error && ["PGRST202", "42883"].includes(error.code)) {
    // Older databases have the same read policies, but no batch procedure.
    for (let i = 0; i < ids.length; i += 4) {
      await Promise.all(
        ids.slice(i, i + 4).map(async (id) => {
          links.set(id, await revisionLink(db, id).catch(() => "unknown"));
        }),
      );
    }
    return links;
  }
  const rows = z.record(z.string(), z.string()).safeParse(data);
  for (const id of ids)
    links.set(id, (!error && rows.success ? rows.data[id] : undefined) ?? "unknown");
  return links;
}
function withHistory(item: Result, links: Map<string, string>): MediaHealth {
  return { ...item, history: links.get(item.id) ?? "" };
}
const inventorySize = 100;
// Fetch a compact inventory first. Loading an already verified library costs
// no verification requests, even after navigation or a server cold start.
export async function loadMediaInventory(
  scope: Scope,
  after: string | null,
): Promise<MediaInventory> {
  let query = scope.db
    .from("media_assets")
    .select("id,version,media_catalog(filename)", after ? {} : { count: "exact" })
    .eq("status", "ready")
    .order("id")
    .limit(inventorySize + 1);
  if (after) query = query.gt("id", after);
  const { data, error, count } = await query;
  if (error || !data) throw new Error("Unable to read the media inventory.");
  const rows = data.slice(0, inventorySize);
  const [saved, jobs] = await Promise.all([
    savedChecks(scope, "read", rows, crypto.randomUUID()),
    scope.admin && rows.length
      ? (scope.db.rpc(
          "hj_pending_images" as never,
          { _ids: rows.map((row) => row.id) } as never,
        ) as unknown as PromiseLike<{ data: string[] | null; error: unknown }>)
      : null,
  ]);
  const pending = new Set(jobs?.data ?? []);
  const index = new Map(saved?.map((item) => [item.id, item]));
  const links = await revisionLinks(
    scope.db,
    scope.admin
      ? (saved ?? []).filter((item) => item.status === "missing").map((item) => item.id)
      : [],
  );
  return {
    rows: rows.map((row) => {
      const value = index.get(row.id);
      const status = value?.status;
      return {
        id: row.id,
        version: row.version,
        filename: row.media_catalog?.filename ?? "",
        pending: pending.has(row.id),
        busy: status === "busy",
        saved:
          value && status && status !== "busy" && status !== "unchecked"
            ? withHistory({ ...value, status }, links)
            : null,
      };
    }),
    total: count,
    next: data.length > inventorySize ? rows.at(-1)!.id : null,
    shared: saved !== null,
    replacementReady: !!jobs && !jobs.error && Array.isArray(jobs.data),
  };
}

// Reread the scoped identities and atomically claim only work that is still
// necessary. Another tab or worker may have completed it since the inventory read.
export async function scanMedia(
  scope: Scope,
  files: Item[],
  force: boolean,
): Promise<MediaScanPage> {
  if (force && !scope.admin) throw new Error("Administrator access required.");
  if (
    !files.length ||
    files.length > batchSize ||
    new Set(files.map((f) => f.id)).size !== files.length
  )
    throw new Error("Invalid verification batch.");
  const { data: rows, error } = await scope.db
    .from("media_assets")
    .select(
      "id,cloudinary_asset_id,cloudinary_public_id,secure_url,version,resource_type,delivery_type",
    )
    .eq("status", "ready")
    .in(
      "id",
      files.map((f) => f.id),
    )
    .order("id");
  if (
    error ||
    !rows ||
    rows.length !== files.length ||
    rows.some((row) => !files.some((f) => f.id === row.id && f.version === row.version))
  )
    throw new Error("Refresh the media inventory.");
  const run = crypto.randomUUID();
  const statuses = await savedChecks(scope, "claim", rows, run, force);
  const needed = statuses
    ? rows.filter((row) => statuses.some((s) => s.id === row.id && s.status === "unchecked"))
    : rows;
  const group = await inspectBatch(needed, force || statuses !== null);
  if (statuses && group.results.length)
    await savedChecks(scope, "save", needed, run, force, group.results);
  const values: Result[] = [...group.results];
  let warning = group.warning;
  for (const saved of statuses ?? []) {
    const status = saved.status;
    if (status === "busy")
      warning ||= "Another session is verifying these files. Refresh to load its results.";
    else if (status !== "unchecked") values.push({ ...saved, status });
  }
  const links = await revisionLinks(
    scope.db,
    scope.admin ? values.filter((item) => item.status === "missing").map((item) => item.id) : [],
  );
  return { results: values.map((item) => withHistory(item, links)), warning };
}

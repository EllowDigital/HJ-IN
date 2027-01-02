import { useContext, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { WorkspaceScope } from "@/hooks/useWorkspacePreference";
import { mediaInventory, verifyMediaBatch } from "@/lib/cms/media.functions";
import type { InventoryItem, MediaHealth, MediaInventory } from "@/lib/cms/media";

const idle = {
  running: false,
  done: 0,
  total: 0,
  present: 0,
  missing: 0,
  failed: 0,
  reused: 0,
  warning: "",
  replacementReady: false,
  localOnly: false,
  results: new Map<string, MediaHealth>(),
};

// Compatibility for the original database release. Only a display result is
// cached. The server never accepts a browser statement of existence or absence.
function localStatus(key: string, row: InventoryItem): MediaHealth | null {
  try {
    const raw = localStorage.getItem(key + row.id);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data.version !== row.version || !["present", "failed", "missing"].includes(data.status))
      return null;
    if (data.status === "failed" && !data.verifiedOnce && Date.now() - data.at > 300000)
      return null;
    return {
      id: row.id,
      version: row.version,
      status: data.status,
      reason:
        data.status === "failed" ? "Previous check failed. Use Verify All Media to retry." : "",
      history: data.status === "missing" && typeof data.history === "string" ? data.history : "",
    };
  } catch {
    return null;
  }
}
function remember(key: string, item: MediaHealth) {
  try {
    const raw = localStorage.getItem(key + item.id);
    const before = raw ? JSON.parse(raw) : null;
    const verifiedOnce =
      item.status === "present" ||
      (before?.version === item.version && before.verifiedOnce === true);
    localStorage.setItem(
      key + item.id,
      JSON.stringify({
        version: item.version,
        status: item.status,
        history: item.history,
        verifiedOnce,
        at: Date.now(),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function useMediaVerification(enabled: boolean, admin: boolean) {
  const { staffId } = useContext(WorkspaceScope);
  const inventory = useServerFn(mediaInventory);
  const verify = useServerFn(verifyMediaBatch);
  const [scan, setScan] = useState(idle);
  const [iteration, setIteration] = useState(0);
  const current = useRef<AbortController | null>(null);
  const manual = useRef(false);
  const api = useRef({ inventory, verify });
  useEffect(() => {
    api.current = { inventory, verify };
  }, [inventory, verify]);
  function start(force = false) {
    current.current?.abort();
    manual.current = force && admin;
    setIteration((n) => n + 1);
  }
  const storageKey = [
    "hj-media-v1",
    import.meta.env["VITE_SUPABASE_PROJECT_ID"] ?? location.origin,
    staffId,
    admin ? "admin" : "staff",
    "",
  ].join(":");
  // Both operations already validated a Cloudinary receipt. Reuse it on the
  // compatibility path, including uploads made from the article picker.
  function received(id: string, version: number) {
    remember(storageKey, { id, version, status: "present", reason: "", history: "" });
  }
  useEffect(() => {
    if (!enabled) {
      setScan(idle);
      manual.current = false;
      return;
    }
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    const progress = { ...idle, running: true, results: new Map<string, MediaHealth>() };
    const update = () => {
      if (!signal.aborted) setScan({ ...progress });
    };
    function record(row: InventoryItem, item: MediaHealth, reused: boolean) {
      if (progress.results.has(row.id) || item.version !== row.version)
        throw new Error("Unexpected media result");
      progress.results.set(row.id, { ...item, filename: row.filename, pending: row.pending });
      progress[item.status]++;
      progress.done++;
      if (reused) progress.reused++;
    }
    let timer: ReturnType<typeof setTimeout>;
    async function scanLibrary() {
      const force = manual.current;
      manual.current = false;
      let after: string | null = null;
      let anotherSession = false;
      let savedLocally = true;
      try {
        do {
          const page: MediaInventory = await api.current.inventory({ data: { after }, signal });
          if (signal.aborted) return;
          if (page.total !== null) progress.total = page.total;
          progress.replacementReady = page.replacementReady;
          progress.localOnly = !page.shared;
          const needed: InventoryItem[] = [];
          for (const row of page.rows) {
            if (row.busy) {
              anotherSession = true;
              continue;
            }
            const saved = page.shared ? row.saved : localStatus(storageKey, row);
            if (!force && saved) record(row, saved, true);
            else needed.push(row);
          }
          update();
          for (let offset = 0; offset < needed.length; offset += 10) {
            if (offset) await new Promise<void>((resolve) => setTimeout(resolve, 200));
            if (signal.aborted) return;
            const batch = needed.slice(offset, offset + 10);
            const files = batch.map(({ id, version }) => ({ id, version }));
            const reply = await api.current.verify({ data: { files, force }, signal });
            if (signal.aborted) return;
            for (const item of reply.results) {
              const row = batch.find((f) => f.id === item.id);
              if (!row) throw new Error("Unrequested file");
              record(row, item, false);
              if (!page.shared && !remember(storageKey, item)) savedLocally = false;
            }
            progress.warning = reply.warning;
            if (!progress.warning && reply.results.length !== batch.length)
              throw new Error("Incomplete batch");
            update();
            if (progress.warning) return;
          }
          if (page.next && (!page.rows.length || page.next === after))
            throw new Error("Invalid cursor");
          after = page.next;
        } while (after);
        if (anotherSession)
          progress.warning = "Another session is checking files. Refresh to load its results.";
        else progress.total = progress.done;
        if (!savedLocally)
          progress.warning = "Browser storage unavailable. Verification results may not persist.";
      } catch {
        progress.warning = "Inventory check interrupted. Check your connection and reload.";
      } finally {
        progress.running = false;
        update();
      }
    }
    update();
    timer = setTimeout(() => void scanLibrary(), 0);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, storageKey, iteration]);
  return { scan, start, received };
}
export type MediaScan = typeof idle;

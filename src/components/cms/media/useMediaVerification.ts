import { useContext, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { WorkspaceScope } from "@/hooks/useWorkspacePreference";
import { verifyMediaBatch } from "@/lib/cms/media.functions";
import type { MediaHealth, MediaScanPage } from "@/lib/cms/media";

const idle = {
  running: false,
  done: 0,
  total: 0,
  present: 0,
  missing: 0,
  failed: 0,
  warning: "",
  replacementReady: false,
  results: new Map<string, MediaHealth>(),
};

export function useMediaVerification(enabled: boolean) {
  const { staffId } = useContext(WorkspaceScope);
  const verify = useServerFn(verifyMediaBatch);
  const [scan, setScan] = useState(idle);
  const [request, setRequest] = useState({ n: 0, force: false });
  const current = useRef<AbortController | null>(null);
  const service = useRef(verify);
  useEffect(() => {
    service.current = verify;
  }, [verify]);
  function stop() {
    current.current?.abort();
  }
  function start(force = false) {
    stop();
    setRequest((prev) => ({ n: prev.n + 1, force }));
  }
  useEffect(() => {
    if (!enabled) {
      setScan(idle);
      return;
    }
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    const progress = { ...idle, running: true, results: new Map<string, MediaHealth>() };
    setScan({ ...progress });
    let timer: ReturnType<typeof setTimeout>;
    async function step(after: string | null) {
      if (signal.aborted) return;
      try {
        const page: MediaScanPage = await service.current({
          data: { after, force: request.force },
          signal,
        });
        if (signal.aborted) return;
        if (page.total !== null) progress.total = page.total;
        progress.replacementReady = page.replacementReady;
        for (const row of page.results) {
          if (progress.results.has(row.id)) throw new Error("Duplicate scan result");
          progress.results.set(row.id, row);
          progress[row.status]++;
          progress.done++;
        }
        if (page.next && (!page.results.length || page.next === after))
          throw new Error("Invalid scan cursor");
        progress.warning = page.warning;
        progress.running = !!page.next && !page.warning;
        if (!page.next && !page.warning) progress.total = progress.done;
        setScan({ ...progress });
        if (progress.running) timer = setTimeout(() => void step(page.next), 200);
      } catch {
        if (!signal.aborted)
          setScan({
            ...progress,
            running: false,
            warning: "Inventory check interrupted. Check your connection and retry.",
          });
      }
    }
    timer = setTimeout(() => void step(null), 0);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, request, staffId]);
  return { scan, start };
}

export type MediaScan = typeof idle;

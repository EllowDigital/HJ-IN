import { createContext, useContext, useEffect, useRef, useState } from "react";

export const WorkspaceScope = createContext({ staffId: "", page: "" });

/** Group edit URLs by screen, never by article, query string, or search text. */
export function workspacePage(pathname: string) {
  return pathname
    .replace(/[?#].*$/, "")
    .replace(/\/$/, "")
    .replace(/\/articles\/[^/]+\/(edit|preview)$/, "/articles/$1");
}

// Only allow enumerated display choices. Storage is optional and never grants access.
function read(key: string, legacy?: string) {
  if (!key || typeof window === "undefined") return null;
  try {
    return localStorage.getItem(key) ?? (legacy ? localStorage.getItem(legacy) : null);
  } catch {
    return null;
  }
}

export function useWorkspacePreference<const T extends string>(
  name: string,
  choices: readonly T[],
  fallback: NoInfer<T>,
  options: { legacy?: string; sidebarOwner?: string } = {},
) {
  const scope = useContext(WorkspaceScope);
  const staff = options.sidebarOwner ?? scope.staffId;
  const page = options.sidebarOwner !== undefined ? "workspace" : scope.page;
  const key = staff ? `hj:cms:${staff}:${page}:${name}` : "";
  const legacy = options.legacy;
  // This hook runs inside the client-only staff layout. Initialize before loading a report.
  const [stored, setStored] = useState(() => ({ key, value: read(key, legacy) }));
  const current = stored.key === key ? stored.value : read(key, legacy);
  const value = choices.find((item) => item === current) ?? fallback;

  useEffect(() => {
    const latest = read(key, legacy);
    setStored((previous) =>
      previous.key === key && previous.value === latest ? previous : { key, value: latest },
    );
    if (!key) return;
    // Adopt the old device setting once, without sharing subsequent changes across accounts.
    if (legacy) {
      try {
        const previous = localStorage.getItem(legacy);
        if (previous !== null) {
          if (localStorage.getItem(key) === null) localStorage.setItem(key, previous);
          localStorage.removeItem(legacy);
        }
      } catch {
        // The current tab can still change its layout.
      }
    }
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) setStored({ key, value: read(key) });
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key, legacy]);

  function choose(next: T) {
    if (!choices.includes(next)) return;
    setStored({ key, value: next });
    if (!key) return;
    try {
      localStorage.setItem(key, next);
    } catch {
      // Keep the choice in React state if local storage is disabled or full.
    }
    window.dispatchEvent(
      new CustomEvent("hj-choice", { detail: { staff, page, choice: name, value: next } }),
    );
  }
  return [value, choose] as const;
}

const layouts = ["grid", "table", "list", "compact"] as const;
export type WorkspaceLayout = (typeof layouts)[number];

export function useWorkspaceLayout(name: string, initial: WorkspaceLayout) {
  return useWorkspacePreference(
    name,
    layouts,
    initial,
    name === "media" ? { legacy: "hj-media-view" } : {},
  );
}

export function useSyncPreferences(
  staffId: string,
  enabled: boolean,
  choices?: import("@/lib/cms/desk").Preference[],
) {
  // The periodic staff refresh must not overwrite choices waiting for a server acknowledgement.
  const pending = useRef(new Map<string, { value: string; saved: boolean }>());
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    if (!staffId || !enabled) return;
    for (const row of choices ?? []) {
      const key = "hj:cms:" + staffId + ":" + row.page + ":" + row.choice;
      const change = pending.current.get(key);
      if (change) {
        if (!change.saved || row.value !== change.value) continue;
        pending.current.delete(key);
      }
      try {
        if (localStorage.getItem(key) !== row.value) {
          localStorage.setItem(key, row.value);
          window.dispatchEvent(new StorageEvent("storage", { key, newValue: row.value }));
        }
      } catch {
        /* device-only storage unavailable */
      }
    }
  }, [choices, staffId, enabled]);
  useEffect(() => {
    if (!staffId || !enabled) return;
    function save(e: Event) {
      const { staff, ...data } = (
        e as CustomEvent<import("@/lib/cms/desk").Preference & { staff: string }>
      ).detail;
      if (staff !== staffId) return;
      const key = "hj:cms:" + staff + ":" + data.page + ":" + data.choice;
      const change = { value: data.value, saved: false };
      pending.current.set(key, change);
      queue.current = queue.current
        .then(async () => {
          const { saveChoice } = await import("@/lib/cms/desk.functions");
          await saveChoice({ data: { ...data, owner: staff } });
          change.saved = true;
        })
        .catch(async () => {
          const { toast } = await import("sonner");
          toast.warning("Preference saved on this device only.");
        });
    }
    window.addEventListener("hj-choice", save);
    return () => window.removeEventListener("hj-choice", save);
  }, [staffId, enabled]);
}

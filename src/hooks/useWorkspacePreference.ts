import { createContext, useContext, useEffect, useState } from "react";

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

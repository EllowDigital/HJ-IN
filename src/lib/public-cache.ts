/** Do not serve a previously cached story after an editorial removal. */
export const publicPageHeaders = { "Cache-Control": "no-store" };
export function notifyPublicationChange() {
  if (typeof window === "undefined" || !("BroadcastChannel" in window)) return;
  try {
    const updates = new BroadcastChannel("hj-publication");
    updates.postMessage("changed");
    updates.close();
  } catch {
    /* Local invalidation still works in restricted browser contexts. */
  }
}

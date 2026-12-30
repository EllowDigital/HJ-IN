let requested = false;

/** Loads the browser Auth client on demand so readers of public pages never download it. */
export async function loadStaffClient() {
  requested = true;
  return (await import("@/integrations/supabase/public-client")).supabase;
}

/** Staff requests start on /admin or behind the staff route guard, which loads the client first. */
export const usesStaffClient = () =>
  requested || (typeof window !== "undefined" && /^\/admin(?:\/|$)/.test(window.location.pathname));

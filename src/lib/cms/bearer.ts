import { createMiddleware } from "@tanstack/react-start";
import { loadStaffClient, usesStaffClient } from "./staff-client";

export const attachStaffBearer = createMiddleware({ type: "function" }).client(async ({ next }) => {
  if (!usesStaffClient()) return next();
  const supabase = await loadStaffClient();
  const { data } = await supabase.auth.getSession();
  return next({
    headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {},
  });
});

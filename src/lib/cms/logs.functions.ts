import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import { auditCount, clearAuditHistory } from "./logs.server";

export const getAuditLogCount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const role = await requireStaff(context.supabase, context.userId, true);
    return { canClear: role === "super_admin", count: await auditCount(context.supabase) };
  });

export const clearAuditLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ confirmed: z.literal(true), expectedCount: z.number().int().positive() }))
  .handler(async ({ context, data }) =>
    clearAuditHistory(context.supabase, context.userId, data.expectedCount, async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      return supabaseAdmin;
    }),
  );

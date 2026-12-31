import { newsroomEnabled } from "./desk.server";
import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import { control } from "./control.server";
import { removeFile } from "./cleanup.server";

export const trashContents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireStaff(context.supabase, context.userId, true);
    setResponseHeader("Cache-Control", "private, no-store");
    const items: { id: string; version: string }[] = [];
    for (let start = 0; start <= 5000; start += 250) {
      const { data, error } = await context.supabase
        .from("articles")
        .select("id,updated_at")
        .in("language", newsroomEnabled() ? ["hi", "en"] : ["hi"])
        .not("trashed_at", "is", null)
        .order("id")
        .range(start, start + 249);
      if (error) throw new Error("Trash could not be checked.");
      items.push(...data.map((a) => ({ id: a.id, version: a.updated_at })));
      if (items.length > 5000)
        throw new Error("More than 5,000 articles. Delete smaller selections first.");
      if (data.length < 250) break;
    }
    return items;
  });
export const purgeTrash = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      items: z
        .array(z.object({ id: z.string().uuid(), version: z.string().datetime({ offset: true }) }))
        .min(1)
        .max(5000),
      empty: z.boolean(),
      withMedia: z.boolean(),
      confirmation: z.literal("DELETE"),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId, true);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await control(supabaseAdmin, "hj_purge_trash", {
      _actor: context.userId,
      _items: data.items,
      _empty: data.empty,
      _with_media: data.withMedia,
    });
    if (result.error)
      throw new Error("Trash changed or permission denied. Refresh and confirm again.");
    const { deleted, media, kept } = z
      .object({ deleted: z.number(), media: z.array(z.string().uuid()), kept: z.number() })
      .parse(result.data);
    // Keep each request bounded. Only IDs claimed by this transaction can be continued.
    const attempts = await Promise.allSettled(
      media.slice(0, 4).map((id) => removeFile(supabaseAdmin, context.userId, id)),
    );
    return {
      deleted,
      kept,
      pending: attempts.filter((r) => r.status === "rejected").length,
      remaining: media.slice(4),
    };
  });

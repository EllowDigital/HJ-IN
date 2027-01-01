import { hasRight } from "./permissions";
import { newsroomEnabled } from "./desk.server";
import { publicationName, publicationTagline } from "@/lib/brand";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireStaff } from "./staff.server";
import { hindiPublicationFields, publicationSchema } from "../publication-settings";
export { publicationSchema } from "../publication-settings";
export const getSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireStaff(context.supabase, context.userId, true);
    const { data, error } = await context.supabase
      .from("site_settings")
      .select("setting_value,logo_media_id,favicon_media_id,updated_at")
      .eq("setting_key", "publication")
      .maybeSingle();
    if (error) throw new Error("Settings unavailable.");
    return {
      version: data?.updated_at ?? null,
      ...publicationSchema.parse(
        data?.setting_value
          ? {
              ...hindiPublicationFields(data.setting_value),
              logo_media_id: data.logo_media_id,
              favicon_media_id: data.favicon_media_id,
            }
          : {
              name_hi: publicationName,

              tagline: publicationTagline,
              contact_email: "",
              contact_phone: "",
              address: "",

              seo_description: "",
              footer: "",
            },
      ),
    };
  });
export const saveSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    publicationSchema.extend({ version: z.string().datetime({ offset: true }).nullable() }),
  )
  .handler(async ({ context, data }) => {
    await requireStaff(context.supabase, context.userId, true);
    const { version, logo_media_id, favicon_media_id, ...settings } = data;
    const { data: prior, error: readError } = await context.supabase
      .from("site_settings")
      .select("setting_value,updated_at")
      .eq("setting_key", "publication")
      .maybeSingle();
    if (readError) throw new Error("Settings unavailable.");
    if ((prior?.updated_at ?? null) !== version)
      throw new Error(
        "Publication settings have changed. Reload the latest version before saving.",
      );
    const retained = (prior?.setting_value ?? {}) as Record<
      string,
      import("@/integrations/supabase/types").Json
    >;
    const row = {
      setting_key: "publication",
      setting_value: {
        ...retained,
        ...settings,
        address_hi: settings.address,
        address: retained["address"] ?? settings.address,
        tagline_hi: settings.tagline,
        tagline: retained["tagline"] ?? settings.tagline,
      },
      logo_media_id,
      favicon_media_id,
    };
    const table = context.supabase.from("site_settings");
    const result = await (
      version
        ? table.update(row).eq("setting_key", "publication").eq("updated_at", version)
        : table.insert(row)
    )
      .select("updated_at")
      .maybeSingle();
    if (result.error || !result.data)
      throw new Error("Settings changed or could not be saved. Refresh and try again.");
    return { ...data, version: result.data.updated_at };
  });
export const analyticsData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ from: z.string().date(), to: z.string().date() }))
  .handler(async ({ context, data }) => {
    const role = await requireStaff(context.supabase, context.userId);
    if (!hasRight(role, "analytics") && (newsroomEnabled() || role !== "editor"))
      throw new Error("Editorial permission required.");
    if (
      new Date(data.to).getTime() - new Date(data.from).getTime() > 90 * 86400000 ||
      data.to < data.from
    )
      throw new Error("Choose a date range of up to 90 days.");
    const range = { _from: data.from, _to: data.to };
    const [{ data: report, error }, { data: activity, error: activityError }] = await Promise.all([
      context.supabase.rpc("editorial_analytics", range),
      context.supabase.rpc("editorial_activity", range),
    ]);
    if (error) throw new Error("Analytics could not be loaded.");
    if (activityError) throw new Error("Activity analytics could not be loaded.");
    const totals = z.array(z.object({ activity: z.string(), count: z.number() })).parse(activity);
    const parsed = z
      .object({
        daily: z.array(z.object({ date: z.string(), views: z.number() })),
        top: z.array(
          z.object({
            id: z.string(),
            title: z.string(),
            category_id: z.string(),
            views: z.number(),
          }),
        ),
        categories: z.array(z.object({ id: z.string(), name_hi: z.string(), views: z.number() })),
        publication: z.array(z.object({ date: z.string(), articles: z.number() })),
      })
      .parse(report);
    return { ...parsed, activity: totals };
  });

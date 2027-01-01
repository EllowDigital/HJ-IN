import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { StaffRole } from "./permissions";

// Keep the additive release contract local until Lovable regenerates Database.
type Operations = {
  hj_staff_action: {
    _target: string;
    _assignment: string | null;
    _version: string | null;
    _action: "set" | "remove" | "suspend";
    _active: boolean;
    _role: StaffRole;
  };
  hj_save_profile: {
    _target: string;
    _version: string;
    _name: string;
    _designation: string;
    _phone: string;
    _bio: string;
    _location: string;
    _photo: string | null;
  };
  hj_clear_audit: Record<never, never>;
  hj_purge_trash: {
    _items: { id: string; version: string }[];
    _empty: boolean;
    _with_media: boolean;
  };
  hj_claim_media: { _id: string };
  hj_media_removal: { _id: string; _version: number; _missing: boolean; _asset_id: string };
  hj_image_change: {
    _id: string;
    _version: number;
    _hash: string;
    _restore: boolean;
    _token: string;
    _action: "reserve" | "resume" | "commit" | "release";
    _asset: Record<string, unknown> | null;
  };
  hj_finish_media: { _id: string; _asset_id: string };
};
export type NewsClient = SupabaseClient<Database>;
export function control<K extends keyof Operations>(
  db: NewsClient,
  name: K,
  args: Operations[K] & { _actor: string },
) {
  return db.rpc(name as never, args as never) as unknown as PromiseLike<{
    data: unknown;
    error: { code: string } | null;
  }>;
}

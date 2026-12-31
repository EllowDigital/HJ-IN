import type { SupabaseClient } from "@supabase/supabase-js";
import type { NewsClient } from "./control.server";
import {
  byline,
  storyResult,
  type Task,
  type Preference,
  type Notice,
  type HistoryEvent,
} from "./desk";
import { type StaffRole, rights, optionalRights } from "./permissions";
import type { articleInputSchema } from "./article-input";
import type { z } from "zod";
import type { Json } from "@/integrations/supabase/types";

export function newsroomEnabled() {
  return process.env["NEWSROOM_V2"] === "true";
}
export function requireNewsroom() {
  if (!newsroomEnabled()) throw new Error("This newsroom release is not enabled.");
}
type Table<T> = { Row: T; Insert: Partial<T>; Update: Partial<T>; Relationships: [] };
type PermissionRow = {
  user_id: string;
  permission: (typeof optionalRights)[number];
  allowed: boolean;
};
type Working = Omit<
  z.infer<typeof articleInputSchema>,
  "id" | "expected_updated_at" | "status" | "content" | "published_at" | "scheduled_at"
> & { content: Json };
type Tables = {
  hj_preferences: Table<Preference & { user_id: string; updated_at: string }>;
  hj_permissions: Table<PermissionRow>;
  hj_notifications: Table<Notice & { user_id: string }>;
  hj_events: Table<HistoryEvent>;
  hj_desk: Table<Task>;
  hj_versions: Table<{
    article_id: string;
    actor: string;
    revision: number;
    saved_at: string;
    body: Working;
  }>;
  article_authors: Table<{
    article_id: string;
    author_id: string;
    credit: string;
    visible: boolean;
    position: number;
  }>;
  hj_contacts: Table<{ author_id: string; email: string | null; show_email: boolean }>;
  hj_version_media: Table<{ article_id: string; revision: number; media_id: string }>;
};
export function deskDb(client: NewsClient) {
  return client as unknown as SupabaseClient<{
    public: { Tables: Tables; Views: Record<never, never>; Functions: Record<never, never> };
  }>;
}
export async function service() {
  requireNewsroom();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}
export async function developer() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("staff_bootstrap")
    .select("completed_user_id")
    .eq("id", true)
    .single();
  if (error || !data?.completed_user_id) throw new Error("Cannot verify newsroom ownership.");
  return data.completed_user_id;
}
export async function protectOwner(id: string) {
  if (id === (await developer())) throw new Error("The original Developer is protected.");
}
export function effective(role: StaffRole, overrides: PermissionRow[]) {
  const permissions = new Set<string>(rights[role]);
  if (role === "editor" || role === "managing_editor")
    for (const row of overrides)
      if (optionalRights.includes(row.permission)) {
        if (row.allowed) permissions.add(row.permission);
        else permissions.delete(row.permission);
      }
  return [...permissions];
}
export async function deskAccess(client: NewsClient, role: StaffRole, userId: string) {
  const db = deskDb(client);
  const [prefs, perms, count] = await Promise.all([
    db.from("hj_preferences").select("page,choice,value").eq("user_id", userId),
    db.from("hj_permissions").select("*").eq("user_id", userId),
    db
      .from("hj_notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("read_at", null),
  ]);
  if (prefs.error || perms.error || count.error) throw new Error("Newsroom access unavailable.");
  return {
    choices: prefs.data,
    permissions: effective(role, perms.data),
    unread: count.count ?? 0,
  };
}
export async function workingCopy(client: NewsClient, id: string) {
  const result = await deskDb(client).from("hj_desk").select("*").eq("article_id", id).single();
  if (result.error || !result.data) throw new Error("This story is not assigned to you.");
  const task = result.data;
  const db = deskDb(await service());
  const [version, authors] = await Promise.all([
    db
      .from("hj_versions")
      .select("body,actor")
      .eq("article_id", id)
      .eq("revision", task.revision)
      .maybeSingle(),
    db.from("article_authors").select("*").eq("article_id", id).order("position"),
  ]);
  if (version.error || authors.error || (task.revision && !version.data))
    throw new Error("The working version is unavailable.");
  const body = version.data?.body;
  return {
    task,
    lastEditor: version.data?.actor,
    body,
    credits: byline.parse(
      body?.credits ??
        authors.data.map((c) => ({ id: c.author_id, kind: c.credit, visible: c.visible })),
    ),
  };
}
export async function act(userId: string, action: string, payload: object) {
  const db = await service();
  const { data, error } = await db.rpc(
    "hj_story" as never,
    { _actor: userId, _action: action, _payload: payload } as never,
  );
  if (error) {
    if (error.code === "40001")
      throw new Error("Story changed elsewhere. Copy your edits and reload.");
    if (error.code === "23505")
      throw new Error("Duplicate URL slug or translation. Check the other edition.");
    if (error.code === "55P03") throw new Error("Another editor holds a ten-minute lock.");
    const reasons = [
      "Independent approval required",
      "Byline is locked",
      "Link an author first",
      "Feedback required",
      "Approval or recorded override required",
      "Inactive author",
      "Invalid credits",
      "Invalid schedule",
      "Missing media",
      "Withdraw the schedule first",
      "Assignment required",
      "Save a working version first",
      "Submission unavailable",
      "Write the story first",
    ];
    throw new Error(
      reasons.includes(error.message)
        ? error.message
        : "Action unavailable. Refresh and check the assignment, stage and permissions.",
    );
  }
  return storyResult.parse(data);
}

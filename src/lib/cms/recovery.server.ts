import { authMessages } from "../../../supabase/functions/_shared/auth-mail";
import { privatePasswordDestination } from "./bootstrap";
import type { NewsClient } from "./control.server";
import { deskDb, newsroomEnabled } from "./desk.server";
import { staffRoles } from "./permissions";
import { sendEmail, ProviderError } from "./resend.server";
import { requestBucket } from "@/lib/public-submissions.server";
import { SITE_ORIGIN } from "@/lib/site-url";

const unavailable = "Password reset email is temporarily unavailable.";
export function recoveryConfiguration() {
  const project = process.env["SUPABASE_URL"];
  if (!project?.startsWith("https://") || !process.env["RESEND_API_KEY"]?.trim())
    throw new Error(unavailable);
  return project;
}

// Reuse the service-only low-volume request budget with distinct hourly hashes.
// Customer addresses and link hashes never enter the bucket or editorial mail log.
export async function recoverySlot(db: NewsClient, slot: number) {
  const result = await db.rpc("allow_public_request", { _operation: "contact", _slot: slot });
  if (result.error) throw new Error(unavailable);
  return result.data === true;
}

// Self-service supplies only the address. The staff action additionally binds the
// target UUID after checking who can administer that account.
export async function sendRecovery(db: NewsClient, address: string, target?: string) {
  const project = recoveryConfiguration();
  const email = address.trim().toLowerCase();
  if (!(await recoverySlot(db, await requestBucket("recovery-email:" + email)))) return "limited";
  const profile = await db
    .from("profiles")
    .select("id")
    .eq("email", email)
    .eq("is_active", true)
    .maybeSingle();
  if (profile.error) throw new Error(unavailable);
  if (!profile.data || (target && profile.data.id !== target)) return "skipped";
  const id = profile.data.id;
  const role = await db.from("user_roles").select("role").eq("user_id", id).maybeSingle();
  if (role.error) throw new Error(unavailable);
  if (!role.data || !staffRoles.includes(role.data.role)) return "skipped";
  const redirectTo = privatePasswordDestination(SITE_ORIGIN);
  const generated = await db.auth.admin.generateLink({
    type: "recovery",
    email,
    options: { redirectTo },
  });
  const { user, properties } = generated.data;
  if (
    generated.error ||
    user?.id !== id ||
    user.email?.toLowerCase() !== email ||
    properties?.verification_type !== "recovery" ||
    !properties.hashed_token
  )
    throw new Error(unavailable);
  const preference = newsroomEnabled()
    ? await deskDb(db)
        .from("hj_preferences")
        .select("value")
        .eq("user_id", id)
        .eq("page", "/admin/profile")
        .eq("choice", "language")
        .maybeSingle()
    : null;
  const [message] = authMessages(
    {
      user: { email, user_metadata: user.user_metadata },
      email_data: {
        email_action_type: "recovery",
        token_hash: properties.hashed_token,
        redirect_to: redirectTo,
      },
    },
    project,
    preference?.data?.value,
  );
  if (!message) throw new Error(unavailable);
  const key = crypto.randomUUID();
  try {
    await sendEmail(message, key);
  } catch (error) {
    // Reuse both the same one-time link and provider key for a transient failure.
    if (!(error instanceof ProviderError && error.retry)) throw new Error(unavailable);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await sendEmail(message, key);
  }
  return "accepted";
}

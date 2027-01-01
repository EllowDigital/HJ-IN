import { workerAuthorization } from "../../src/lib/cms/mail-auth.server";
import { website } from "../../supabase/functions/_shared/email-layout";

// Scheduled functions run on published Netlify builds. No public cron token.
export const config = { schedule: "* * * * *" };
export default async function run() {
  if (
    process.env["CONTEXT"] !== "production" ||
    process.env["NEWSROOM_V2"] !== "true" ||
    process.env["MAIL_ENABLED"] === "false" ||
    !process.env["RESEND_API_KEY"]
  )
    return;
  const authorization = workerAuthorization();
  if (!authorization) throw new Error("Mail scheduler credentials unavailable.");
  const response = await fetch(website + "/api/mail-worker", {
    method: "POST",
    headers: { authorization },
    redirect: "error",
    signal: AbortSignal.timeout(21000),
  });
  if (!response.ok) throw new Error("Mail worker unavailable.");
}

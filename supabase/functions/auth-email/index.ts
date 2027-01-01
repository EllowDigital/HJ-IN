import { limitedBody } from "../_shared/limited-body.ts";
import { Resend } from "npm:resend@6.51.3";
import { Webhook } from "npm:standardwebhooks@1.0.0";
import { authMessages, dispatchAuth } from "../_shared/auth-mail.ts";

function failure(status: number) {
  return Response.json(
    { error: { http_code: status, message: "Authentication email could not be sent." } },
    { status },
  );
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return failure(405);
  const project = Deno.env.get("SUPABASE_URL");
  const role = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const key = Deno.env.get("RESEND_API_KEY");
  if (!project || !role || !key) return failure(503);
  const id = request.headers.get("webhook-id");
  const timestamp = request.headers.get("webhook-timestamp");
  if (
    !id ||
    !timestamp ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
    !request.headers.get("webhook-signature")
  )
    return failure(401);
  try {
    const body = await limitedBody(request, 65536);
    if (body === null) return failure(413);
    const headers = {
      apikey: role,
      Authorization: "Bearer " + role,
      "Content-Type": "application/json",
    };
    const secret = await fetch(project + "/rest/v1/rpc/hj_auth_hook_key", {
      method: "POST",
      headers,
      body: "{}",
      signal: AbortSignal.timeout(1800),
    });
    if (!secret.ok) return failure(503);
    const credential = await secret.json();
    if (typeof credential !== "string" || !/^v1,whsec_[A-Za-z0-9+/=]{24,}$/.test(credential))
      return failure(503);
    let event;
    try {
      event = new Webhook(credential.slice("v1,whsec_".length)).verify(
        body,
        Object.fromEntries(request.headers),
      ) as Parameters<typeof authMessages>[0] & { user: { id: string } };
    } catch {
      return failure(401);
    }
    const profileId = event.user.id;
    let lang: string | undefined;
    if (/^[\da-f-]{36}$/i.test(profileId)) {
      // Auth may be running before the newsroom release or during initial provisioning.
      const prefs = await fetch(
        project +
          "/rest/v1/hj_preferences?select=value&page=eq.%2Fadmin%2Fprofile&choice=eq.language&user_id=eq." +
          profileId +
          "&limit=1",
        { headers, signal: AbortSignal.timeout(1000) },
      ).catch(() => null);
      if (prefs?.ok) lang = (await prefs.json())[0]?.value;
    }
    const messages = authMessages(event, project, lang);
    await dispatchAuth(new Resend(key), messages, id);
    return Response.json({});
  } catch {
    return failure(503);
  }
});

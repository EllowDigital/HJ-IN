import { createHmac, timingSafeEqual } from "node:crypto";

export function equal(a: string, b: string) {
  const one = Buffer.from(a),
    two = Buffer.from(b);
  return one.length === two.length && timingSafeEqual(one, two);
}
// Independent purposes, existing server-only key material. Never send the platform key to a worker URL.
function scopedSecret(purpose: string) {
  const key = process.env["SERVICE_ROLE_KEY"];
  if (!key || key.length < 32) return null;
  return createHmac("sha256", key)
    .update("hindustan-janmat/mail/v1/" + purpose)
    .digest("base64url");
}
export function linkSecret() {
  const previous = process.env["MAIL_LINK_SECRET"];
  if (previous) return previous.length >= 32 ? previous : null;
  return scopedSecret("subscription");
}
export function workerAuthorization(now = Date.now()) {
  const key = scopedSecret("queue");
  if (!key) return null;
  const minute = Math.floor(now / 60000);
  return (
    "HJ " +
    minute +
    "." +
    createHmac("sha256", key)
      .update("POST /api/mail-worker " + minute)
      .digest("base64url")
  );
}
export function authorizedWorker(request: Request, now = Date.now()) {
  const value = request.headers.get("authorization");
  if (!value || request.method !== "POST") return false;
  const legacy = process.env["MAIL_JOB_TOKEN"];
  if (legacy && legacy.length >= 32 && legacy !== linkSecret() && equal(value, "Bearer " + legacy))
    return true;
  return [now, now - 60000].some((stamp) => {
    const auth = workerAuthorization(stamp);
    return auth !== null && equal(auth, value);
  });
}

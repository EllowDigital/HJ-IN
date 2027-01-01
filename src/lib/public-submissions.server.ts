import { getRequest, getRequestHeader } from "@tanstack/react-start/server";
export async function publicRequestSlot(scope = "") {
  const host = new URL(getRequest().url).hostname;
  const address =
    (process.env["NETLIFY"] === "true"
      ? getRequestHeader("x-nf-client-connection-ip")
      : getRequestHeader("cf-connecting-ip")) ??
    (host === "localhost" || host === "127.0.0.1" ? "local-preview" : null);
  if (!address) throw new Error("Public submissions are temporarily unavailable.");
  return requestBucket(scope + address);
}
export async function requestBucket(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${new Date().toISOString().slice(0, 13)}:${value}`),
  );
  return new DataView(bytes).getUint16(0) % 8192;
}

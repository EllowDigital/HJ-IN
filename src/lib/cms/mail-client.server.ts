import type { Outgoing, ResendClient, Result } from "./resend.server";

// Preserve single sends on existing installations until the SDK can be installed.
// This is selected at build time. A failed send never switches transports.
export const sdkInstalled: boolean = false;
export function mailClient(): {
  sdk: ResendClient | null;
  send: (message: Outgoing, key: string) => Promise<Result>;
} {
  return {
    sdk: null,
    async send(message, key) {
      const { scheduledAt, ...payload } = message;
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + process.env["RESEND_API_KEY"],
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({ ...payload, ...(scheduledAt ? { scheduled_at: scheduledAt } : {}) }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return { data: null, error: { statusCode: response.status } };
      return { data: await response.json(), error: null };
    },
  };
}

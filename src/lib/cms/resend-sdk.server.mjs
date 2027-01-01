import { Resend } from "resend";

export const sdkInstalled = true;
export function mailClient() {
  const sdk = new Resend(process.env.RESEND_API_KEY);
  return {
    sdk,
    send: (message, idempotencyKey) => sdk.emails.send(message, { idempotencyKey }),
  };
}

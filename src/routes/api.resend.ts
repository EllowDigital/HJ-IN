import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/resend")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/lib/cms/mail.server")).webhook(request),
    },
  },
});

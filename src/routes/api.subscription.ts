import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/subscription")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/lib/cms/mail.server")).consentRequest(request),
      POST: async ({ request }) => (await import("@/lib/cms/mail.server")).consentRequest(request),
    },
  },
});

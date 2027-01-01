import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/mail-worker")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/lib/cms/mail.server")).mailWorker(request),
    },
  },
});

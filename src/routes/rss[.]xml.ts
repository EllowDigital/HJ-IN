import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/rss.xml")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/data/feeds.server")).feed("rss", request),
    },
  },
});

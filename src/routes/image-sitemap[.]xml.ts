import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/image-sitemap.xml")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/data/feeds.server")).feed("image", request),
    },
  },
});

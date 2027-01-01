import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/share/$image")({
  server: {
    handlers: {
      GET: async ({ params }) =>
        (await import("@/data/share-image.server")).shareImage(params.image),
      HEAD: async ({ params }) =>
        (await import("@/data/share-image.server")).shareImage(params.image, true),
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { MediaLibrary } from "@/components/cms/media/MediaLibrary";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/_authenticated/admin/media")({
  ssr: false,
  head: () => adminHead("Media library"),
  component: MediaLibrary,
});

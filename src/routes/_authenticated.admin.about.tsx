import { createFileRoute } from "@tanstack/react-router";
import { AboutAdmin } from "@/components/cms/workspace/AboutAdmin";
import { adminHead } from "@/lib/cms/metadata";

export const Route = createFileRoute("/_authenticated/admin/about")({
  ssr: false,
  head: () => adminHead("About"),
  component: AboutAdmin,
});

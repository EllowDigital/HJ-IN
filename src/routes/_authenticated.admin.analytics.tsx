import { createFileRoute } from "@tanstack/react-router";
import { AnalyticsPage } from "@/components/cms/analytics/AnalyticsPage";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/_authenticated/admin/analytics")({
  head: () => adminHead("Analytics"),
  component: AnalyticsPage,
});

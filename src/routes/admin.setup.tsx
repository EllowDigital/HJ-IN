import { createFileRoute, redirect } from "@tanstack/react-router";
import { canStartSetup } from "@/lib/cms/bootstrap.functions";
import { FirstAdminSetup } from "@/components/cms/auth/FirstAdminSetup";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/admin/setup")({
  beforeLoad: async () => {
    if (!(await canStartSetup())) throw redirect({ to: "/admin/login", replace: true });
  },
  head: () => adminHead("Staff access"),
  component: FirstAdminSetup,
});

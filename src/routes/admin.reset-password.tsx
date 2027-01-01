import { createFileRoute } from "@tanstack/react-router";
import { AuthForm } from "@/components/cms/auth/AuthForm";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/admin/reset-password")({
  headers: () => ({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" }),
  head: () => adminHead("Reset password"),
  component: () => <AuthForm mode="reset" />,
});

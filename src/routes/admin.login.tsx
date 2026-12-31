import { createFileRoute } from "@tanstack/react-router";
import { AuthForm } from "@/components/cms/auth/AuthForm";
import { adminHead } from "@/lib/cms/metadata";
export const Route = createFileRoute("/admin/login")({
  head: () => adminHead("Sign in"),
  component: () => <AuthForm mode="login" />,
});

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminWorkspace } from "@/components/cms/workspace/AdminWorkspace";

const access = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/cms/access.functions", () => ({ getStaffAccess: access }));
vi.mock("@/integrations/supabase/public-client", () => ({ supabase: {} }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

async function openWorkspace(role: string) {
  access.mockResolvedValue({ role, profile: { id: "reporter", full_name: "Editor" } });
  const root = createRootRoute({
    component: () => (
      <AdminWorkspace>
        <h1>Editor</h1>
      </AdminWorkspace>
    ),
  });
  const route = createRoute({ getParentRoute: () => root, path: "/admin/articles/new" });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ["/admin/articles/new"] }),
  });
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  // The loading skeleton also has an aside. Wait for the authorized menu.
  await screen.findByRole("navigation", { name: "CMS" });
  return within(screen.getByRole("complementary"));
}

describe("Newsroom navigation", () => {
  it("highlights only the current destination and remembers the compact sidebar", async () => {
    localStorage.setItem("hj:sidebar", "full");
    const sidebar = await openWorkspace("admin");
    expect(sidebar.getByRole("link", { name: "Staff" })).toBeInTheDocument();
    expect(sidebar.getByRole("link", { name: "Analytics" })).toBeInTheDocument();
    const current = sidebar.getByRole("link", { current: "page" });
    expect(current).toHaveAccessibleName("New article");
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    const toggle = screen.getByRole("button", { name: "Expand sidebar" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(localStorage.getItem("hj:cms:reporter:workspace:sidebar")).toBe("compact");
    expect(localStorage.getItem("hj:sidebar")).toBeNull();
    expect(sidebar.getByRole("link", { name: "Media library" })).toBeInTheDocument();
  });

  it("keeps the same role restrictions in the sidebar and drawer", async () => {
    const sidebar = await openWorkspace("journalist");
    expect(sidebar.queryByRole("link", { name: "Staff" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const menu = within(await screen.findByRole("dialog", { name: "Newsroom navigation" }));
    expect(menu.queryByRole("link", { name: "Staff" })).not.toBeInTheDocument();
    expect(menu.queryByRole("link", { name: "Analytics" })).not.toBeInTheDocument();
    expect(menu.getByRole("link", { name: "My profile" })).toBeInTheDocument();
    fireEvent.click(menu.getByRole("link", { name: "New article" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

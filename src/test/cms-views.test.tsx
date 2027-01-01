import { useState, type ReactNode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import NewsroomDashboard from "@/components/cms/workspace/NewsroomDashboard";
import { CMSViewSwitch } from "@/components/cms/workspace/WorkspaceUI";
import { WorkspaceScope, workspacePage, useWorkspaceLayout } from "@/hooks/useWorkspacePreference";

const fetchOverview = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/cms/records.functions", () => ({ dashboardData: fetchOverview }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  vi.clearAllMocks();
});

function Views() {
  const [view, setView] = useState("grid");
  return (
    <CMSViewSwitch
      label="Library view"
      options={[
        { value: "grid", label: "Grid" },
        { value: "list", label: "List" },
        { value: "compact", label: "Compact" },
      ]}
      value={view}
      onChange={setView}
    />
  );
}

describe("Workspace views", () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <WorkspaceScope.Provider value={{ staffId: "demo", page: "/admin/articles" }}>
      {children}
    </WorkspaceScope.Provider>
  );

  it("keeps editor preferences independent of story IDs, query terms and fragments", () => {
    expect(workspacePage("/admin/articles/story-id/edit/?q=private")).toBe("/admin/articles/edit");
    expect(workspacePage("/admin/articles/another/preview#title")).toBe("/admin/articles/preview");
    expect(workspacePage("/admin/articles/new")).toBe("/admin/articles/new");
  });

  it("ignores invalid choices and handles layout changes from other tabs", () => {
    const key = "hj:cms:demo:/admin/articles:articles";
    localStorage.setItem(key, "unknown");
    const { result } = renderHook(() => useWorkspaceLayout("articles", "table"), { wrapper });
    expect(result.current[0]).toBe("table");
    localStorage.setItem(key, "list");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    expect(result.current[0]).toBe("list");
    localStorage.clear();
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: null }));
    });
    expect(result.current[0]).toBe("table");
  });

  it("allows switching layouts even if the browser blocks storage", () => {
    const blocked = () => {
      throw new DOMException("Unavailable", "SecurityError");
    };
    vi.spyOn(localStorage, "getItem").mockImplementation(blocked);
    vi.spyOn(localStorage, "setItem").mockImplementation(blocked);
    const { result } = renderHook(() => useWorkspaceLayout("articles", "table"), { wrapper });
    act(() => result.current[1]("compact"));
    expect(result.current[0]).toBe("compact");
  });

  it("keeps a single tab stop and moves focus and selection together", () => {
    render(<Views />);
    const group = within(screen.getByRole("radiogroup", { name: "Library view" }));
    const selected = () => group.getByRole("radio", { checked: true });
    expect(selected()).toHaveAccessibleName("Grid");
    for (const [key, target] of [
      ["ArrowLeft", "Compact"],
      ["ArrowRight", "Grid"],
      ["ArrowDown", "List"],
      ["End", "Compact"],
      ["Home", "Grid"],
    ] as const) {
      fireEvent.keyDown(selected(), { key });
      expect(selected()).toHaveAccessibleName(target);
      expect(selected()).toHaveFocus();
      expect(group.getAllByRole("radio").filter((button) => button.tabIndex === 0)).toEqual([
        selected(),
      ]);
    }
  });

  it("changes dashboard lists without repeating articles or fetching the overview again", async () => {
    const shared = { id: "s", title: "Shared headline", article_number: 15 };
    fetchOverview.mockResolvedValue({
      role: "admin",
      views: 12,
      counts: [],
      totals: [],
      activity: [],
      recent: [
        { ...shared, status: "published", updated_at: "2026-12-30" },
        {
          id: "d",
          title: "Draft headline",
          article_number: 16,
          status: "draft",
          updated_at: "2026-12-30",
        },
      ],
      published: [{ ...shared, published_at: "2026-12-29" }],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NewsroomDashboard />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Draft headline")).toBeInTheDocument();
    expect(screen.getAllByText(shared.title)).toHaveLength(1);
    fireEvent.click(screen.getByRole("radio", { name: "Recently published" }));
    expect(screen.queryByText("Draft headline")).not.toBeInTheDocument();
    expect(screen.getAllByText(shared.title)).toHaveLength(1);
    expect(screen.getByRole("list", { name: "Recently published stories" })).toBeInTheDocument();
    expect(fetchOverview).toHaveBeenCalledTimes(1);
  });
});

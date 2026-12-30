import { useState, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import NewsroomDashboard from "@/components/cms/NewsroomDashboard";
import { CMSViewSwitch } from "@/components/cms/WorkspaceUI";

const fetchOverview = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/cms/records.functions", () => ({ dashboardData: fetchOverview }));

afterEach(() => {
  cleanup();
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

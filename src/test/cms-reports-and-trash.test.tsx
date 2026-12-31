import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnalyticsPage } from "@/components/cms/analytics/AnalyticsPage";
import { DailyChart } from "@/components/cms/analytics/AnalyticsCharts";
import { TrashActions } from "@/components/cms/records/TrashActions";
const api = vi.hoisted(() => ({ report: vi.fn(), trash: vi.fn(), remove: vi.fn(), file: vi.fn() }));
vi.mock("@/lib/cms/media.functions", () => ({ deleteMedia: api.file }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/cms/settings.functions", () => ({ analyticsData: api.report }));
vi.mock("@/lib/cms/trash.functions", () => ({ trashContents: api.trash, purgeTrash: api.remove }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("Analytics", () => {
  it("displays missing UTC days as zero and exposes the exact daily numbers", () => {
    render(
      <DailyChart
        from="2026-12-30"
        to="2027-01-01"
        title="Views"
        unit="views"
        events={[
          { date: "2026-12-30", value: 15 },
          { date: "2027-01-01", value: 2 },
        ]}
      />,
    );
    expect(screen.getByRole("img")).toHaveAccessibleName("Views, 17 views, peak 15");
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "1" } });
    expect(slider).toHaveAttribute("aria-valuetext", "2026-12-31, 0 views");
    fireEvent.click(screen.getByText("Daily figures"));
    expect(screen.getAllByRole("row")).toHaveLength(4);
    expect(screen.getByText("2027-01-01")).toBeVisible();
  });
  it("renders the zero baseline without inventing a peak", () => {
    render(
      <DailyChart
        from="2026-12-30"
        to="2026-12-30"
        title="Published"
        unit="articles"
        bars
        events={[]}
      />,
    );
    expect(screen.getByText(/No recorded articles/)).toBeVisible();
    expect(screen.getByRole("img")).toHaveAccessibleName("Published, 0 articles, peak 0");
    expect(screen.queryByRole("slider")).toBeNull();
  });
  it("refreshes both plots and rankings for a preset, and blocks invalid ranges", async () => {
    api.report.mockResolvedValue({
      daily: [],
      publication: [],
      activity: [],
      categories: [],
      top: [{ id: "id", title: "नगर", views: 8 }],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AnalyticsPage />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("नगर")).toBeVisible();
    expect(screen.getAllByRole("img")).toHaveLength(2);
    fireEvent.click(screen.getByText("Last 30 days"));
    await waitFor(() => expect(api.report).toHaveBeenCalledTimes(2));
    const { from, to } = api.report.mock.calls[1]![0].data;
    expect(Date.parse(to) - Date.parse(from)).toBe(29 * 86400000);
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Select a start");
    expect(api.report).toHaveBeenCalledTimes(2);
  });
});
describe("Trash confirmations", () => {
  const selection = [{ id: "first", version: "one" }];
  const mount = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TrashActions selection={selection} busy={false} onComplete={vi.fn()} />
      </QueryClientProvider>,
    );
  it("requires a typed confirmation and keeps media by default", async () => {
    api.remove.mockResolvedValue({ deleted: 1, kept: 0, pending: 0, remaining: [] });
    mount();
    fireEvent.click(screen.getByText("Delete selected forever"));
    const dialog = within(screen.getByRole("alertdialog"));
    expect(dialog.getByText("Delete permanently")).toBeDisabled();
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "DELETE" } });
    fireEvent.click(dialog.getByText("Delete permanently"));
    await waitFor(() =>
      expect(api.remove).toHaveBeenCalledExactlyOnceWith({
        data: { items: selection, empty: false, withMedia: false, confirmation: "DELETE" },
      }),
    );
  });
  it("continues only the explicitly approved media even after a provider failure", async () => {
    const remaining = ["five", "six", "seven", "eight", "nine"];
    api.remove.mockResolvedValue({ deleted: 1, kept: 1, pending: 0, remaining });
    api.file.mockRejectedValueOnce(new Error("Timed out")).mockResolvedValue({ ok: true });
    mount();
    fireEvent.click(screen.getByText("Delete selected forever"));
    const dialog = within(screen.getByRole("alertdialog"));
    fireEvent.click(dialog.getByRole("checkbox"));
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "DELETE" } });
    fireEvent.click(dialog.getByText("Delete permanently"));
    await waitFor(() => expect(api.file).toHaveBeenCalledTimes(5));
    expect(api.file.mock.calls.map((args) => args[0].data)).toEqual(
      remaining.map((id) => ({ id, confirmed: true })),
    );
  });
  it("confirms all pages separately and cancels without a write", async () => {
    api.trash.mockResolvedValue([...selection, { id: "second", version: "two" }]);
    mount();
    fireEvent.click(screen.getByText("Empty Trash"));
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText(/2 Hindi/)).toHaveTextContent("ignores active filters");
    fireEvent.click(dialog.getByText("Cancel"));
    expect(api.remove).not.toHaveBeenCalled();
  });
});

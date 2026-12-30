import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { RecordsPage } from "@/components/cms/RecordsPage";

const calls = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  save: vi.fn(),
  modify: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/lib/cms/trash.functions", () => ({ trashContents: vi.fn(), purgeTrash: vi.fn() }));
vi.mock("@/lib/cms/media.functions", () => ({ deleteMedia: vi.fn() }));
vi.mock("@/lib/cms/records.functions", () => ({
  changeStories: calls.modify,
  listRecords: calls.list,
  listCategoryOptions: vi.fn().mockResolvedValue([]),
  saveRecord: calls.save,
  deleteRecord: calls.remove,
  updateContact: calls.update,
}));

vi.mock("@/lib/cms/articles.functions", () => ({
  changeArticleTrash: vi.fn(),
  articleOptions: vi.fn().mockResolvedValue({ authors: [], categories: [], tags: [] }),
}));
vi.mock("@/lib/cms/access.functions", () => ({
  getStaffAccess: vi.fn().mockResolvedValue({ role: "editor" }),
}));
function wrap(client: QueryClient, table: "categories" | "tags" = "categories") {
  return (
    <QueryClientProvider client={client}>
      <RecordsPage table={table} title={table} />
    </QueryClientProvider>
  );
}

describe("CMS list navigation", () => {
  beforeEach(() => {
    calls.list.mockReset();
    calls.update.mockReset();
    calls.remove.mockReset();
    calls.modify.mockReset();
    calls.save.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("coalesces rapid search typing into one request for the final input", async () => {
    calls.list.mockResolvedValue({ rows: [], count: 0 });
    render(wrap(new QueryClient()));
    await waitFor(() => expect(calls.list).toHaveBeenCalledTimes(1));
    vi.useFakeTimers();
    const input = screen.getByRole("textbox", { name: "Search categories" });
    fireEvent.change(input, { target: { value: "L" } });
    fireEvent.change(input, { target: { value: "Lucknow" } });
    expect(calls.list).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(calls.list).toHaveBeenCalledTimes(2);
    expect(calls.list).toHaveBeenLastCalledWith({
      data: { table: "categories", page: 0, q: "Lucknow" },
    });
  });

  it("keeps existing records while the next search is pending", async () => {
    const client = new QueryClient();
    calls.list.mockResolvedValueOnce({
      rows: [{ id: "one", updated_at: "shown", name_hi: "Local desk" }],
      count: 1,
    });
    render(wrap(client));
    await screen.findByText("Local desk");
    calls.list.mockImplementation(() => new Promise(() => {}));
    fireEvent.change(screen.getByRole("textbox", { name: "Search categories" }), {
      target: { value: "city" },
    });
    await waitFor(() => expect(calls.list).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Local desk")).toBeInTheDocument();
    client.clear();
  });

  it("never reuses category records for the tags section", async () => {
    const client = new QueryClient();
    calls.list.mockResolvedValueOnce({
      rows: [{ id: "one", updated_at: "shown", name_hi: "Local desk" }],
      count: 1,
    });
    const view = render(wrap(client));
    await screen.findByText("Local desk");
    calls.list.mockImplementation(() => new Promise(() => {}));
    view.rerender(wrap(client, "tags"));
    await waitFor(() => expect(calls.list).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Local desk")).not.toBeInTheDocument();
    client.clear();
  });

  it("requests the selected article status before pagination", async () => {
    calls.list.mockResolvedValue({ rows: [], count: 0 });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecordsPage
          table="articles"
          title="Articles"
          articleFilters={{ q: "", status: "in_review", page: 3 }}
          onArticleFiltersChange={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(calls.list).toHaveBeenCalledWith({
        data: { table: "articles", page: 2, q: "", status: "in_review" },
      }),
    );
  });

  it("keeps the active filter count visible and preserves the list when expanding filters", async () => {
    calls.list.mockResolvedValue({ rows: [], count: 0 });
    const change = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecordsPage
          table="articles"
          title="Articles"
          articleFilters={{ q: "", status: "draft", page: 2, sort: "number" }}
          onArticleFiltersChange={change}
        />
      </QueryClientProvider>,
    );
    const filters = screen.getByRole("button", { name: "Filters and sorting, 2 active" });
    expect(filters).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(filters);
    expect(filters).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Published from")).toBeVisible();
    fireEvent.click(filters);
    expect(screen.getByLabelText("Published from")).not.toBeVisible();
    await waitFor(() => expect(calls.list).toHaveBeenCalledTimes(1));
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(change).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, status: "", sort: undefined }),
    );
  });

  it("shows contact-update failures and allows a retry without losing the message", async () => {
    calls.list.mockResolvedValue({
      rows: [
        { id: "message-one", subject: "Reader enquiry", updated_at: "current", status: "new" },
      ],
      count: 1,
    });
    calls.update.mockRejectedValueOnce(new Error("Message update failed."));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecordsPage table="contact_messages" title="Contact inbox" />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Mark read" }));
    await screen.findByRole("alert");
    expect(screen.getByText("Reader enquiry")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark read" })).toBeEnabled();
    calls.update.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: "Mark read" }));
    await waitFor(() => expect(calls.update).toHaveBeenCalledTimes(2));
    expect(calls.update).toHaveBeenLastCalledWith({
      data: { id: "message-one", version: "current", status: "read" },
    });
  });

  it("keeps the new tag open, reuses its saved ID and preserves a failed second edit", async () => {
    calls.list.mockResolvedValue({ rows: [], count: 0 });
    calls.save
      .mockResolvedValueOnce({ id: "saved-tag", updated_at: "returned" })
      .mockRejectedValueOnce(new Error("Tag is taken."));
    render(wrap(new QueryClient(), "tags"));
    fireEvent.click(await screen.findByRole("button", { name: "Add tag" }));
    const field = screen.getByLabelText("Name · Hindi");
    fireEvent.change(field, { target: { value: "नगर" } });
    fireEvent.change(screen.getByLabelText("URL slug"), { target: { value: "nagar" } });
    fireEvent.click(screen.getByRole("button", { name: "Save record" }));
    await screen.findByRole("heading", { name: "Edit tag" });
    await waitFor(() => expect(field).toBeEnabled());
    expect(field).toHaveValue("नगर");
    fireEvent.change(field, { target: { value: "शहर" } });
    fireEvent.click(screen.getByRole("button", { name: "Save record" }));
    await screen.findByText("Tag is taken.");
    expect(field).toHaveValue("शहर");
    expect(calls.save.mock.calls[1]?.[0].data.record).toMatchObject({
      id: "saved-tag",
      updated_at: "returned",
    });
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("keeps quick edit open and uses the returned concurrency version on a second save", async () => {
    calls.list.mockResolvedValue({
      rows: [
        {
          id: "one",
          status: "draft",
          title: "नगर समाचार",
          article_number: 1000,
          updated_at: "first",
        },
      ],
      count: 1,
    });
    calls.modify.mockResolvedValue({ count: 1, version: "second" });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecordsPage
          table="articles"
          title="Articles"
          articleFilters={{ q: "", page: 1, status: "" }}
          onArticleFiltersChange={vi.fn()}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Quick edit" }));
    const save = screen.getByRole("button", { name: "Save changes" });
    fireEvent.click(save);
    await waitFor(() => expect(calls.modify).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(save).toBeEnabled());
    expect(screen.getByRole("dialog")).toBeVisible();
    fireEvent.click(screen.getByLabelText("Featured"));
    fireEvent.click(save);
    await waitFor(() => expect(calls.modify).toHaveBeenCalledTimes(2));
    expect(calls.modify.mock.calls[1]?.[0].data).toMatchObject({
      id: "one",
      version: "second",
      is_featured: true,
    });
  });

  it("does not delete a record until its confirmation is accepted", async () => {
    calls.list.mockResolvedValue({
      rows: [{ id: "one", updated_at: "shown", name_hi: "Local desk" }],
      count: 1,
    });
    calls.remove.mockResolvedValue({ ok: true });
    render(wrap(new QueryClient()));
    fireEvent.click(await screen.findByRole("button", { name: "Delete record" }));
    expect(calls.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(calls.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete record" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
    await waitFor(() =>
      expect(calls.remove).toHaveBeenCalledExactlyOnceWith({
        data: { table: "categories", id: "one", version: "shown" },
      }),
    );
  });
});

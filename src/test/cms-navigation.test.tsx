import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { WorkspaceScope } from "@/hooks/useWorkspacePreference";
import { RecordsPage } from "@/components/cms/records/RecordsPage";

const calls = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  save: vi.fn(),
  modify: vi.fn(),
  reorder: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/lib/cms/trash.functions", () => ({ trashContents: vi.fn(), purgeTrash: vi.fn() }));
vi.mock("@/lib/cms/media.functions", () => ({ deleteMedia: vi.fn() }));
vi.mock("@/lib/cms/records.functions", () => ({
  changeStories: calls.modify,
  reorderCategories: calls.reorder,
  listRecords: calls.list,
  articleFilterOptions: vi.fn().mockResolvedValue({ authors: [], categories: [], tags: [] }),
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
    localStorage.clear();
    calls.list.mockReset();
    calls.reorder.mockReset();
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
      data: { table: "categories", page: 0, q: "Lucknow", termSort: "manual" },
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

  it("creates an English tag in administration and preserves a manual slug", async () => {
    calls.list.mockResolvedValue({ rows: [], count: 0 });
    calls.save.mockResolvedValueOnce({ id: "sbi" });
    render(wrap(new QueryClient(), "tags"));
    fireEvent.click(await screen.findByRole("button", { name: "Add tag" }));
    const name = screen.getByLabelText("Name · Hindi or English");
    const slug = screen.getByLabelText("URL slug");
    fireEvent.change(name, { target: { value: "SBI डेटा लीक" } });
    expect(slug).toHaveValue("sbi-data-leak");
    fireEvent.change(slug, { target: { value: "sbi-news" } });
    fireEvent.change(name, { target: { value: "SBI" } });
    expect(slug).toHaveValue("sbi-news");
    fireEvent.click(screen.getByRole("button", { name: "Save record" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.save.mock.calls[0]?.[0].data.record).toMatchObject({
      name_hi: "SBI",
      slug: "sbi-news",
    });
  });
  it("closes a successful tag form, then preserves edits and version when a later save fails", async () => {
    const row = { id: "saved-tag", name_hi: "नगर", slug: "nagar", updated_at: "returned" };
    calls.list
      .mockResolvedValueOnce({ rows: [], count: 0 })
      .mockResolvedValue({ rows: [row], count: 1 });
    calls.save.mockResolvedValueOnce(row).mockRejectedValueOnce(new Error("Tag is taken."));
    render(wrap(new QueryClient(), "tags"));
    fireEvent.click(await screen.findByRole("button", { name: "Add tag" }));
    fireEvent.change(screen.getByLabelText("Name · Hindi or English"), {
      target: { value: "नगर" },
    });
    expect(screen.getByLabelText("URL slug")).toHaveValue("nagar");
    fireEvent.click(screen.getByLabelText("Active and available"));
    fireEvent.click(screen.getByRole("button", { name: "Save record" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.save.mock.calls[0]?.[0].data.record.is_active).toBe(false);
    fireEvent.click(await screen.findByRole("button", { name: "Edit record" }));
    const field = screen.getByLabelText("Name · Hindi or English");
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

  it("keeps quick edit on failure, closes after retry and reads the refreshed version when reopened", async () => {
    const original = {
      id: "one",
      status: "draft",
      title: "नगर समाचार",
      article_number: 1000,
      updated_at: "first",
    };
    calls.list
      .mockResolvedValueOnce({ rows: [original], count: 1 })
      .mockResolvedValue({ rows: [{ ...original, updated_at: "second" }], count: 1 });
    calls.modify
      .mockRejectedValueOnce(new Error("Not saved"))
      .mockResolvedValue({ count: 1, version: "second" });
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
    const edit = () => screen.findByRole("button", { name: "Quick edit" });
    const submit = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    fireEvent.click(await edit());
    fireEvent.click(screen.getByLabelText("Featured"));
    submit();
    await screen.findByText(/Reload the latest version/);
    expect(screen.getByLabelText("Featured")).toBeChecked();
    submit();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.modify.mock.calls[1]?.[0].data).toMatchObject({
      id: "one",
      version: "first",
      is_featured: true,
    });
    fireEvent.click(await edit());
    submit();
    await waitFor(() =>
      expect(calls.modify.mock.calls[2]?.[0].data).toMatchObject({ version: "second" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("remembers each account's layout independently for each page without a new query", async () => {
    calls.list.mockResolvedValue({ rows: [], count: 0 });
    const client = new QueryClient();
    const page = (staffId: string, table: "tags" | "categories") => (
      <WorkspaceScope.Provider value={{ staffId, page: "/admin/" + table }}>
        {wrap(client, table)}
      </WorkspaceScope.Provider>
    );
    const view = render(page("first", "tags"));
    const selected = () => screen.getByRole("radio", { checked: true });
    fireEvent.click(screen.getByRole("radio", { name: "Grid" }));
    expect(selected()).toHaveAccessibleName("Grid");
    expect(calls.list).toHaveBeenCalledTimes(1);
    view.rerender(page("first", "categories"));
    expect(selected()).toHaveAccessibleName("Table");
    fireEvent.click(screen.getByRole("radio", { name: "Compact" }));
    view.rerender(page("second", "tags"));
    expect(selected()).toHaveAccessibleName("Table");
    view.unmount();
    render(page("first", "tags"));
    expect(selected()).toHaveAccessibleName("Grid");
  });

  it("moves categories with the displayed versions and blocks deletion when linked", async () => {
    calls.list.mockResolvedValue({
      rows: [
        { id: "a", updated_at: "before", name_hi: "शिक्षा", usage: 2, children: 1 },
        { id: "b", updated_at: "after", name_hi: "खेल", parent: "शिक्षा", usage: 0 },
      ],
      count: 2,
    });
    calls.reorder.mockResolvedValue({ ok: true });
    render(wrap(new QueryClient()));
    expect(await screen.findByText("2 linked articles")).toBeVisible();
    expect(screen.getByText(/Parent · शिक्षा/)).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Move down शिक्षा" }));
    await waitFor(() =>
      expect(calls.reorder).toHaveBeenCalledExactlyOnceWith({
        data: {
          items: [
            { id: "b", version: "after" },
            { id: "a", version: "before" },
          ],
        },
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Move down शिक्षा" })).toBeEnabled(),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Delete record" })[0]!);
    expect(screen.getByRole("dialog")).toHaveTextContent("2 articles");
    expect(screen.getByRole("button", { name: "Delete permanently" })).toBeDisabled();
    expect(calls.remove).not.toHaveBeenCalled();
  });
  it("sends tag and highlight filters before page selection", async () => {
    calls.list.mockResolvedValue({ rows: [], count: 0 });
    const change = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecordsPage
          table="articles"
          title="Articles"
          articleFilters={{ tag: "t", flag: "featured", q: "", status: "published", page: 3 }}
          onArticleFiltersChange={change}
        />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(calls.list).toHaveBeenCalledWith({
        data: {
          table: "articles",
          tag: "t",
          flag: "featured",
          q: "",
          status: "published",
          page: 2,
        },
      }),
    );
    fireEvent.change(screen.getByLabelText("Article highlight"), { target: { value: "breaking" } });
    expect(change).toHaveBeenCalledWith({ flag: "breaking", page: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(change).toHaveBeenLastCalledWith(
      expect.objectContaining({ tag: "", flag: undefined, page: 1 }),
    );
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

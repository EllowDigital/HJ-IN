import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ArticleEditor } from "@/components/cms/ArticleEditor";

const calls = vi.hoisted(() => ({
  save: vi.fn(),
  trash: vi.fn(),
  get: vi.fn(),
  options: vi.fn(),
  access: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  useNavigate: () => vi.fn(),
  useBlocker: vi.fn(),
}));
vi.mock("@/lib/cms/articles.functions", () => ({
  saveArticle: calls.save,
  getEditorialArticle: calls.get,
  articleOptions: calls.options,
  articleHistory: vi.fn(),
  changeArticleTrash: calls.trash,
  editorialMedia: vi.fn(),
}));
vi.mock("@/lib/cms/access.functions", () => ({ getStaffAccess: calls.access }));
vi.mock("@/lib/cms/seo-ai.functions", () => ({ suggestSeo: vi.fn() }));
vi.mock("@/components/cms/MediaPicker", () => ({ MediaPicker: () => null }));
vi.mock("@/components/cms/RichEditor", () => ({ RichEditor: () => null }));

const id = "d17160fe-4437-45c7-9a47-cc3f98affced";
const article = {
  id,
  updated_at: "2026-12-25T10:57:01.969911+00:00",
  article_number: 1001,
  title: "मौजूदा शीर्षक",
  slug: "existing-headline",
  category_id: "22222222-2222-4222-8222-222222222222",
  location_scope: "none",
  coverage_level: "none",
  status: "published",
  is_featured: false,
  is_breaking: false,
  featured_media_id: null,
  social_media_id: null,
  published_at: "2026-12-25T10:57:00.682+00:00",
  content: { blocks: [{ type: "paragraph", content: [{ type: "text", text: "यह पूरी खबर है।" }] }] },
};
let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  calls.get.mockResolvedValue({
    article,
    tags: [],
    secondaryCategories: [],
    locations: [],
  });
  calls.options.mockResolvedValue({
    categories: [{ id: article.category_id, name_hi: "समाचार" }],
    authors: [],
    tags: [],
  });
  calls.access.mockResolvedValue({ role: "editor" });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});
function openEditor() {
  render(
    <QueryClientProvider client={client}>
      <ArticleEditor articleId={id} />
    </QueryClientProvider>,
  );
}
describe("Published article update", () => {
  it("saves an edited headline with the original publication instant and concurrency version", async () => {
    calls.save.mockResolvedValue(article);
    openEditor();
    fireEvent.change(await screen.findByRole("textbox", { name: "Article Title" }), {
      target: { value: "बदला हुआ शीर्षक" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    await waitFor(() => expect(calls.save).toHaveBeenCalledTimes(1));
    expect(calls.save.mock.calls[0]?.[0].data).toMatchObject({
      title: "बदला हुआ शीर्षक",
      published_at: "2026-12-25T10:57:00.682Z",
      expected_updated_at: article.updated_at,
    });
    await screen.findByText("Article saved.");
  });
  it("prevents repeated submission while an update is in flight", async () => {
    calls.save.mockImplementation(() => new Promise(() => {}));
    openEditor();
    const button = await screen.findByRole("button", { name: "Update" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(calls.save).toHaveBeenCalledTimes(1));
    expect(button).toBeDisabled();
  });
  it("offers only administrators a recoverable deletion and checks for confirmation", async () => {
    calls.access.mockResolvedValue({ role: "admin" });
    calls.trash.mockResolvedValue({ id });
    openEditor();
    const button = await screen.findByRole("button", { name: "Delete" });
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(button);
    expect(calls.trash).not.toHaveBeenCalled();
    fireEvent.click(button);
    await screen.findByText("Moved to Trash");
    expect(calls.trash).toHaveBeenCalledExactlyOnceWith({
      data: { id, version: article.updated_at, restore: false },
    });
  });
  it("shows a useful schedule error before making a save request", async () => {
    openEditor();
    const time = await screen.findByLabelText("Publication time (local)");
    fireEvent.change(time, { target: { value: "2020-01-01T12:30" } });
    fireEvent.click(screen.getByRole("button", { name: /^Schedule$/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a future publication time.");
    expect(calls.save).not.toHaveBeenCalled();
  });
});

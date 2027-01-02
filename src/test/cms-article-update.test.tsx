import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ArticleEditor } from "@/components/cms/articles/ArticleEditor";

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
vi.mock("@/lib/cms/records.functions", () => ({ saveRecord: vi.fn() }));
vi.mock("@/lib/cms/articles.functions", () => ({
  saveArticle: calls.save,
  getEditorialArticle: calls.get,
  articleOptions: calls.options,
  articleHistory: vi.fn(),
  findBylines: vi.fn(async () => ({ rows: [], more: false })),
  changeArticleTrash: calls.trash,
}));
vi.mock("@/lib/cms/access.functions", () => ({ getStaffAccess: calls.access }));
vi.mock("@/lib/cms/seo-ai.functions", () => ({ suggestSeo: vi.fn() }));
vi.mock("@/lib/cms/desk.functions", () => ({ editorFeedback: vi.fn() }));
vi.mock("@/components/cms/media/MediaPicker", () => ({ MediaPicker: () => null }));
vi.mock("@/components/cms/articles/RichEditor", () => ({ RichEditor: () => null }));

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
  content: {
    blocks: [{ type: "paragraph", content: [{ type: "text", text: "यह पूरी खबर है।" }] }],
  },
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
  calls.access.mockResolvedValue({ role: "admin" });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});
function openEditor(newStory = false) {
  render(
    <QueryClientProvider client={client}>
      {newStory ? <ArticleEditor /> : <ArticleEditor articleId={id} />}
    </QueryClientProvider>,
  );
}
describe("Published article update", () => {
  it("publishes a saved draft with copied HTTP and email marks as HTTPS and plain text", async () => {
    const draft = {
      ...article,
      status: "draft",
      published_at: null,
      content: {
        blocks: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "रिपोर्ट ",
                marks: [{ type: "link", attrs: { href: "http://example.org/report" } }],
              },
              {
                type: "text",
                text: "desk@example.org",
                marks: [{ type: "link", attrs: { href: "mailto:desk@example.org" } }],
              },
            ],
          },
        ],
      },
    };
    calls.get.mockResolvedValue({
      article: draft,
      tags: [],
      secondaryCategories: [],
      locations: [],
    });
    calls.save.mockResolvedValue(article);
    openEditor();
    fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
    await screen.findByText("Article saved.");
    expect(calls.save).toHaveBeenCalledTimes(1);
    const data = calls.save.mock.calls[0]?.[0].data;
    expect(data.status).toBe("published");
    expect(data.content.blocks[0].content).toEqual([
      {
        type: "text",
        text: "रिपोर्ट ",
        marks: [{ type: "link", attrs: { href: "https://example.org/report" } }],
      },
      { type: "text", text: "desk@example.org" },
    ]);
    expect(draft.content.blocks[0]?.content[0]?.marks[0]?.attrs.href).toBe(
      "http://example.org/report",
    );
  });
  it("directs scheduled editions to the review desk without accepting unsavable edits", async () => {
    calls.access.mockResolvedValue({ role: "editor", newsroom: true, profile: { id: "user" } });
    calls.get.mockResolvedValue({ article, stage: "scheduled", tags: [], credits: [] });
    openEditor();
    expect(await screen.findByText("Open review desk")).toBeVisible();
    expect(screen.getByText("Preview story")).toBeVisible();
    expect(screen.queryByLabelText("Save Draft")).toBeNull();
  });
  it("keeps editorial approval separate from the public byline in the review desk", async () => {
    calls.access.mockResolvedValue({ role: "editor", newsroom: true, profile: { id: "user" } });
    const author = "9b56aa94-298c-45ed-a908-6376759b692d";
    const credits = [{ id: author, kind: "primary", visible: true }];
    calls.get.mockResolvedValue({
      article: { ...article, author_id: author },
      credits,
      stage: "published",
      tags: [],
    });
    calls.options.mockResolvedValue({
      authors: [{ id: author, name_hi: "Original reporter", mine: false }],
      categories: [{ id: article.category_id, name_hi: "समाचार" }],
      tags: [],
    });
    calls.save.mockResolvedValue({ ...article, stage: "draft" });
    openEditor();
    const field = await screen.findByRole("textbox", { name: "Article Title" });
    expect(screen.queryByRole("button", { name: "Update" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Add byline")).not.toBeInTheDocument();
    expect(screen.getByText("Original reporter")).toBeInTheDocument();
    fireEvent.change(field, { target: { value: "ताज़ा खबर" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Draft" }));
    await screen.findByText("Article saved.");
    expect(calls.save.mock.calls[0]?.[0].data).toMatchObject({
      credits,
      author_id: author,
      status: "draft",
    });
  });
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
  it("waits for the current saved version when reopening an invalidated story", async () => {
    const key = ["editorial-article", id];
    client.setQueryData(key, {
      article: { ...article, title: "पुराना लेख", updated_at: "old" },
      tags: [],
    });
    await client.invalidateQueries({ queryKey: key, refetchType: "none" });
    openEditor();
    const field = await screen.findByRole("textbox", { name: "Article Title" });
    await waitFor(() => expect(field).toHaveValue(article.title));
    fireEvent.change(field, { target: { value: "ताज़ा बदलाव" } });
    calls.save.mockResolvedValue(article);
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    await screen.findByText("Article saved.");
    expect(calls.save.mock.calls[0]?.[0].data.expected_updated_at).toBe(article.updated_at);
    expect(field).toHaveValue("ताज़ा बदलाव");
  });

  it("moves from a draft to review and publishing without losing the article", async () => {
    calls.get.mockResolvedValue({
      article: { ...article, status: "draft", published_at: null },
      tags: [],
    });
    calls.save
      .mockResolvedValueOnce({ ...article, updated_at: "2026-12-25T12:30:00Z", published_at: null })
      .mockResolvedValueOnce(article);
    openEditor();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for review" }));
    await screen.findByText("Article saved.");
    expect(calls.save.mock.calls[0]?.[0].data.status).toBe("in_review");
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await screen.findByRole("button", { name: "Update" });
    expect(calls.save.mock.calls[1]?.[0].data).toMatchObject({
      status: "published",
      id,
      expected_updated_at: "2026-12-25T12:30:00Z",
    });
    expect(screen.getByRole("textbox", { name: "Article Title" })).toHaveValue(article.title);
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

describe("Compact article workspace", () => {
  function click(name: string | RegExp) {
    fireEvent.click(screen.getByRole("button", { name }));
  }

  it("opens the missing category on save and keeps draft edits across panels", async () => {
    calls.save.mockResolvedValue({ ...article, published_at: null });
    openEditor(true);
    const title = await screen.findByRole("textbox", { name: "Article Title" });
    fireEvent.change(title, { target: { value: "आज की ताजा खबर" } });
    click("Intro & summary");
    const subtitle = screen.getByRole("textbox", { name: "Subtitle" });
    fireEvent.change(subtitle, { target: { value: "खबर का उपशीर्षक" } });
    click("Body");
    click(/^Settings/);
    click("SEO");
    click("Write");
    click("Save Draft");
    expect(await screen.findByRole("alert")).toHaveTextContent("Select a primary category.");
    const primary = screen.getByRole("combobox", { name: "Primary category · required" });
    expect(primary).toHaveFocus();
    const details = screen.getByRole("button", { name: "Details" });
    expect(details).toHaveAttribute("aria-pressed", "true");
    const settings = screen.getByRole("button", { name: /^Settings/ });
    expect(settings).toHaveAttribute("aria-pressed", "true");
    expect(calls.save).not.toHaveBeenCalled();
    fireEvent.change(primary, { target: { value: article.category_id } });
    click("Save Draft");
    await screen.findByText("Article saved.");
    expect(calls.save.mock.calls[0]?.[0].data).toMatchObject({
      id: null,
      title: "आज की ताजा खबर",
      subtitle: "खबर का उपशीर्षक",
      category_id: article.category_id,
      status: "draft",
    });
    click("Write");
    expect(screen.getByRole("textbox", { name: "Article Title" })).toBe(title);
    click("Intro & summary");
    expect(subtitle).toHaveValue("खबर का उपशीर्षक");
  });

  it("opens the hidden intro for a validation error without losing the article", async () => {
    openEditor();
    await screen.findByRole("button", { name: "Update" });
    click("Intro & summary");
    const excerpt = screen.getByRole("textbox", { name: "Short Description" });
    fireEvent.change(excerpt, { target: { value: "wrong language" } });
    click("Body");
    click("Settings");
    click("Coverage");
    click("Update");
    expect(await screen.findByRole("alert")).toHaveTextContent("Short Description");
    expect(excerpt).toHaveFocus();
    const write = screen.getByRole("button", { name: "Write" });
    expect(write).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("textbox", { name: "Article Title" })).toHaveValue(article.title);
    expect(calls.save).not.toHaveBeenCalled();
  });

  it("keeps the selected panel and edited fields after saving and previewing", async () => {
    calls.save.mockResolvedValue(article);
    openEditor();
    await screen.findByRole("button", { name: "Update" });
    click("Settings");
    click("SEO");
    const seoTitle = screen.getByRole("textbox", { name: "SEO Title" });
    fireEvent.change(seoTitle, { target: { value: "नया शीर्षक" } });
    click("Update");
    await screen.findByText("Article saved.");
    const seo = screen.getByRole("button", { name: "SEO" });
    expect(seo).toHaveAttribute("aria-pressed", "true");
    expect(seoTitle).toHaveValue("नया शीर्षक");
    click("Preview");
    expect(await screen.findByRole("dialog")).toHaveTextContent(article.title);
    click("Close");
    expect(seoTitle).toHaveValue("नया शीर्षक");
    expect(calls.save).toHaveBeenCalledTimes(1);
  });

  it("hides publishing, scheduling and administrator actions from journalists", async () => {
    calls.access.mockResolvedValue({ role: "journalist" });
    openEditor(true);
    await screen.findByRole("button", { name: "Submit for review" });
    for (const name of ["Publish", "Schedule", "Delete", "Archive"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    click(/^Settings/);
    click("SEO");
    expect(screen.queryByRole("button", { name: "Get AI suggestions" })).not.toBeInTheDocument();
  });
});

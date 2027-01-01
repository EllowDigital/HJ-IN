import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import type { ComponentProps, ReactNode } from "react";
import { ReviewStory } from "@/components/cms/desk/ReviewQueue";
const { workflow, deskStory } = vi.hoisted(() => ({ workflow: vi.fn(), deskStory: vi.fn() }));
vi.mock("@/lib/cms/desk.functions", () => ({ workflow, deskStory }));
vi.mock("@tanstack/react-router", () => ({
  useBlocker: vi.fn(),
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("keeps feedback on history paging and isolates private notes from other review actions", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const access = {
    role: "editor",
    profile: { id: "editor" },
    permissions: ["review"],
  } as ComponentProps<typeof ReviewStory>["access"];
  deskStory.mockResolvedValue({
    article: { article_number: 1001, language: "hi", title: "Story" },
    task: {
      stage: "under_review",
      article_id: "story",
      writer: "writer",
      reviewer: "editor",
      updated_at: "v1",
      revision: 4,
    },
    people: [],
    versions: [],
    history: [],
    credits: [],
    reviewer: true,
    olderEvents: true,
  });
  workflow.mockResolvedValue(true);
  render(
    <QueryClientProvider client={client}>
      <ReviewStory id="story" access={access} />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText("Feedback or override reason"), {
    target: { value: "Add sources" },
  });
  fireEvent.click(screen.getByText("Private reviewer note"));
  fireEvent.change(screen.getByLabelText(/Visible to reviewers/), {
    target: { value: "Confidential" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Older events" }));
  expect(await screen.findByLabelText("Feedback or override reason")).toHaveValue("Add sources");
  fireEvent.click(screen.getByRole("button", { name: "Mark facts checked" }));
  await waitFor(() =>
    expect(workflow).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "check", note: "" }),
    }),
  );
  await waitFor(() => expect(screen.getByRole("button", { name: "Comment" })).toBeEnabled());
  if (!screen.getByText("Private reviewer note").closest("details")?.open)
    fireEvent.click(screen.getByText("Private reviewer note"));
  expect(screen.getByLabelText(/Visible to reviewers/)).toHaveValue("Confidential");
  fireEvent.click(screen.getByRole("button", { name: "Save private note" }));
  await waitFor(() =>
    expect(workflow).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "note", note: "Confidential" }),
    }),
  );
  expect(screen.getByLabelText("Feedback or override reason")).toHaveValue("Add sources");
  client.clear();
});

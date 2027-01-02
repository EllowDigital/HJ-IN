import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { subscriberCsv, subscriberPageCsv } from "@/lib/cms/subscriber-export";
import { SubscriberExport } from "@/components/cms/mail/SubscriberExport";

const batch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/cms/mail.functions", () => ({ exportSubscriberBatch: batch }));
afterEach(() => {
  cleanup();
  batch.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const row = (id: string) => ({
  id,
  email: "member" + id + "@example.org",
  lang: "hi",
  status: "active",
  categories: ["one", "two"],
  created_at: "",
  updated_at: "",
});
it("writes one CSV header, preserves filters and reports progress after every batch", async () => {
  const progress = vi.fn();
  const next = vi
    .fn()
    .mockResolvedValueOnce({ remaining: 3, rows: [row("1"), row("2")] })
    .mockResolvedValueOnce({ remaining: 1, rows: [row("3")] });
  const result = await subscriberCsv(3, next, progress, new AbortController().signal);
  expect(next.mock.calls).toEqual([[undefined], ["2"]]);
  expect(progress.mock.calls).toEqual([[2], [3]]);
  expect(result.join("")).toBe(subscriberPageCsv([row("1"), row("2"), row("3")]).join(""));
  expect(result.join("")).toContain('"one|two"');
});
it("quotes commas and double quotes, and neutralizes spreadsheet formulas", () => {
  const csv = subscriberPageCsv([{ ...row("1"), email: '  +test,"a"@example.org' }]).join("");
  expect(csv).toContain('"\'  +test,""a""@example.org"');
});
it("refuses to download incomplete, changed or overlapping results", async () => {
  for (const broken of [
    { remaining: 0, rows: [] },
    { remaining: 1, rows: [] },
    { remaining: 1, rows: [row("1")] },
  ]) {
    const next = vi
      .fn()
      .mockResolvedValueOnce({ remaining: 2, rows: [row("1")] })
      .mockResolvedValueOnce(broken);
    await expect(subscriberCsv(2, next, vi.fn(), new AbortController().signal)).rejects.toThrow();
    expect(next).toHaveBeenCalledTimes(2);
  }
});
it("downloads one complete file from the first match even when the list displays a later page", async () => {
  const create = vi.fn(() => "blob:local-export");
  const revoke = vi.fn();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override createObjectURL = create;
      static override revokeObjectURL = revoke;
    },
  );
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  batch
    .mockResolvedValueOnce({ remaining: 2, rows: [row("1")] })
    .mockResolvedValueOnce({ remaining: 1, rows: [row("2")] });
  const filters = { filter: "pending", lang: "en", q: "member" } as const;
  render(<SubscriberExport filters={filters} total={2} page={1} rows={[row("2")]} />);
  fireEvent.click(screen.getByRole("button", { name: /Export all matches/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Download CSV" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(batch.mock.calls.map(([request]) => request.data)).toEqual([
    filters,
    { ...filters, after: "1" },
  ]);
  expect(create).toHaveBeenCalledOnce();
  expect(click).toHaveBeenCalledOnce();
  await waitFor(() => expect(revoke).toHaveBeenCalledWith("blob:local-export"), { timeout: 2500 });
});
it("requires confirmation and cancels an in-flight export before creating a file", async () => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const filters = { filter: "active", lang: "hi", q: "member", category: "one" } as const;
  batch.mockImplementation(
    ({ signal }: { signal: AbortSignal }) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      }),
  );
  render(<SubscriberExport filters={filters} total={52} page={0} rows={[row("1")]} />);
  fireEvent.click(screen.getByRole("button", { name: /Export all matches/ }));
  expect(batch).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Download CSV" }));
  expect(batch).toHaveBeenCalledOnce();
  expect(batch.mock.calls[0]?.[0].data).toEqual(filters);
  expect(screen.getByRole("progressbar")).toHaveValue(0);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(batch.mock.calls[0]?.[0].signal.aborted).toBe(true);
  expect(click).not.toHaveBeenCalled();
});

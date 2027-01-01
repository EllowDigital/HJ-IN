import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Bylines } from "@/components/cms/articles/Bylines";
import { useSyncPreferences } from "@/hooks/useWorkspacePreference";
import { effective } from "@/lib/cms/desk.server";
import { staffRoles, dashboardTitles, dashboardStages } from "@/lib/cms/permissions";
import { mediaRightsLine, readMediaRights } from "@/lib/cms/media";
const { findBylines, saveChoice } = vi.hoisted(() => ({
  findBylines: vi.fn(),
  saveChoice: vi.fn(),
}));
vi.mock("@/lib/cms/articles.functions", () => ({ findBylines }));
vi.mock("@/lib/cms/desk.functions", () => ({ saveChoice }));
vi.mock("@/components/cms/media/MediaPicker", () => ({ MediaPicker: () => null }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  localStorage.clear();
});
const writer = { id: "a", name_hi: "लेखक", name_en: "Writer", mine: true, photo: "/avatar.jpg" };
const editor = { id: "b", name_hi: "संपादक", name_en: "Editor", mine: false, photo: null };
function mount(editable: boolean) {
  const change = vi.fn();
  findBylines.mockResolvedValue({ rows: [writer, editor], more: false });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Bylines
        editable={editable}
        language="en"
        authors={[writer, editor]}
        credits={[
          { id: "a", kind: "primary", visible: true },
          { id: "b", kind: "translation", visible: false },
        ]}
        onPick={vi.fn()}
        onChange={change}
      />
    </QueryClientProvider>,
  );
  return change;
}
describe("Newsroom controls", () => {
  it("keeps bylines and photos visible with no directory request for a locked editor", () => {
    mount(false);
    expect(screen.getByText("Writer")).toBeVisible();
    expect(screen.getByText(/translation · Internal/)).toBeVisible();
    expect(screen.queryByLabelText("Find an author")).toBeNull();
    expect(screen.queryByLabelText("Remove credit")).toBeNull();
    expect(findBylines).not.toHaveBeenCalled();
  });
  it("promotes the next primary credit using the accessible order controls", async () => {
    const change = mount(true);
    await waitFor(() => expect(screen.getByLabelText("Add byline")).toBeEnabled());
    fireEvent.click(screen.getAllByLabelText("Move up")[1]!);
    expect(change).toHaveBeenCalledWith([
      { id: "b", kind: "primary", visible: true },
      { id: "a", kind: "coauthor", visible: true },
    ]);
  });
  it("uses different dashboards for seven roles and permits overrides on editorial roles alone", () => {
    expect(new Set(staffRoles.map((role) => dashboardTitles[role])).size).toBe(7);
    for (const role of staffRoles) {
      expect(dashboardStages(role)).toContain("submitted");
      const enabled = effective(role, [{ user_id: "user", permission: "publish", allowed: true }]);
      expect(enabled.includes("publish")).toBe(
        ["editor", "managing_editor", "admin", "super_admin"].includes(role),
      );
      expect(enabled.includes("assign_authors")).toBe(["super_admin", "admin"].includes(role));
      expect(
        effective(role, [{ user_id: "user", permission: "approve", allowed: false }]).includes(
          "approve",
        ),
      ).toBe(["admin", "super_admin"].includes(role));
    }
  });
  it("keeps a recent choice through a stale access refresh and serializes writes by owner", async () => {
    const page = "/admin/desk",
      choice = "size";
    const sync = renderHook(
      ({ value, user }) => useSyncPreferences(user, true, [{ page, choice, value }]),
      { initialProps: { value: "10", user: "one" } },
    );
    const send = (value: string, staff = "one") =>
      window.dispatchEvent(
        new CustomEvent("hj-choice", { detail: { staff, page, choice, value } }),
      );
    let release = () => {};
    saveChoice
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      )
      .mockResolvedValue(true);
    act(() => {
      send("20");
      send("50");
      send("10", "two");
    });
    localStorage.setItem("hj:cms:one:/admin/desk:size", "50");
    sync.rerender({ value: "10", user: "one" });
    expect(localStorage.getItem("hj:cms:one:/admin/desk:size")).toBe("50");
    await waitFor(() => expect(saveChoice).toHaveBeenCalledTimes(1));
    release();
    await waitFor(() => expect(saveChoice).toHaveBeenCalledTimes(2));
    expect(saveChoice).toHaveBeenLastCalledWith({
      data: { owner: "one", page, choice, value: "50" },
    });
    sync.rerender({ value: "20", user: "two" });
    expect(localStorage.getItem("hj:cms:two:/admin/desk:size")).toBe("20");
    expect(localStorage.getItem("hj:cms:one:/admin/desk:size")).toBe("50");
  });
  it("keeps legacy credits and new rights information readable", () => {
    for (const line of [
      "Photo by Arun",
      "लेखक · © 2026",
      "First line\nSecond line",
      "Agency\nSource · Press office\n© Agency 2026",
    ]) {
      expect(mediaRightsLine(readMediaRights(line))).toBe(line);
    }
    const fields = { credit: "Agency", source: "News desk", rights: "2026" };
    expect(readMediaRights(mediaRightsLine(fields))).toEqual(fields);
  });
});

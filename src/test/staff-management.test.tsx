import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaffPage } from "@/components/cms/StaffPage";
import { canDeleteStaff } from "@/lib/cms/permissions";

const api = vi.hoisted(() => ({ remove: vi.fn(), list: vi.fn(), access: vi.fn() }));
vi.mock("@/components/cms/MediaPicker",()=>({MediaPicker:()=>null}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/cms/access.functions", () => ({ getStaffAccess: api.access }));
vi.mock("@/lib/cms/staff.functions", () => ({
  staffList: api.list,
  deleteStaff: api.remove,
  inviteStaff: vi.fn(),
  changeStaff: vi.fn(),
  sendStaffPasswordReset: vi.fn(),
}));
const target = { id: "reporter", role: "journalist", assignment: "original", version: "v1" };
function mount() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <StaffPage />
    </QueryClientProvider>,
  );
}
describe("Deleting staff access", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.access.mockResolvedValue({ profile: { id: "me" }, role: "admin" });
    api.list.mockResolvedValue([
      { ...target, is_active: true, full_name: "Reporter", email: "reporter@example.test" },
      { ...target, id: "me", role: "admin", full_name: "My account" },
      { ...target, id: "other", role: "admin", full_name: "Other admin" },
      { ...target, id: "owner", role: "super_admin", full_name: "Owner" },
    ]);
  });
  afterEach(cleanup);
  it("only offers deletion for manageable roles and focuses Cancel first", async () => {
    mount();
    const trigger = await screen.findByRole("button", { name: "Delete staff member Reporter" });
    expect(screen.getAllByRole("button", { name: /Delete staff member/ })).toHaveLength(1);
    fireEvent.click(trigger);
    const dialog = within(screen.getByRole("alertdialog"));
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    await waitFor(() => expect(cancel).toHaveFocus());
    expect(dialog.getByText(/reporter@example.test/)).toBeVisible();
    fireEvent.click(cancel);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.remove).not.toHaveBeenCalled();
  });
  it("reports a failed deletion and retries the same assignment only after confirmation", async () => {
    api.remove
      .mockRejectedValueOnce(new Error("Access changed."))
      .mockResolvedValueOnce({ ok: true });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Delete staff member Reporter" }));
    const dialog = within(screen.getByRole("alertdialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Delete staff" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("Access changed.");
    expect(api.remove).toHaveBeenCalledExactlyOnceWith({ data: target });
    api.list.mockResolvedValue([]);
    fireEvent.click(dialog.getByRole("button", { name: "Delete staff" }));
    await screen.findByText("No team members found.");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.remove).toHaveBeenCalledTimes(2);
  });
  it("protects peers, owners, unassigned accounts, and the current user", () => {
    expect(canDeleteStaff("journalist", "journalist", false)).toBe(false);
    expect(canDeleteStaff("editor", "journalist", false)).toBe(false);
    expect(canDeleteStaff("admin", "editor", false)).toBe(true);
    expect(canDeleteStaff("admin", "admin", false)).toBe(false);
    expect(canDeleteStaff("super_admin", "admin", false)).toBe(true);
    expect(canDeleteStaff("super_admin", "super_admin", false)).toBe(false);
    expect(canDeleteStaff("super_admin", null, false)).toBe(false);
    expect(canDeleteStaff("super_admin", "editor", true)).toBe(false);
  });
});

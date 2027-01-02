import { AuthorPhotoField } from "@/components/cms/people/AuthorPhotoField";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaLibrary } from "@/components/cms/media/MediaLibrary";
import { MediaPicker } from "@/components/cms/media/MediaPicker";
import { ImageCrop } from "@/components/cms/media/ImageCrop";
import { WorkspaceScope } from "@/hooks/useWorkspacePreference";

const api = vi.hoisted(() => ({
  listMedia: vi.fn(),
  mediaFilters: vi.fn(),
  pendingMedia: vi.fn(),
  updateMediaMetadata: vi.fn(),
  mediaPreview: vi.fn(),
  deleteMedia: vi.fn(),
  mediaInventory: vi.fn(),
  verifyMediaBatch: vi.fn(),
  replaceMediaImage: vi.fn(),
  authorizeUpload: vi.fn(),
  finalizeUpload: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/cms/media.functions", () => api);
vi.mock("@/lib/public-cache", () => ({ notifyPublicationChange: vi.fn() }));

function mount(pick?: (value: unknown) => void, staffId = "a") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <WorkspaceScope.Provider value={{ staffId, page: "/admin/media" }}>
        {pick ? <MediaPicker label="Cover" value={null} onChange={pick} /> : <MediaLibrary />}
      </WorkspaceScope.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.listMedia.mockResolvedValue({
    rows: [
      {
        id: "one",
        version: 7,
        filename: "cover.jpg",
        format: "jpg",
        resource_type: "image",
        title: "चित्र",
        alt_text_hi: "",
        caption_hi: "",
        credit: "",
        stories: [],
        bytes: 117,
        created_at: "2026-01-01T12:00:00Z",
        url: "/thumbnail.jpg",
        editable: true,
        inUse: false,
      },
    ],
    count: 1,
    canDelete: false,
  });
  api.mediaPreview.mockResolvedValue({ url: "/preview.jpg" });
  api.mediaInventory.mockResolvedValue(inventory());
  api.verifyMediaBatch.mockResolvedValue(scanPage("present"));
  api.pendingMedia.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  localStorage.clear();
});

function inventory() {
  return {
    total: 1,
    next: null,
    shared: true,
    replacementReady: true,
    rows: [
      { id: "one", version: 7, filename: "cover.jpg", saved: null, pending: false, busy: false },
    ],
  };
}
function scanPage(status: string, history = "", pending = false) {
  return {
    results: [{ id: "one", version: 7, status, history, reason: "", pending }],
    total: 1,
    next: null,
    warning: "",
    replacementReady: true,
  };
}
async function admin() {
  const existing = await api.listMedia();
  api.listMedia.mockResolvedValue({ ...existing, canDelete: true });
  return mount();
}

it("loads saved results from Supabase and contacts the provider only for new files until manual verification", async () => {
  const base = inventory();
  const existing = { ...base.rows[0], saved: scanPage("present").results[0] };
  const second = { ...base.rows[0], filename: "clip.mp4", id: "two" };
  api.mediaInventory
    .mockResolvedValueOnce({ ...base, total: 2, next: "one", rows: [existing] })
    .mockResolvedValueOnce({ ...base, total: null, rows: [second] })
    .mockResolvedValue({ ...base, total: 2, rows: [existing, second] });
  const failed = { ...scanPage("failed").results[0], id: "two" };
  api.verifyMediaBatch
    .mockResolvedValueOnce({ results: [failed], warning: "" })
    .mockResolvedValueOnce({ results: [existing.saved, failed], warning: "" });
  await admin();
  const button = await screen.findByRole("button", { name: "Verify All Media" });
  expect(screen.queryByRole("button", { name: "Verify file" })).toBeNull();
  await screen.findByText("Files 2 of 2");
  expect(screen.getByText("1 verified")).toBeVisible();
  expect(screen.getByText("1 failed")).toBeVisible();
  expect(screen.getByText(/1 saved.*1 checked now/)).toBeVisible();
  expect(api.mediaInventory.mock.calls.map((c) => c[0].data)).toEqual([
    { after: null },
    { after: "one" },
  ]);
  expect(api.verifyMediaBatch.mock.calls.map((c) => c[0].data)).toEqual([
    { files: [{ id: "two", version: 7 }], force: false },
  ]);
  fireEvent.click(button);
  await waitFor(() => expect(api.verifyMediaBatch).toHaveBeenCalledTimes(2));
  expect(api.verifyMediaBatch.mock.calls[1]?.[0].data).toEqual({
    files: [
      { id: "one", version: 7 },
      { id: "two", version: 7 },
    ],
    force: true,
  });
});
it("retains verified status across remounts, searches, view changes and time without automatic rechecks", async () => {
  const base = inventory();
  api.mediaInventory.mockResolvedValue({ ...base, shared: false });
  const first = await admin();
  await screen.findByText("Verified");
  first.unmount();
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 365 * 86400000);
  const second = await admin();
  await screen.findByText(/1 saved.*0 checked now/);
  fireEvent.click(screen.getByRole("radio", { name: "Table" }));
  expect(api.verifyMediaBatch).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Verify All Media" }));
  await waitFor(() => expect(api.verifyMediaBatch).toHaveBeenCalledTimes(2));
  second.unmount();
  api.mediaInventory.mockResolvedValue({
    ...base,
    shared: false,
    rows: [{ ...base.rows[0], version: 8 }],
  });
  api.verifyMediaBatch.mockResolvedValue({
    results: [{ ...scanPage("present").results[0], version: 8 }],
    warning: "",
  });
  await admin();
  await waitFor(() => expect(api.verifyMediaBatch).toHaveBeenCalledTimes(3));
  expect(api.verifyMediaBatch.mock.calls[2]?.[0].data).toEqual({
    files: [{ id: "one", version: 8 }],
    force: false,
  });
});
it("does not start automatic checks for a fully verified shared inventory, even in a fresh session", async () => {
  const base = inventory();
  api.mediaInventory.mockResolvedValue({
    ...base,
    rows: [{ ...base.rows[0], saved: scanPage("present").results[0] }],
  });
  const first = await admin();
  await screen.findByText("Verified");
  first.unmount();
  localStorage.clear();
  mount(undefined, "another");
  await screen.findByText(/1 saved.*0 checked now/);
  expect(api.verifyMediaBatch).not.toHaveBeenCalled();
});
it("handles another tab checking a file without issuing verification or deletion requests", async () => {
  const base = inventory();
  api.mediaInventory.mockResolvedValue({ ...base, rows: [{ ...base.rows[0], busy: true }] });
  await admin();
  await screen.findByText(/Another session/);
  expect(api.verifyMediaBatch).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Delete file" })).toBeDisabled();
});
it("rechecks a missing record without authorizing a provider delete, even after cancel", async () => {
  api.verifyMediaBatch.mockResolvedValue(scanPage("missing"));
  api.deleteMedia.mockResolvedValue({ ok: false, message: "Protected by another revision." });
  await admin();
  const del = await screen.findByRole("button", { name: "Delete record" });
  fireEvent.click(del);
  expect(screen.getByText(/No original will be deleted/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(api.deleteMedia).not.toHaveBeenCalled();
  fireEvent.click(del);
  fireEvent.click(screen.getByRole("button", { name: "Confirm deletion" }));
  await screen.findByText(/Protected by another revision/);
  expect(api.deleteMedia).toHaveBeenCalledExactlyOnceWith({
    data: { id: "one", confirmed: true, missingOnly: true, version: 7 },
  });
});

it("keeps the missing image from article #1036 protected and offers restoration", async () => {
  api.verifyMediaBatch.mockResolvedValue(scanPage("missing", "Revision 30 of #1036"));
  await admin();
  expect(await screen.findByText("Revision 30 of #1036")).toBeVisible();
  expect(screen.getByRole("button", { name: "Delete record" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Restore image" })).toBeEnabled();
  expect(screen.getByText("File missing")).toBeVisible();
  expect(api.deleteMedia).not.toHaveBeenCalled();
});

it("distinguishes a broken thumbnail and a verification outage from provider absence", async () => {
  api.verifyMediaBatch.mockResolvedValue(scanPage("failed"));
  await admin();
  fireEvent.error(await screen.findByAltText(""));
  await screen.findByText("Preview unavailable");
  await screen.findByText("Verification failed");
  expect(screen.getByRole("button", { name: "Delete file" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Replace image" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Delete record" })).toBeNull();
});
it("does not expose administrative actions or force checks from editorial pickers", async () => {
  const library = mount();
  await screen.findByText("Verified");
  expect(screen.queryByRole("button", { name: "Replace image" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Verify All Media" })).toBeNull();
  library.unmount();
  mount(vi.fn());
  fireEvent.click(screen.getByRole("button", { name: "Choose media" }));
  await screen.findByRole("button", { name: "Select" });
  expect(api.verifyMediaBatch).toHaveBeenCalledOnce();
});

it("previews and confirms an in-use replacement without authorizing a new media ID", async () => {
  const existing = await api.listMedia();
  api.listMedia.mockResolvedValue({ ...existing, rows: [{ ...existing.rows[0], inUse: true }] });
  const revoke = vi.fn();
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: () => "blob:preview",
  });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revoke });
  api.replaceMediaImage
    .mockResolvedValueOnce({ ok: false, message: "Please retry." })
    .mockResolvedValueOnce({ ok: true, version: 8 });
  await admin();
  fireEvent.click(await screen.findByRole("button", { name: "Replace image" }));
  const dialog = await screen.findByRole("dialog");
  const input = dialog.querySelector("input[type=file]")!;
  const send = Array.from(dialog.querySelectorAll("button")).find(
    (b) => b.textContent === "Replace image",
  )!;
  expect(send).toBeDisabled();
  fireEvent.change(input, {
    target: { files: [new File(["x"], "bad.svg", { type: "image/svg+xml" })] },
  });
  expect(await screen.findByRole("alert")).toHaveTextContent(/JPEG/);
  fireEvent.change(input, {
    target: { files: [new File(["image"], "new.png", { type: "image/png" })] },
  });
  fireEvent.load(await screen.findByAltText("New image preview"));
  fireEvent.click(screen.getByRole("checkbox", { name: /Apply this image/ }));
  fireEvent.click(send);
  expect(await screen.findByText("Please retry.")).toBeVisible();
  expect(api.replaceMediaImage.mock.calls[0]?.[0].data.get("id")).toBe("one");
  expect(api.replaceMediaImage.mock.calls[0]?.[0].data.get("version")).toBe("7");
  expect(api.replaceMediaImage.mock.calls[0]?.[0].data.get("mode")).toBe("replace");
  fireEvent.click(send);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(api.authorizeUpload).not.toHaveBeenCalled();
  expect(revoke).toHaveBeenCalledWith("blob:preview");
});
describe("Media tasks", () => {
  it("previews a public portrait, falls back safely, and clears only the author selection", async () => {
    const change = vi.fn();
    const client = new QueryClient();
    const field = (photo: string | null) => (
      <QueryClientProvider client={client}>
        <AuthorPhotoField name="रीना" photo={photo} value={photo && "photo-id"} onChange={change} />
      </QueryClientProvider>
    );
    const view = render(field("/portrait.jpg"));
    const image = view.container.querySelector("img")!;
    expect(image).toHaveAttribute("src", "/portrait.jpg");
    fireEvent.error(image);
    expect(screen.getByText("र")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove Author photo" }));
    expect(change).toHaveBeenCalledExactlyOnceWith(null);
    expect(api.deleteMedia).not.toHaveBeenCalled();
    view.rerender(field(null));
    fireEvent.click(screen.getByRole("button", { name: "Upload or choose photo" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector("input[type=file]")?.getAttribute("accept")).not.toContain("video");
  });
  it("adopts the legacy layout once and keeps picker and staff layouts separate", async () => {
    localStorage.setItem("hj-media-view", "compact");
    const selected = () => screen.getByRole("radio", { checked: true });
    const library = mount();
    expect(selected()).toHaveAccessibleName("Compact");
    expect(localStorage.getItem("hj-media-view")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Table" }));
    library.unmount();
    const picker = mount(vi.fn());
    fireEvent.click(screen.getByRole("button", { name: "Choose media" }));
    expect(selected()).toHaveAccessibleName("Grid");
    fireEvent.click(screen.getByRole("radio", { name: "List" }));
    picker.unmount();
    const other = mount(undefined, "b");
    expect(selected()).toHaveAccessibleName("Grid");
    other.unmount();
    mount();
    expect(selected()).toHaveAccessibleName("Table");
    await screen.findByRole("button", { name: "Edit details" });
  });

  it("stores readable media rights alongside the photographer credit", async () => {
    api.updateMediaMetadata.mockResolvedValue({});
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    for (const [label, value] of [
      ["Credit", "Reporter"],
      ["Source", "Office"],
      ["Copyright or licence", "Agency 2026"],
    ] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Save details" }));
    await waitFor(() =>
      expect(api.updateMediaMetadata).toHaveBeenCalledWith({
        data: expect.objectContaining({ credit: "Reporter\nSource · Office\n© Agency 2026" }),
      }),
    );
  });
  it("keeps failed edits for retry and dismisses only the saved dialog", async () => {
    api.updateMediaMetadata.mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce({});
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    const title = screen.getByLabelText("Image Title");
    const save = screen.getByRole("button", { name: "Save details" });
    fireEvent.change(title, { target: { value: "नया चित्र" } });
    fireEvent.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent(/editing permissions/);
    expect(title).toHaveValue("नया चित्र");
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.updateMediaMetadata).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { name: /media library/i })).toBeVisible();
  });

  it("keeps a failed crop open with its settings until the retry succeeds", async () => {
    const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const close = vi.fn();
    const image = new Image(640, 480);
    vi.stubGlobal(
      "Image",
      class {
        constructor() {
          return image;
        }
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) =>
      cb(new Blob(["crop"], { type: "image/webp" })),
    );
    render(<ImageCrop url="/image.jpg" filename="image.jpg" onSave={save} onClose={close} />);
    fireEvent.load(image);
    const upload = screen.getByRole("button", { name: "Upload as a new image" });
    const width = screen.getByRole("spinbutton", { name: /maximum width/i });
    fireEvent.change(width, { target: { value: "380" } });
    fireEvent.click(upload);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be saved/);
    expect(close).not.toHaveBeenCalled();
    expect(width).toHaveValue(380);
    fireEvent.click(upload);
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });

  it.each([1, 2])("auto-selects only an unambiguous upload (%i files)", async (count) => {
    const pick = vi.fn();
    const send = vi.fn();
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        status = 200;
        upload = {};
        open = vi.fn();
        onload = vi.fn();
        send() {
          send();
          this.onload();
        }
      },
    );
    vi.stubGlobal("crypto", {
      subtle: { digest: async (_name: string, data: ArrayBuffer) => data },
    });
    api.authorizeUpload.mockResolvedValue({
      cloud: "test",
      params: {},
      requestId: "upload",
      signature: "stub",
      apiKey: "stub",
    });
    api.finalizeUpload.mockResolvedValue({ id: "uploaded" });
    mount(pick);
    fireEvent.click(screen.getByRole("button", { name: "Choose media" }));
    const dialog = await screen.findByRole("dialog");
    const input = dialog.querySelector("input[type=file]")!;
    const files = Array.from({ length: count }, (_, i) => {
      const file = new File(["image"], "cover" + i + ".png", { type: "image/png" });
      Object.defineProperty(file, "arrayBuffer", { value: async () => Uint8Array.of(i).buffer });
      return file;
    });
    fireEvent.change(input, { target: { files } });
    await waitFor(() => expect(api.finalizeUpload).toHaveBeenCalledTimes(count));
    await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
    expect(send).toHaveBeenCalledTimes(count);
    if (count === 1) {
      expect(pick).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: "uploaded", url: "/preview.jpg", resource_type: "image" }),
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    } else {
      expect(pick).not.toHaveBeenCalled();
      expect(dialog).toBeVisible();
    }
  });
});

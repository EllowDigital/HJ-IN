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
  inspectMedia: vi.fn(),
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
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  localStorage.clear();
});

it("rechecks a missing file in record-only mode and reports a protected reference", async () => {
  const existing = await api.listMedia();
  api.listMedia.mockResolvedValue({ ...existing, canDelete: true });
  api.pendingMedia.mockResolvedValue([]);
  api.inspectMedia.mockResolvedValue({ status: "missing", history: "" });
  api.deleteMedia.mockResolvedValue({ ok: false, message: "Protected by another revision." });
  const approve = vi.spyOn(window, "confirm").mockReturnValue(true);
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Verify file" }));
  await screen.findByText(/Deletion will recheck/);
  fireEvent.click(screen.getByRole("button", { name: "Delete file" }));
  await screen.findByText(/Protected by another revision/);
  expect(approve).toHaveBeenCalledWith(expect.stringContaining("No original will be deleted"));
  expect(api.deleteMedia).toHaveBeenCalledWith({
    data: { id: "one", confirmed: true, missingOnly: true },
  });
});
it("distinguishes failed thumbnails from provider absence and retains historical references", async () => {
  const existing = await api.listMedia();
  api.listMedia.mockResolvedValue({ ...existing, canDelete: true });
  api.pendingMedia.mockResolvedValue([]);
  api.inspectMedia.mockResolvedValue({ status: "missing", history: "Revision 4 of #1005" });
  mount();
  fireEvent.error(await screen.findByAltText(""));
  await screen.findByText("Preview unavailable");
  expect(api.deleteMedia).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Verify file" }));
  await screen.findByText("Revision 4 of #1005");
  expect(screen.getByRole("button", { name: "Delete file" })).toBeDisabled();
  expect(screen.getByText(/Restore the original/)).toBeVisible();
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

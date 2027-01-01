import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeFile, removeFromProvider } from "@/lib/cms/cleanup.server";
import type { NewsClient } from "@/lib/cms/control.server";
const asset = {
  cloudinary_asset_id: "a".repeat(32),
  cloudinary_public_id: "original",
  version: 1,
  secure_url: "https://res.cloudinary.com/test/image/authenticated/v1/original.jpg",
  resource_type: "image",
  delivery_type: "authenticated",
};
const found = {
  asset_id: asset.cloudinary_asset_id,
  asset_folder: "HindustanJanmat/2026/December",
  public_id: "original",
  version: 1,
  resource_type: "image",
  type: "authenticated",
};
const request = vi.fn();
beforeEach(() => {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "test");
  vi.stubEnv("CLOUDINARY_API_KEY", "test");
  vi.stubEnv("CLOUDINARY_API_SECRET", "test");
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  request.mockReset();
});
describe("Permanent media removal", () => {
  it("matches the immutable provider identity and confirms absence after requesting invalidation", async () => {
    request
      .mockResolvedValueOnce(Response.json(found))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    await removeFromProvider(asset);
    const [url, init] = request.mock.calls[1]!;
    expect(new URL(url).searchParams.getAll("asset_ids[]")).toEqual([found.asset_id]);
    expect(new URL(url).searchParams.get("invalidate")).toBe("true");
    expect(init.method).toBe("DELETE");
    expect(request).toHaveBeenCalledTimes(3);
  });
  it("reconciles an Admin API 404 without requesting a delete", async () => {
    request.mockResolvedValueOnce(
      Response.json({ error: { message: "Resource not found" } }, { status: 404 }),
    );
    expect(await removeFromProvider(asset)).toBe("missing");
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("verifies a competing deletion and refuses an ambiguous or unauthorized response", async () => {
    request
      .mockResolvedValueOnce(Response.json(found))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(await removeFromProvider(asset)).toBe("removed");
    request.mockResolvedValueOnce(new Response("<html>404</html>", { status: 404 }));
    await expect(removeFromProvider(asset)).rejects.toThrow();
    request.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(removeFromProvider(asset)).rejects.toThrow(/verification/);
  });
  it("will not destroy a reappearing file during a record-only cleanup", async () => {
    request.mockResolvedValueOnce(Response.json(found));
    await expect(removeFromProvider(asset, true)).rejects.toThrow(/present again/);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("never deletes a different version", async () => {
    request.mockResolvedValueOnce(Response.json({ ...found, version: 2 }));
    await expect(removeFromProvider(asset)).rejects.toThrow("changed");
    expect(request).toHaveBeenCalledOnce();
  });
  it("acknowledges a completed retry only after confirming the database row is gone", async () => {
    const check = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "503" } });
    const db = {
      rpc: vi.fn().mockResolvedValue({ error: { code: "P0001" } }),
      from: () => ({
        select() {
          return this;
        },
        eq() {
          return this;
        },
        maybeSingle: check,
      }),
    } as unknown as NewsClient;
    expect(await removeFile(db, "admin", "media")).toBe("absent");
    await expect(removeFile(db, "admin", "media")).rejects.toThrow(/lock/);
    expect(request).not.toHaveBeenCalled();
  });
  it("does not contact Cloudinary for a referenced file", async () => {
    const db = {
      rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    } as unknown as NewsClient;
    await expect(removeFile(db, "admin", "media")).rejects.toThrow("references");
    expect(request).not.toHaveBeenCalled();
  });
  it("leaves failed requests pending, and retries without issuing a second delete if the first completed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const rpc = vi.fn().mockResolvedValue({ data: found.asset_id, error: null });
    const db = {
      rpc,
      from: () => ({
        select() {
          return this;
        },
        eq() {
          return this;
        },
        maybeSingle: async () => ({ data: asset }),
      }),
    } as unknown as NewsClient;
    request
      .mockResolvedValueOnce(Response.json(found))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(removeFile(db, "admin", "media")).rejects.toThrow("incomplete");
    expect(rpc).toHaveBeenCalledOnce();
    request.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await removeFile(db, "admin", "media");
    expect(rpc).toHaveBeenLastCalledWith("hj_finish_media", {
      _id: "media",
      _actor: "admin",
      _asset_id: found.asset_id,
    });
    expect(request).toHaveBeenCalledTimes(3);
  });
});

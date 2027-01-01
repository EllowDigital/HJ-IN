import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewsClient } from "@/lib/cms/control.server";
import { inspectBatch, scanMedia, forgetVerification } from "@/lib/cms/media-verification.server";
import { replaceImage, validatedReceipt } from "@/lib/cms/media-replacement.server";
import { removeFile } from "@/lib/cms/cleanup.server";
import { uploadGuard } from "@/lib/cms/media";

const folder = "HindustanJanmat/2027/January";
const name = folder + "/article-1036";
const url = "https://res.cloudinary.com/hj/image/authenticated/";
const token = "63ae05da-c920-4c30-8320-e9ea8972a61b";
const row = {
  id: "one",
  cloudinary_asset_id: "a".repeat(32),
  cloudinary_public_id: name,
  secure_url: url + "v1/" + name + ".jpg",
  resource_type: "image",
  delivery_type: "authenticated",
  version: 1,
  folder,
  format: "jpg",
  status: "ready",
};
const current = {
  asset_id: row.cloudinary_asset_id,
  public_id: name,
  type: "authenticated",
  resource_type: "image",
  width: 640,
  height: 480,
  bytes: 1024,
  version: 1,
  format: "jpg",
  asset_folder: folder,
  secure_url: row.secure_url,
  context: { custom: { author: "Desk" } },
};
const thumbnail = {
  ...current,
  version: 2,
  width: 720,
  secure_url: url + "v2/" + name + ".jpg",
  context: { custom: { hj_image_change: token } },
};
const image = new File([Uint8Array.of(255, 216, 255, 224, 255, 217)], "new.jpg", {
  type: "image/jpeg",
});
const input = { id: row.id, version: 1, file: image, mode: "replace" as const };
const request = vi.fn();
const absent = () => Response.json({ error: { message: "Resource not found" } }, { status: 404 });
const preset = () =>
  Response.json({
    unsigned: false,
    settings: { eval: uploadGuard("image"), overwrite: false, type: "authenticated" },
  });
function inventory(restore = false, resumed = false) {
  const rpc = vi
    .fn()
    .mockResolvedValueOnce({ data: { token, restore, resumed }, error: null })
    .mockResolvedValue({ data: token, error: null });
  const db = {
    rpc,
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: async () => ({ data: row, error: null }),
    }),
  } as unknown as NewsClient;
  return { db, rpc };
}

beforeEach(() => {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "hj");
  vi.stubEnv("CLOUDINARY_API_KEY", "test");
  vi.stubEnv("CLOUDINARY_API_SECRET", "test-only-secret");
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  forgetVerification("one");
  forgetVerification("two");
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  request.mockReset();
});
describe("Cloudinary inventory checks", () => {
  it("groups reads by immutable ID, shares simultaneous requests and bypasses fresh cache only on demand", async () => {
    const other = { ...row, id: "two", cloudinary_asset_id: "b".repeat(32) };
    request
      .mockResolvedValueOnce(Response.json({ resources: [current] }))
      .mockResolvedValueOnce(absent())
      .mockResolvedValueOnce(absent());
    const [a, b] = await Promise.all([
      inspectBatch([row, other], false),
      inspectBatch([row, other], false),
    ]);
    expect(a).toEqual(b);
    expect(a.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "one", status: "present" }),
        expect.objectContaining({ id: "two", status: "missing" }),
      ]),
    );
    const endpoint = new URL(request.mock.calls[0]?.[0]);
    expect(endpoint.pathname).toBe("/v1_1/hj/resources/by_asset_ids");
    expect(endpoint.searchParams.getAll("asset_ids[]")).toEqual([
      row.cloudinary_asset_id,
      other.cloudinary_asset_id,
    ]);
    await inspectBatch([row, other], false);
    expect(request).toHaveBeenCalledTimes(3);
    request.mockResolvedValueOnce(Response.json({ resources: [thumbnail] }));
    expect((await inspectBatch([row], true)).results[0]?.status).toBe("failed");
    expect(request).toHaveBeenCalledTimes(4);
  });
  it("will not confuse reused public IDs, malformed results or access failures with missing files", async () => {
    request
      .mockResolvedValueOnce(Response.json({ resources: [] }))
      .mockResolvedValueOnce(absent())
      .mockResolvedValueOnce(Response.json({ ...current, asset_id: "b".repeat(32) }))
      .mockResolvedValueOnce(Response.json({ resources: [current], next_cursor: "partial" }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response("error", { status: 502 }));
    for (let i = 0; i < 4; i++)
      expect((await inspectBatch([row], true)).results[0]?.status).toBe("failed");
    await expect(inspectBatch(Array(11).fill(row), false)).rejects.toThrow(/batch/);
  });
  it("pages through all ready records and never trusts the current list filters", async () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({
      ...row,
      id: "r" + i,
      cloudinary_asset_id: i.toString(16).padStart(32, "0"),
    }));
    let cursor = "";
    const db = {
      from: () => ({
        select() {
          return this;
        },
        eq(field: string, status: string) {
          expect([field, status]).toEqual(["status", "ready"]);
          return this;
        },
        order(key: string) {
          expect(key).toBe("id");
          return this;
        },
        limit(count: number) {
          expect(count).toBe(11);
          return this;
        },
        gt(_key: string, id: string) {
          cursor = id;
          return this;
        },
        get data() {
          return cursor ? rows.slice(10) : rows;
        },
        get count() {
          return cursor ? null : 11;
        },
      }),
    } as unknown as NewsClient;
    const all = rows.map((r) => ({ ...current, asset_id: r.cloudinary_asset_id }));
    request
      .mockResolvedValueOnce(Response.json({ resources: all.slice(0, 10) }))
      .mockResolvedValueOnce(Response.json({ resources: all.slice(10) }));
    const one = await scanMedia(db, null, false, false);
    const two = await scanMedia(db, one.next, false, false);
    expect([one.total, one.next, one.results.length, two.next, two.results.length]).toEqual([
      11,
      "r9",
      10,
      null,
      1,
    ]);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("treats empty verification errors as failed and pauses when the provider limits requests", async () => {
    request
      .mockResolvedValueOnce(Response.json({ resources: [] }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect((await inspectBatch([row], true)).results[0]?.status).toBe("failed");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      request.mockResolvedValueOnce(new Response(null, { status: 420 }));
      const limited = await inspectBatch([row], true);
      expect(limited.warning).toMatch(/rate limit/i);
      expect((await inspectBatch([row], true)).results[0]?.status).toBe("failed");
      expect(request).toHaveBeenCalledTimes(3);
      vi.setSystemTime(new Date(Date.now() + 61000));
      request.mockResolvedValueOnce(Response.json({ resources: [current] }));
      expect((await inspectBatch([row], true)).results[0]?.status).toBe("present");
    } finally {
      vi.useRealTimers();
    }
  });
  it("deletes an orphan through a version-bound transaction without a Cloudinary DELETE", async () => {
    const { db, rpc } = inventory();
    rpc.mockReset().mockResolvedValue({ data: current.asset_id, error: null });
    request.mockResolvedValueOnce(absent()).mockResolvedValueOnce(absent());
    expect(await removeFile(db, "admin", "one", true, 1)).toBe("missing");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("hj_media_removal", {
      _actor: "admin",
      _id: "one",
      _version: 1,
      _missing: true,
      _asset_id: current.asset_id,
    });
    expect(request.mock.calls.every((c) => !c[1]?.method)).toBe(true);
  });
  it("does not claim a restored, stale or occupied record", async () => {
    const { db, rpc } = inventory();
    await expect(removeFile(db, "admin", "one", true, 2)).rejects.toThrow(/changed/);
    request
      .mockResolvedValueOnce(absent())
      .mockResolvedValueOnce(Response.json({ ...current, asset_id: "b".repeat(32) }));
    await expect(removeFile(db, "admin", "one", true, 1)).rejects.toThrow(/present again/);
    expect(rpc).not.toHaveBeenCalled();
  });
});
describe("administrator image replacement", () => {
  it("overwrites only the current image, requests invalidation and commits verified delivery metadata", async () => {
    const { db, rpc } = inventory();
    request
      .mockResolvedValueOnce(Response.json(current))
      .mockResolvedValueOnce(preset())
      .mockResolvedValueOnce(Response.json(thumbnail))
      .mockResolvedValueOnce(Response.json(thumbnail));
    expect(await replaceImage(db, "admin", input)).toBe(2);
    const [endpoint, opts] = request.mock.calls[2]!;
    expect(endpoint).toBe("https://api.cloudinary.com/v1_1/hj/image/upload");
    const form = Object.fromEntries(opts.body.entries());
    expect(form).toMatchObject({
      public_id: name,
      asset_folder: folder,
      type: "authenticated",
      format: "jpg",
      overwrite: "true",
      invalidate: "true",
      upload_preset: "hj_signed_images_v1",
      context: "author=Desk|hj_image_change=" + token,
    });
    expect(form["signature"]).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(form)).not.toContain("test-only-secret");
    expect(rpc.mock.calls[1]?.[1]).toMatchObject({
      _action: "commit",
      _id: "one",
      _actor: "admin",
      _version: 1,
      _token: token,
      _asset: { version: 2, asset_id: current.asset_id, public_id: name, width: 720 },
    });
    expect(rpc.mock.calls[1]?.[1]._asset).not.toHaveProperty("filename");
  });
  it("restores a confirmed missing asset under its original public ID without overwriting another image", async () => {
    const { db, rpc } = inventory(true);
    const restored = { ...thumbnail, asset_id: "d".repeat(32) };
    request
      .mockResolvedValueOnce(absent())
      .mockResolvedValueOnce(absent())
      .mockResolvedValueOnce(preset())
      .mockResolvedValueOnce(Response.json(restored))
      .mockResolvedValueOnce(Response.json(restored));
    expect(await replaceImage(db, "admin", { ...input, mode: "restore" })).toBe(2);
    expect(request.mock.calls[3]?.[1].body.get("overwrite")).toBe("false");
    expect(rpc.mock.calls[1]?.[1]._asset.asset_id).toBe(restored.asset_id);
  });
  it("rejects a public ID collision before any overwrite and releases the reservation", async () => {
    const { db, rpc } = inventory(true);
    request.mockResolvedValueOnce(Response.json(current));
    await expect(replaceImage(db, "admin", { ...input, mode: "restore" })).rejects.toThrow(
      /present again/,
    );
    expect(rpc.mock.calls[1]?.[1]._action).toBe("release");
    expect(request).toHaveBeenCalledOnce();
  });
  it("leaves an uncertain change recoverable and resumes without uploading twice", async () => {
    const original = inventory();
    request
      .mockResolvedValueOnce(Response.json(current))
      .mockResolvedValueOnce(preset())
      .mockRejectedValueOnce(new Error("timeout"));
    await expect(replaceImage(original.db, "admin", input)).rejects.toThrow(/unfinished/);
    expect(original.rpc).toHaveBeenCalledOnce();
    const retry = inventory(false, true);
    request.mockResolvedValueOnce(Response.json(thumbnail));
    expect(await replaceImage(retry.db, "admin", { ...input, mode: "resume" })).toBe(2);
    expect(request.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(1);
    expect(retry.rpc.mock.calls[1]?.[1]._action).toBe("commit");
  });
  it("rejects a wrong receipt, spoofed image bytes or missing database contract", async () => {
    const { db, rpc } = inventory();
    for (const patch of [
      { asset_id: "d".repeat(32) },
      { version: 1 },
      { format: "png" },
      { secure_url: "https://example.invalid/bad.jpg" },
      { public_id: "other" },
    ])
      await expect(validatedReceipt(row, { ...thumbnail, ...patch }, false)).rejects.toThrow();
    await expect(
      replaceImage(db, "admin", {
        ...input,
        file: new File(["bad"], "text.jpg", { type: "image/jpeg" }),
      }),
    ).rejects.toThrow(/contents/);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockReset().mockResolvedValue({ error: { code: "PGRST202" } });
    await expect(replaceImage(db, "admin", input)).rejects.toThrow(/managed media/);
    expect(request).not.toHaveBeenCalled();
  });
});

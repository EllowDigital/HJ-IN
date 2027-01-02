import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewsClient } from "@/lib/cms/control.server";
import {
  inspectBatch,
  revisionLinks,
  loadMediaInventory,
  scanMedia,
  forgetVerification,
} from "@/lib/cms/media-verification.server";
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
    const [a, b, overlap] = await Promise.all([
      inspectBatch([row, other], false),
      inspectBatch([row, other], false),
      inspectBatch([other], false),
    ]);
    expect(overlap.results.map((item) => item.id)).toEqual(["two"]);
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
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 365 * 86400000);
    await inspectBatch([row, other], false);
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
  it("reads 100 saved results per page without contacting Cloudinary or using the current display filters", async () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({
      id: "r" + i,
      version: 1,
      media_catalog: { filename: "photo-" + i + ".jpg" },
    }));
    let cursor = "";
    const rpc = vi.fn((_name: string, params: { _ids: string[] }) => ({
      data: params._ids.map((id) => ({ id, version: 1, status: "present", reason: "" })),
      error: null,
    }));
    const db = {
      rpc,
      from: () => ({
        select() {
          return this;
        },
        eq(key: string, value: string) {
          expect([key, value]).toEqual(["status", "ready"]);
          return this;
        },
        order(key: string) {
          expect(key).toBe("id");
          return this;
        },
        limit(count: number) {
          expect(count).toBe(101);
          return this;
        },
        gt(_key: string, id: string) {
          cursor = id;
          return this;
        },
        get data() {
          return cursor ? rows.slice(100) : rows;
        },
        get count() {
          return cursor ? null : 101;
        },
      }),
    } as unknown as NewsClient;
    const scope = { db, service: db, admin: false, actor: "editor" };
    const one = await loadMediaInventory(scope, null),
      two = await loadMediaInventory(scope, one.next);
    expect([one.total, one.next, one.rows.length, two.next, two.rows.length]).toEqual([
      101,
      "r99",
      100,
      null,
      1,
    ]);
    expect(one.rows.every((item) => item.saved?.status === "present")).toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("checks revision protection once for the page and fails closed on an incomplete reply", async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: { one: "Revision 30 of #1036", two: "" } })
      .mockResolvedValueOnce({ error: { code: "42501" } });
    const db = { rpc } as unknown as NewsClient;
    expect((await revisionLinks(db, [])).size).toBe(0);
    const links = await revisionLinks(db, ["one", "two", "three"]);
    expect(Array.from(links.values())).toEqual(["Revision 30 of #1036", "", "unknown"]);
    expect(rpc).toHaveBeenCalledOnce();
    expect((await revisionLinks(db, ["two"])).get("two")).toBe("unknown");
    expect(request).not.toHaveBeenCalled();
  });
  it("claims only unverified media and saves each provider result once", async () => {
    const other = {
      ...row,
      id: "two",
      cloudinary_asset_id: "b".repeat(32),
      resource_type: "video",
      secure_url: url.replace("/image/", "/video/") + "v1/clip.mp4",
      cloudinary_public_id: "clip",
    };
    const video = {
      ...current,
      asset_id: other.cloudinary_asset_id,
      resource_type: "video",
      public_id: "clip",
    };
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: [
          { id: "one", status: "present", version: 1, reason: "" },
          { id: "two", status: "unchecked", version: 1, reason: "" },
        ],
      })
      .mockResolvedValueOnce({ data: [{ id: "two", status: "present", version: 1, reason: "" }] });
    const db = {
      rpc,
      from: () => ({
        select() {
          return this;
        },
        eq() {
          return this;
        },
        in() {
          return this;
        },
        order: async () => ({ data: [row, other] }),
      }),
    } as unknown as NewsClient;
    const scope = { db, service: db, admin: false, actor: "writer" };
    const files = [
      { id: "one", version: 1 },
      { id: "two", version: 1 },
    ];
    request.mockResolvedValueOnce(Response.json({ resources: [video] }));
    const scan = await scanMedia(scope, files, false);
    expect(scan.results.map((item) => item.id).sort()).toEqual(["one", "two"]);
    expect(new URL(request.mock.calls[0]![0]).searchParams.getAll("asset_ids[]")).toEqual([
      video.asset_id,
    ]);
    expect(rpc.mock.calls[1]?.[1]).toMatchObject({
      _action: "save",
      _ids: ["two"],
      _run: rpc.mock.calls[0]?.[1]._run,
    });
    rpc.mockResolvedValueOnce({
      data: files.map((f) => ({ ...f, status: "present", reason: "" })),
    });
    const saved = await scanMedia(scope, files, false);
    expect(saved.results).toHaveLength(2);
    expect(request).toHaveBeenCalledOnce();
    await expect(scanMedia(scope, files, true)).rejects.toThrow(/Administrator/);
    rpc.mockResolvedValueOnce({ error: { code: "503" } });
    await expect(scanMedia(scope, files, false)).rejects.toThrow(/history/);
    expect(request).toHaveBeenCalledOnce();
    await expect(scanMedia(scope, [files[0]!, files[0]!], false)).rejects.toThrow(/batch/);
  });
  it("does not start duplicate work for an active database reservation", async () => {
    const rpc = vi
      .fn()
      .mockResolvedValue({ data: [{ id: "one", status: "busy", version: 1, reason: "" }] });
    const db = {
      rpc,
      from: () => ({
        select() {
          return this;
        },
        eq() {
          return this;
        },
        in() {
          return this;
        },
        order: async () => ({ data: [row] }),
      }),
    } as unknown as NewsClient;
    const result = await scanMedia(
      { db, service: db, admin: true, actor: "admin" },
      [{ id: "one", version: 1 }],
      true,
    );
    expect(result.warning).toMatch(/Another session/);
    expect(request).not.toHaveBeenCalled();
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
  it("rejects empty and ambiguous errors for either identity before any database write", async () => {
    const { db, rpc } = inventory();
    request
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(absent())
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ error: { message: "Not found" } }, { status: 404 }))
      .mockResolvedValueOnce(
        Response.json({ error: { message: "Account not found" } }, { status: 404 }),
      );
    for (let i = 0; i < 4; i++)
      await expect(removeFile(db, "admin", "one", true, 1)).rejects.toThrow(/verification/);
    expect(request).toHaveBeenCalledTimes(5);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("reuses the two fresh absence checks on a legacy database with no provider delete", async () => {
    const { db, rpc } = inventory();
    rpc
      .mockReset()
      .mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } })
      .mockResolvedValueOnce({ data: current.asset_id, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    request.mockResolvedValueOnce(absent()).mockResolvedValueOnce(absent());
    expect(await removeFile(db, "admin", "one", true, 1)).toBe("missing");
    expect(rpc.mock.calls.map((call) => call[0])).toEqual([
      "hj_media_removal",
      "hj_claim_media",
      "hj_finish_media",
    ]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls.every((call) => !call[1]?.method)).toBe(true);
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

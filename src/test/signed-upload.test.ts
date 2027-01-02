import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  authorizeUpload,
  finalizeUpload,
  verifyMediaBatch,
  replaceMediaImage,
  deleteMedia,
} from "@/lib/cms/media.functions";
import { cloudinarySignature } from "@/lib/cms/cloudinary.server";
import { uploadGuard, uploadPresets } from "@/lib/cms/media";

const calls = vi.hoisted(() => ({
  staff: vi.fn(),
  rpc: vi.fn(),
  insert: vi.fn(),
  read: vi.fn(),
  duplicate: vi.fn(),
  api: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    handler: vi.fn(),
    middleware() {
      return this;
    },
    validator(schema: { parse: (input: unknown) => unknown } | ((input: unknown) => unknown)) {
      return {
        handler:
          (run: (args: unknown) => unknown) =>
          ({ data }: { data: unknown }) =>
            run({
              data: typeof schema === "function" ? schema(data) : schema.parse(data),
              context: {
                userId: "staff",
                supabase: {
                  from: () => ({
                    select() {
                      return this;
                    },
                    eq() {
                      return this;
                    },
                    limit() {
                      return this;
                    },
                    maybeSingle: calls.duplicate,
                  }),
                },
              },
            }),
      };
    },
  }),
}));
vi.mock("@tanstack/react-start/server", () => ({ setResponseHeader: vi.fn() }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/cms/staff.server", () => ({ requireStaff: calls.staff }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: calls.rpc,
    from: () => ({
      insert: calls.insert,
      select() {
        return this;
      },
      eq() {
        return this;
      },
      is() {
        return this;
      },
      gt() {
        return this;
      },
      limit() {
        return this;
      },
      maybeSingle: calls.read,
    }),
  },
}));
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-31T18:30:00.000Z"));
  vi.stubEnv("CLOUDINARY_API_KEY", "example-public-key");
  vi.stubEnv("CLOUDINARY_API_SECRET", "test-private-signing-value");
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "example-media-account");
  vi.stubGlobal("fetch", calls.api);
  calls.staff.mockResolvedValue("editor");
  calls.duplicate.mockResolvedValue({ data: null });
  calls.insert.mockResolvedValue({ error: null });
  calls.rpc.mockResolvedValueOnce({ data: 7 }).mockResolvedValue({ data: "saved-id" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const data = {
  original: "sample.png",
  hash: "a".repeat(64),
  bytes: 1000,
  title: "नई खबर",
  number: 1030,
  kind: "media" as const,
  type: "image" as const,
  purpose: "articles/images" as const,
};
function preset(type: "image" | "video") {
  calls.api.mockResolvedValueOnce(
    Response.json({
      unsigned: false,
      settings: { type: "authenticated", overwrite: false, eval: uploadGuard(type) },
    }),
  );
}
describe("signed media workflow", () => {
  it.each([
    "articles/images",
    "articles/videos",
    "authors",
    "galleries",
    "thumbnails",
    "branding",
  ] as const)("authorizes and finalizes %s using the server calendar", async (purpose) => {
    const type = purpose === "articles/videos" ? "video" : "image";
    preset(type);
    const payload = {
      ...data,
      purpose,
      type,
      asset_folder: "do-not-use",
      folder: "outside",
      public_id: "outside/file",
    } as const;
    const auth = await authorizeUpload({ data: payload });
    const request = calls.insert.mock.calls[0]?.[0];
    expect(auth.params).toMatchObject({
      asset_folder: "HindustanJanmat/2027/January",
      type: "authenticated",
      upload_preset: uploadPresets[type],
      overwrite: false,
    });
    expect(auth.params).not.toHaveProperty("folder");
    expect(auth.params.public_id.startsWith(auth.params.asset_folder + "/")).toBe(true);
    expect(request).toMatchObject({
      folder: auth.params.asset_folder,
      expected_public_id: auth.params.public_id,
      id: auth.requestId,
      requested_by: "staff",
    });
    expect(auth.signature).toBe(
      await cloudinarySignature(auth.params, "test-private-signing-value"),
    );
    expect(JSON.stringify(auth)).not.toContain("test-private-signing-value");
    calls.read.mockResolvedValueOnce({ data: request });
    const asset = {
      ...auth.params,
      asset_id: "af".repeat(16),
      resource_type: type,
      format: type === "video" ? "mp4" : "png",
      width: 20,
      height: 10,
      bytes: 1000,
      duration: 10,
      version: 1,
      created_at: new Date().toISOString(),
      secure_url:
        "https://res.cloudinary.com/example-media-account/" +
        type +
        "/authenticated/v1/" +
        auth.params.public_id,
    };
    calls.api.mockResolvedValueOnce(Response.json(asset));
    expect(await finalizeUpload({ data: { requestId: auth.requestId } })).toEqual({
      id: "saved-id",
      version: asset.version,
    });
    expect(calls.rpc).toHaveBeenCalledWith("finalize_news_upload", {
      _request: request.id,
      _actor: "staff",
      _asset: asset,
    });
    calls.read.mockResolvedValueOnce({ data: { ...request, media_asset_id: "saved-id" } });
    expect(await finalizeUpload({ data: { requestId: auth.requestId } })).toEqual({
      id: "saved-id",
    });
    expect(calls.api).toHaveBeenCalledTimes(2);
  });
  it("requires active administrator authorization for forced scans, replacements and deletions", async () => {
    calls.staff.mockRejectedValue(new Error("Admin required"));
    const id = "cb045e6a-f731-4231-9ed9-7a32d6b464ff";
    const form = new FormData();
    form.set("id", id);
    form.set("version", "1");
    form.set("confirmed", "yes");
    form.set("mode", "replace");
    form.set("file", new File(["jpeg"], "upload.jpg", { type: "image/jpeg" }));
    await expect(replaceMediaImage({ data: form })).rejects.toThrow(/Admin/);
    await expect(
      deleteMedia({ data: { id, confirmed: true, missingOnly: true, version: 1 } }),
    ).rejects.toThrow(/Admin/);
    await expect(
      verifyMediaBatch({ data: { files: [{ id, version: 1 }], force: true } }),
    ).rejects.toThrow(/Admin/);
    expect(calls.staff.mock.calls.map((call) => call[2])).toEqual([true, true, true]);
    expect(calls.rpc).not.toHaveBeenCalled();
    expect(calls.api).not.toHaveBeenCalled();
  });
  it("denies non-staff before provider access", async () => {
    calls.staff.mockRejectedValueOnce(new Error("Staff required"));
    await expect(authorizeUpload({ data })).rejects.toThrow("Staff required");
    expect(calls.api).not.toHaveBeenCalled();
  });
  it("resumes an interrupted transfer with the same non-overwriting destination", async () => {
    preset("image");
    calls.insert.mockResolvedValueOnce({ error: { code: "HJ409" } });
    calls.read.mockResolvedValueOnce({
      data: {
        id: "previous",
        expected_public_id: "HindustanJanmat/2026/December/existing",
        folder: "HindustanJanmat/2026/December",
      },
    });
    const retry = await authorizeUpload({ data });
    expect(retry.requestId).toBe("previous");
    expect(retry.params).toMatchObject({
      public_id: "HindustanJanmat/2026/December/existing",
      overwrite: false,
    });
  });
  it("refuses duplicates before contacting Cloudinary or reserving another ID", async () => {
    calls.duplicate.mockResolvedValueOnce({ data: { filename: "known.png" } });
    await expect(authorizeUpload({ data })).rejects.toThrow("already uploaded");
    expect(calls.api).not.toHaveBeenCalled();
    expect(calls.insert).not.toHaveBeenCalled();
  });
});

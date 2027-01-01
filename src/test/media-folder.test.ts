import { describe, expect, it, vi } from "vitest";
import { mediaFolder, reconcileFolder, uploadDestination } from "@/lib/cms/media-folder";
import { mediaStem } from "@/lib/cms/slug";
import { cloudinarySignature } from "@/lib/cms/cloudinary.server";

const sample = {
  asset_id: "ab".repeat(16),
  public_id: "hindustan-janmat/articles/images/existing",
  asset_folder: "",
  resource_type: "image",
  type: "authenticated",
  version: 3,
  bytes: 20,
  secure_url: "https://res.cloudinary.com/test/image/authenticated/v3/existing.jpg",
  created_at: "2026-12-31T18:30:00Z",
};
describe("Cloudinary publication calendar", () => {
  it.each([
    ["2026-12-31T18:29:59.999Z", "2026/December"],
    ["2026-12-31T18:30:00Z", "2027/January"],
    ["2028-02-29T18:29:59Z", "2028/February"],
    ["2028-02-29T18:30:00Z", "2028/March"],
  ])("uses the upload timestamp in India at %s", (date, folder) => {
    expect(mediaFolder(new Date(date))).toBe("HindustanJanmat/" + folder);
  });
  it.each(["body", "cover", "social", "media", "video"] as const)(
    "signs both destinations for %s",
    async (kind) => {
      const params = uploadDestination(
        mediaStem("उत्तर प्रदेश", 1026, kind, 5),
        new Date(sample.created_at),
      );
      expect(params.asset_folder).toBe("HindustanJanmat/2027/January");
      expect(params.public_id).toMatch(/^HindustanJanmat\/2027\/January\/[a-z0-9-]+$/);
      expect(await cloudinarySignature(params, "test")).not.toBe(
        await cloudinarySignature({ ...params, asset_folder: "elsewhere" }, "test"),
      );
    },
  );
  it("rejects a client-supplied path or invalid timestamp", () => {
    expect(() => uploadDestination("../escape")).toThrow();
    expect(() => mediaFolder(new Date("invalid"))).toThrow();
  });
  it.each(["image", "video", "raw"])(
    "moves a %s asset once without changing its URL or public ID",
    async (resource_type) => {
      const original = { ...sample, resource_type };
      const moved = { ...original, asset_folder: "HindustanJanmat/2027/January" };
      const admin = vi
        .fn()
        .mockResolvedValueOnce(Response.json({}))
        .mockResolvedValueOnce(Response.json(moved));
      const verified = await reconcileFolder(original, admin);
      expect(verified).toEqual(moved);
      expect(admin.mock.calls[0]?.[0]).toBe("/resources/" + original.asset_id);
      expect(Object.fromEntries(admin.mock.calls[0]?.[1])).toEqual({
        asset_folder: moved.asset_folder,
      });
      expect(await reconcileFolder(verified, admin)).toEqual(moved);
      expect(admin).toHaveBeenCalledTimes(2);
    },
  );
  it("refuses a provider identity change before saving a reference", async () => {
    const admin = vi
      .fn()
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({ ...sample, version: 4 }));
    await expect(reconcileFolder(sample, admin)).rejects.toThrow("asset changed");
    expect(admin).toHaveBeenCalledTimes(2);
  });
});

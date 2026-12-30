import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolvePublishedId } from "@/data/publication.server";

const state = vi.hoisted(() => {
  const end = vi.fn();
  const query = { select: vi.fn(), eq: vi.fn(), lte: vi.fn(), maybeSingle: end };
  return { end, query, from: vi.fn() };
});
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: state.from }),
}));
vi.mock("@/lib/cms/cloudinary.server", () => ({ mediaDeliveryUrl: vi.fn() }));

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-publishable-placeholder");
  state.from.mockReturnValue(state.query);
  state.query.select.mockReturnValue(state.query);
  state.query.eq.mockReturnValue(state.query);
  state.query.lte.mockReturnValue(state.query);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("Public article id resolution", () => {
  it("opens the current slug and permanent number after an editor renames a story", async () => {
    state.end.mockResolvedValue({
      data: { slug: "updated-headline", article_number: 1011 },
      error: null,
    });
    expect(await resolvePublishedId("article-id")).toEqual({
      slug: "updated-headline",
      articleNumber: 1011,
    });
    expect(state.query.eq).toHaveBeenCalledWith("id", "article-id");
  });
  it("resolves a permanent number to the current Hindi story", async () => {
    state.end.mockResolvedValue({ data: { slug: "badla-hua", article_number: 1001 }, error: null });
    expect(await resolvePublishedId("1001")).toEqual({ slug: "badla-hua", articleNumber: 1001 });
    expect(state.query.eq).toHaveBeenCalledWith("article_number", "1001");
    expect(state.query.eq).toHaveBeenCalledWith("language", "hi");
  });
  it("rechecks publication before accepting a historical slug", async () => {
    state.end
      .mockResolvedValueOnce({ data: { article_id: "mapped" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    expect(await resolvePublishedId("purani-khabar", true)).toBeNull();
    expect(state.query.eq).toHaveBeenCalledWith("alias", "purani-khabar");
    expect(state.query.eq).toHaveBeenCalledWith("id", "mapped");
  });
  it("only resolves stories whose publication time has arrived", async () => {
    state.end.mockResolvedValue({ data: null, error: null });
    expect(await resolvePublishedId("article-id")).toBeNull();
    expect(state.query.eq).toHaveBeenCalledWith("status", "published");
    expect(state.query.lte).toHaveBeenCalledWith("published_at", expect.any(String));
  });
  it("does not disguise a service failure as an available story", async () => {
    state.end.mockResolvedValue({ data: null, error: { message: "failure" } });
    await expect(resolvePublishedId("article-id")).rejects.toThrow("ख़बर का पता नहीं मिला।");
  });
});

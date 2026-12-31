// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { staffRoles, hasRight, canAssignRole, canDeleteStaff } from "@/lib/cms/permissions";
import { byline, blankEditorial } from "@/lib/cms/desk";
import { articleInputSchema } from "@/lib/cms/article-input";
import { addresses, richMail, renderMail } from "@/lib/cms/mail";
import {
  subscriptionLink,
  consentRequest,
  verifyWebhook,
  mailWorker,
  subscriptionsReady,
} from "@/lib/cms/mail.server";

const id = "11000000-0000-4000-8000-000000000001";
const other = "11000000-0000-4000-8000-000000000002";
const primary = { id, kind: "primary", visible: true };
const credit = { id: other, kind: "translation", visible: false };
describe("Newsroom access and identity", () => {
  it("limits administrator, reviewer and technical privileges separately", () => {
    expect(staffRoles).toHaveLength(7);
    const admins = ["super_admin", "admin"];
    for (const role of staffRoles) {
      expect(hasRight(role, "assign_authors")).toBe(admins.includes(role));
      expect(hasRight(role, "publish")).toBe(admins.includes(role));
      expect(hasRight(role, "system")).toBe(role === "super_admin");
      expect(hasRight(role, "review")).toBe(
        [...admins, "managing_editor", "editor"].includes(role),
      );
      expect(canAssignRole(role, null, "super_admin", false)).toBe(role === "super_admin");
      expect(canAssignRole(role, "super_admin", "journalist", false, true)).toBe(false);
      expect(canDeleteStaff(role, "super_admin", false)).toBe(false);
    }
  });
  it("validates a unique, visible first author and allows private collaborators", () => {
    expect(byline.parse([primary, credit])).toHaveLength(2);
    for (const candidate of [
      [credit, primary],
      [primary, { ...credit, id }],
      [{ ...primary, visible: false }],
      [primary, { ...primary, id: other }],
    ])
      expect(byline.safeParse(candidate).success).toBe(false);
  });
  it("checks English content, translation numbers and agreement with the primary credit", () => {
    const article = {
      title: "Parliament meets",
      language: "en",
      translation_of: "12345",
      id: null,
      expected_updated_at: null,
      subtitle: "",
      slug: "parliament-meets",
      excerpt: "",
      content: {
        version: 1,
        blocks: [{ type: "paragraph", content: [{ type: "text", text: "In session today." }] }],
      },
      category_id: id,
      location_scope: "none",
      location_state: null,
      location_city: null,
      author_id: id,
      credits: [primary, credit],
      editorial: blankEditorial,
      featured_media_id: null,
      social_media_id: null,
      status: "in_review",
      is_featured: false,
      is_breaking: false,
      seo_title: "",
      seo_description: "",
      scheduled_at: null,
      published_at: null,
      tags: [],
      media: [],
    };
    expect(articleInputSchema.parse(article).language).toBe("en");
    for (const change of [
      { author_id: other },
      { translation_of: "-1" },
      { title: "समाचार" },
      { language: "hi" },
      { editorial: { ...blankEditorial, canonical: "http://example.invalid" } },
    ])
      expect(articleInputSchema.safeParse({ ...article, ...change }).success).toBe(false);
  });
});
describe("Mail without provider calls", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("escapes template variables, accepts only known formatting and links to permanent IDs", () => {
    const recipient = "reader@example.invalid";
    const body = JSON.stringify({
      type: "doc",
      content: [{ type: "text", text: "{{email}} <script>", marks: [{ type: "bold" }] }],
    });
    const page = renderMail({
      lang: "hi",
      subject: "{{publication}} <img>",
      recipient,
      body,
      stories: [{ article_number: 1042, title: "<tag>" }],
      unsubscribe: "https://example.invalid/stop",
    });
    expect(page).toContain("<strong>" + recipient + " &lt;script&gt;</strong>");
    expect(page).toContain("/n/1042");
    expect(page).toContain("सदस्यता समाप्त");
    expect(page).not.toContain("<tag>");
    expect(() =>
      richMail(
        JSON.stringify({
          type: "text",
          text: "click",
          marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
        }),
        recipient,
      ),
    ).toThrow();
    expect(() => richMail('{"type":"iframe"}', recipient)).toThrow();
    expect(addresses("X@example.invalid, x@EXAMPLE.invalid; y@example.invalid")).toEqual([
      "x@example.invalid",
      "y@example.invalid",
    ]);
  });
  it("requires a valid signature for the exact body and bounded provider timestamp", () => {
    const key = Buffer.alloc(32, 5),
      stamp = "1800000000",
      body = '{"type":"email.delivered"}';
    const signature = createHmac("sha256", key)
      .update("evt." + stamp + "." + body)
      .digest("base64");
    const headers = new Headers({
      "svix-id": "evt",
      "svix-timestamp": stamp,
      "svix-signature": "v1,old v1," + signature,
    });
    const secret = "whsec_" + key.toString("base64"),
      now = Number(stamp) * 1000;
    expect(verifyWebhook(headers, body, secret, now)).toBe(true);
    expect(verifyWebhook(headers, body + " ", secret, now)).toBe(false);
    expect(verifyWebhook(headers, body, secret, now + 301000)).toBe(false);
    expect(verifyWebhook(headers, body, "", now)).toBe(false);
  });
  it("keeps link previews read-only and rejects changes to the signed action", async () => {
    vi.stubEnv("NEWSROOM_V2", "true");
    vi.stubEnv("MAIL_LINK_SECRET", "x".repeat(32));
    const net = vi.fn();
    vi.stubGlobal("fetch", net);
    const link = subscriptionLink("confirm", id, other);
    const preview = await consentRequest(new Request(link));
    expect(preview.status).toBe(200);
    expect(await preview.text()).toContain('method="post"');
    expect(
      (
        await consentRequest(
          new Request(link.replace("confirm.", "unsubscribe."), { method: "POST" }),
        )
      ).status,
    ).toBe(400);
    expect(net).not.toHaveBeenCalled();
  });
  it("disables marketing and rejects unauthenticated workers before obtaining privileged access", async () => {
    vi.stubEnv("NEWSROOM_V2", "true");
    vi.stubEnv("MAIL_ENABLED", "false");
    vi.stubEnv("NEWSLETTERS_ENABLED", "true");
    expect(subscriptionsReady()).toBe(false);
    expect(
      (await mailWorker(new Request("https://example.invalid/api/mail-worker", { method: "POST" })))
        .status,
    ).toBe(401);
  });
});

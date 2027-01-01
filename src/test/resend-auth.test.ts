import { limitedBody } from "../../supabase/functions/_shared/limited-body";
import { describe, expect, it, vi } from "vitest";
import { authMessages, dispatchAuth } from "../../supabase/functions/_shared/auth-mail";
import { senders } from "../../supabase/functions/_shared/senders";
import { receiptCopy, renderMessage, storyDetails, localizedNotice } from "@/lib/cms/mail";
import { readFileSync } from "node:fs";

const current = "present@example.invalid",
  next = "new@example.invalid",
  project = "https://local-project.example.invalid";
const user = { email: current, new_email: next, user_metadata: { language: "hi" } };
const link = { token_hash: "new_".repeat(12), token_hash_new: "old_".repeat(12) };
const make = (action: string, extras = {}, target = user) =>
  authMessages(
    { user: target, email_data: { email_action_type: action, ...link, ...extras } },
    project,
  );
describe("Supabase Auth email payloads", () => {
  it("checks raw webhook length even when a caller omits the length header", async () => {
    const request = () => new Request("https://local.invalid/", { method: "POST", body: "भारत" });
    expect(await limitedBody(request(), 8)).toBeNull();
    expect(await limitedBody(request(), 12)).toBe("भारत");
    expect(
      await limitedBody(
        new Request("https://local.invalid/", {
          method: "POST",
          headers: { "content-length": "1200" },
          body: "a",
        }),
        12,
      ),
    ).toBeNull();
  });
  it.each(["signup", "invite", "recovery", "magiclink"])(
    "keeps Supabase verification intact for %s",
    (action) => {
      const message = make(action)[0]!;
      const url = new URL(message.text.split("\n").find((l) => l.includes("/auth/v1/verify"))!);
      expect(url.origin).toBe(project);
      expect(url.searchParams.get("token")).toBe(link.token_hash);
      expect(url.searchParams.get("type")).toBe(action);
      expect(url.searchParams.get("redirect_to")).toBe(
        "https://hindustanjanmat.com/" +
          (["invite", "recovery"].includes(action) ? "admin/reset-password" : ""),
      );
      expect(message.from).toBe(senders.authentication);
      expect(message.html).toContain('lang="hi"');
      expect(message.html).toContain("&amp;redirect_to=");
      expect(message.text).not.toContain(link.token_hash_new);
    },
  );
  it("allows local callbacks only for a local Auth site", () => {
    const local = "http://localhost:5173/admin/reset-password";
    expect(
      make("invite", { redirect_to: local, site_url: "http://localhost:5173" })[0]!.text,
    ).toContain(encodeURIComponent(local));
    expect(() => make("invite", { redirect_to: local })).toThrow();
  });
  it.each([
    "https://hindustanjanmat.com.evil.invalid/",
    "https://hindustanjanmat.com@evil.invalid/",
    "javascript:alert(1)",
    "https://hindustanjanmat.com/admin?next=https://example.invalid",
    "https://hindustanjanmat.com/admin/other",
    "http://hindustanjanmat.com/",
  ])("rejects a foreign or unsafe destination %s", (redirect_to) => {
    expect(() => make("recovery", { redirect_to })).toThrow("destination");
  });
  it("pairs current and new email hashes correctly and batches once per signed event", async () => {
    const messages = make("email_change");
    expect(messages).toHaveLength(2);
    expect(messages[0]!.to).toEqual([current]);
    expect(messages[0]!.text).toContain(link.token_hash_new);
    expect(messages[0]!.text).not.toContain(link.token_hash);
    expect(messages[1]!.to).toEqual([next]);
    expect(messages[1]!.text).toContain(link.token_hash);
    expect(messages[1]!.text).not.toContain(link.token_hash_new);
    const client = {
      batch: {
        send: vi.fn().mockResolvedValue({ data: { data: [{ id: "first" }, { id: "second" }] } }),
      },
      emails: { send: vi.fn() },
    };
    await dispatchAuth(client, messages, "msg_event");
    expect(client.batch.send).toHaveBeenCalledExactlyOnceWith(messages, {
      idempotencyKey: "hj/auth/msg_event",
    });
    expect(client.emails.send).not.toHaveBeenCalled();
    const single = make("email_change", { token_hash_new: "" });
    expect(single).toHaveLength(1);
    expect(single[0]!.to).toEqual([next]);
    client.emails.send.mockResolvedValue({ error: { message: "private provider details" } });
    await expect(dispatchAuth(client, single, "msg_2")).rejects.toThrow("Auth email not accepted.");
  });
  it("uses the old address for an email change alert and never includes authentication tokens", () => {
    for (const action of [
      "email_changed",
      "password_changed",
      "mfa_factor_enrolled",
      "mfa_factor_unenrolled",
      "phone_changed",
      "identity_linked",
      "identity_unlinked",
    ]) {
      const message = make(action + "_notification", { old_email: "before@example.invalid" })[0]!;
      expect(message.to).toEqual([action === "email_changed" ? "before@example.invalid" : current]);
      expect(message.from).toBe(senders.security);
      expect(JSON.stringify(message)).not.toContain(link.token_hash);
    }
  });
  it("requires the exact server code and rejects unsupported or malformed payloads", () => {
    expect(make("reauthentication", { token: "013579" })[0]!.text).toContain("013579");
    expect(() => make("reauthentication", { token: "INVALID" })).toThrow();
    expect(() => make("invite", { token_hash: null })).toThrow();
    expect(() =>
      make("signup", {}, { ...user, email: current + "\nbcc:other@example.invalid" }),
    ).toThrow();
    expect(() => make("other")).toThrow();
  });
});
describe("Publication templates", () => {
  it.each(["hi", "en"] as const)("emits safe branded %s HTML and text", (lang) => {
    const story = {
      number: 1401,
      headline: "<script>&" + "परीक्षण".repeat(60),
      feedback: "Check sources",
      at: "2026-12-31T19:00:00Z",
      published: "2026-12-31T19:00:00Z",
    };
    const text = storyDetails(story, lang);
    const mail = renderMessage({
      lang,
      subject: "Hindustan Janmat",
      name: "<b>A</b>",
      text,
      recipient: current,
      action: "https://hindustanjanmat.com/admin/desk",
    });
    expect(mail.html).toContain("max-width:600px");
    expect(mail.html).toContain("prefers-color-scheme:dark");
    expect(mail.html).toContain("https://hindustanjanmat.com/apple-touch-icon.png");
    expect(readFileSync("public/apple-touch-icon.png").length).toBeGreaterThan(100);
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;b&gt;");
    expect(mail.text).toContain("/n/1401");
    expect(mail.text).toContain("IST");
    expect(mail.text).toContain("contact#privacy");
    expect(mail.text).toContain("Check sources");
    for (const kind of [
      "unsubscribe",
      "suspension",
      "contact_receipt",
      "removal",
      "welcome",
      "invitation_reminder",
    ] as const)
      expect(receiptCopy(kind, lang).text).toBeTruthy();
    for (const event of [
      "approve",
      "changes",
      "assign",
      "resubmit",
      "schedule_failed",
      "role",
      "permission",
      "deadline",
      "trash",
      "restore_trash",
      "published",
    ])
      expect(localizedNotice(event, "", lang).subject).not.toMatch(/· [a-z_]+$/);
  });
  it("builds text from rich text nodes and refuses unsafe action links", () => {
    const content = {
      lang: "en" as const,
      subject: "Today",
      recipient: current,
      body: JSON.stringify({
        type: "doc",
        content: [
          {
            type: "text",
            text: "Visit",
            marks: [{ type: "link", attrs: { href: "https://hindustanjanmat.com/contact" } }],
          },
        ],
      }),
    };
    expect(renderMessage(content).text).toContain("Visit (https://hindustanjanmat.com/contact)");
    expect(() => renderMessage({ ...content, action: "javascript:alert(0)" })).toThrow();
    expect(renderMessage({ ...content, preview: true, unsubscribe: "#preview" }).html).toContain(
      'href="#preview"',
    );
  });
});

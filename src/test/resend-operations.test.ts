import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  domainStatus,
  providerList,
  providerMetrics,
  providerShare,
  providerDelivery,
  providerAttachments,
  providerSchedule,
  sendEmail,
  senders,
  domain,
} from "@/lib/cms/resend.server";
import { authorizedWorker, linkSecret, workerAuthorization } from "@/lib/cms/mail-auth.server";
import { mailReady, subscriptionsReady, validAttachment } from "@/lib/cms/mail.server";
import { sender } from "../../supabase/functions/_shared/senders";

const sdk = vi.hoisted(() => ({
  send: vi.fn(),
  domains: { list: vi.fn() },
  emails: {
    list: vi.fn(),
    get: vi.fn(),
    cancel: vi.fn(),
    update: vi.fn(),
    share: vi.fn(),
    attachments: { list: vi.fn(), get: vi.fn() },
    metrics: vi.fn(),
  },
}));
vi.mock("@/lib/cms/mail-client.server", () => ({
  mailClient: () => ({ sdk, send: sdk.send }),
  sdkInstalled: true,
}));
const id = "00000000-0000-4000-8000-000000000021";
const file = "00000000-0000-4000-8000-000000000022";
const envelope = {
  from: senders.general,
  to: ["proof@example.invalid"],
  subject: "Update",
  text: "Plain",
  html: "<p>Plain</p>",
};
const receipt = { data: { id }, error: null };
const when = new Date(Date.now() + 3600000).toISOString();
beforeEach(() => {
  vi.stubEnv("NEWSROOM_V2", "true");
  vi.stubEnv("SERVICE_ROLE_KEY", "platform-test-only".repeat(3));
  vi.stubEnv("RESEND_API_KEY", "provider-test-only");
  for (const key of [
    "MAIL_ENABLED",
    "MAIL_JOB_TOKEN",
    "MAIL_FROM",
    "MAIL_LINK_SECRET",
    "RESEND_WEBHOOK_SECRET",
    "NEWSLETTERS_ENABLED",
  ])
    vi.stubEnv(key, undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
describe("Resend service contract with a local SDK double", () => {
  it("uses one email variable and scopes signed worker calls", async () => {
    expect(mailReady()).toBe(true);
    expect(subscriptionsReady()).toBe(true);
    const now = Date.now();
    const authorization = workerAuthorization(now)!;
    expect(authorization).not.toContain("platform-test");
    expect(authorization).not.toContain(linkSecret()!);
    const request = new Request("https://example.invalid/api/mail-worker", {
      method: "POST",
      headers: { authorization },
    });
    expect(authorizedWorker(request, now)).toBe(true);
    expect(authorizedWorker(request, now + 130000)).toBe(false);
    expect(
      authorizedWorker(
        new Request(request.url, {
          method: "POST",
          headers: { authorization: "Bearer undefined" },
        }),
      ),
    ).toBe(false);
    vi.stubEnv("RESEND_API_KEY", "");
    expect(mailReady()).toBe(false);
    await expect(sendEmail(envelope, id)).rejects.toThrow("configured");
    expect(sdk.send).not.toHaveBeenCalled();
  });
  it("checks authorized senders, attachments and recipient headers before sending", async () => {
    expect(sender("notification", "role")).toBe(senders.administration);
    expect(sender("notification", "approve", true)).toBe(senders.editorial);
    expect(sender("confirmation")).toBe(senders.system);
    expect(sender("notification", "security")).toBe(senders.security);
    expect(validAttachment({ bytes: 100, format: "webp" })).toBe(true);
    expect(validAttachment({ bytes: 6 * 1024 * 1024, format: "png" })).toBe(false);
    expect(validAttachment({ bytes: 10, format: "svg" })).toBe(false);
    for (const change of [
      { subject: "one\nCc: mail" },
      { to: ["bad"] },
      { from: "unknown@example.invalid" },
      { attachments: [{ path: "http://localhost/file", filename: "file.png" }] },
    ]) {
      await expect(sendEmail({ ...envelope, ...change }, id)).rejects.toThrow();
    }
    expect(sdk.send).not.toHaveBeenCalled();
  });
  it("schedules, updates and cancels by verified provider receipt", async () => {
    sdk.send.mockResolvedValue(receipt);
    sdk.emails.update.mockResolvedValue(receipt);
    sdk.emails.cancel.mockResolvedValue(receipt);
    expect(await sendEmail({ ...envelope, scheduledAt: when }, id)).toBe(id);
    expect(sdk.send).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledAt: when }),
      "hj/" + id,
    );
    await providerSchedule(id, when);
    await providerSchedule(id, null);
    expect(sdk.emails.update).toHaveBeenCalledExactlyOnceWith({ id, scheduledAt: when });
    expect(sdk.emails.cancel).toHaveBeenCalledExactlyOnceWith(id);
    await expect(providerSchedule(id, "2000-01-01T00:00:00.000Z")).rejects.toThrow();
  });
  it("strips private response fields from provider reads and checks pagination", async () => {
    const summary = { id, last_event: "delivered" };
    const row = { ...summary, html: "token", bcc: "hidden" };
    sdk.emails.get.mockResolvedValue({ data: row });
    sdk.emails.list.mockResolvedValue({ data: { data: [row], has_more: true } });
    expect(await providerDelivery(id)).toEqual(summary);
    expect((await providerList(file)).data).toEqual([summary]);
    expect(sdk.emails.list).toHaveBeenCalledWith({ limit: 50, after: file });
    const detail = { id: file, filename: "image.png", size: 42 };
    sdk.emails.attachments.list.mockResolvedValue({ data: { data: [detail] } });
    sdk.emails.attachments.get.mockResolvedValue({ data: { ...detail, download_url: "private" } });
    expect(await providerAttachments(id)).toEqual(detail);
    expect(sdk.emails.attachments.get).toHaveBeenCalledWith({ emailId: id, id: file });
    sdk.emails.share.mockResolvedValue({
      data: { url: "https://resend.com/shared?token=example" },
    });
    expect(await providerShare(id)).toContain("resend.com/shared");
    expect(sdk.emails.share).toHaveBeenCalledWith(id, { expiresIn: "1 hour" });
  });
  it("shows domain-specific report rows only", async () => {
    const row = { domain_name: domain, period: "2026-01-01", sent: 12, delivered: 10 };
    sdk.emails.metrics.mockResolvedValue({
      data: { data: [row, { ...row, domain_name: "other.invalid" }] },
    });
    sdk.domains.list.mockResolvedValue({ data: { data: [{ name: domain, status: "verified" }] } });
    expect(await providerMetrics()).toEqual([row]);
    expect(await domainStatus()).toBe("verified");
  });
  it.each([401, 403, 422, 429, 500])("sanitizes status %i failures", async (status) => {
    sdk.send.mockResolvedValue({ error: { statusCode: status, message: "never expose secrets" } });
    await expect(sendEmail(envelope, id)).rejects.toMatchObject({
      status,
      retry: status === 429 || status >= 500,
      message: expect.not.stringContaining("secrets"),
    });
  });
  it("normalizes thrown network errors", async () => {
    sdk.send.mockRejectedValue(new Error("secret"));
    await expect(sendEmail(envelope, id)).rejects.toMatchObject({ retry: true, status: 503 });
  });
});

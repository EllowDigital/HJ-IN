import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ShareButton } from "@/components/news/ShareButton";
import { ShareStory } from "@/components/cms/articles/ShareStory";
import { SocialProfileLink } from "@/components/ui/SocialIcon";
import { socialProfile } from "@/lib/social";
import { shareTargets } from "@/lib/share";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("Platform icons", () => {
  it("links each icon to its own network using the canonical address", () => {
    render(<ShareButton path="/news/current-2001" title="SBI & खबर" english variant="bar" />);
    const links = screen.getAllByRole("link");
    const destinations = shareTargets("https://hindustanjanmat.com/news/current-2001", "SBI & खबर");
    expect(links).toHaveLength(5);
    for (const [key, url] of Object.entries(destinations)) {
      const a = links.find((link) => link.dataset["platform"] === key)!;
      expect(a).toHaveAttribute("href", url);
      expect(a.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
      expect(a).toHaveAccessibleName();
      expect(a).toHaveAttribute("rel", "noopener noreferrer");
      expect(a.textContent).toBe("");
    }
  });
  it("opens share options in the CMS and copies only a public URL", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    render(<ShareStory number={2001} slug="current" title="SBI" />);
    fireEvent.click(screen.getByRole("button", { name: "Share article" }));
    const panel = within(await screen.findByRole("dialog"));
    expect(panel.getByRole("link", { name: "WhatsApp" }).querySelector("svg")).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "Copy link" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("https://hindustanjanmat.com/news/current-2001"),
    );
    fireEvent.click(panel.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("keeps native sharing available on supported devices", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { share: { value: share } }));
    render(<ShareButton path="/category/local" title="Local" english variant="bar" />);
    fireEvent.click(await screen.findByRole("button", { name: "More sharing options" }));
    expect(share).toHaveBeenCalledWith({
      title: "Local",
      url: "https://hindustanjanmat.com/category/local",
    });
  });
  it("restores focus to the story when a reader dismisses the share dialog with Escape", async () => {
    render(<ShareButton path="/news/current-2001" title="SBI" english />);
    const trigger = screen.getByRole("button", { name: "Share · SBI" });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
  it("leaves the clipboard alone when the native sheet is cancelled", async () => {
    const share = vi.fn().mockRejectedValue({ name: "AbortError" });
    const writeText = vi.fn();
    vi.stubGlobal(
      "navigator",
      Object.create(navigator, {
        share: { value: share },
        clipboard: { value: { writeText } },
      }),
    );
    render(<ShareButton path="/category/local" title="Local" english variant="bar" />);
    fireEvent.click(await screen.findByRole("button", { name: "More sharing options" }));
    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    expect(writeText).not.toHaveBeenCalled();
  });
  it.each([
    ["wa.me", "whatsapp"],
    ["chat.whatsapp.com", "whatsapp"],
    ["t.me", "telegram"],
    ["twitter.com", "x"],
    ["youtu.be", "youtube"],
    ["www.linkedin.com", "linkedin"],
    ["www.instagram.com", "instagram"],
    ["m.facebook.com", "facebook"],
    ["github.com", "github"],
  ])("recognizes %s in the footer and author profiles", (domain, platform) => {
    render(<SocialProfileLink url={"https://" + domain + "/news"} english={false} author />);
    const link = screen.getByRole("link");
    expect(link).toHaveAccessibleName();
    expect(link).toHaveAttribute("data-platform", platform);
    expect(link.querySelector("svg")).not.toBeNull();
    expect(link).toHaveAttribute("rel", "me noopener noreferrer");
  });
  it("keeps other sites distinct from known platforms", () => {
    expect(socialProfile("https://facebook.com.example.org")?.platform).toBeUndefined();
    expect(socialProfile("javascript:alert(1)")).toBeNull();
    expect(socialProfile("https://user@example.org")).toBeNull();
    render(<SocialProfileLink url="https://example.org/author" english />);
    expect(screen.getByRole("link", { name: "example.org" }).querySelector("svg")).toBeTruthy();
  });
});

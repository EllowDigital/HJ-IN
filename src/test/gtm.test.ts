import { describe, expect, it } from "vitest";
import { trackPageView } from "@/lib/gtm";

describe("trackPageView", () => {
  it("preserves queued data, omits URL query and hash data, and deduplicates repeated renders", () => {
    const queuedEvent = { event: "existing_event" };
    window.dataLayer = [queuedEvent];
    document.title = "Privacy-safe test page";

    trackPageView("/gtm-test?token=secret#private");
    trackPageView("/gtm-test?token=secret#private");

    expect(window.dataLayer).toEqual([
      queuedEvent,
      {
        event: "page_view",
        page_path: "/gtm-test",
        page_title: "Privacy-safe test page",
        page_location: `${window.location.origin}/gtm-test`,
      },
    ]);
  });
});

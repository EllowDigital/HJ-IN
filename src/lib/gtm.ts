declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
  }
}

let lastTrackedHref: string | null = null;

export function trackPageView(href: string): void {
  if (
    typeof window === "undefined" ||
    !Array.isArray(window.dataLayer) ||
    lastTrackedHref === href
  ) {
    return;
  }

  const { pathname } = new URL(href, window.location.origin);
  window.dataLayer.push({
    event: "page_view",
    page_path: pathname,
    page_title: document.title,
    page_location: `${window.location.origin}${pathname}`,
  });
  lastTrackedHref = href;
}

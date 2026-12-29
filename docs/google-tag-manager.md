# Google Tag Manager

The global GTM installation is in `src/routes/__root.tsx`. It uses container `GTM-PFNQ8RV5`, creates `window.dataLayer` only when needed, queues the standard `gtm.js` startup event, and loads Google's script asynchronously. The noscript iframe is the first element in the document body. A window guard prevents the container bootstrap from being inserted more than once.

SPA page views are emitted from the root component using TanStack Router's current location. `src/lib/gtm.ts` pushes one `page_view` event for each distinct router location with `page_path`, `page_title`, and `page_location`. A module-level location guard makes the effect safe under React Strict Mode and rerenders. Query strings and URL fragments are excluded from the event payload to avoid leaking search terms, tokens, or other URL data. This covers the initial route, direct visits, refreshes, and internal public or admin navigation.

## Verify with Google Tag Assistant

1. Open the published site in Google Tag Assistant and connect to the target domain.
2. Load a public page, then navigate to another route without reloading. Confirm a single `page_view` event appears for each location and inspect its three page fields.
3. Repeat with an authorized admin session if admin analytics are intended for this container. Do not enter credentials into Tag Assistant or share authenticated URLs.
4. Check the browser console and Network panel for the GTM request to `www.googletagmanager.com/gtm.js?id=GTM-PFNQ8RV5`. Network blocking by privacy tools should not interrupt the site.
5. If a Google Analytics 4 tag is configured, trigger its page-view event from the `page_view` custom event and disable the Google tag's automatic initial page view (or otherwise configure it to avoid counting both automatic and custom page views).

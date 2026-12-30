/** Public pages carry no visitor data, so a CDN may reuse them briefly between edits. */
export const publicPageHeaders = {
  "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=120",
};

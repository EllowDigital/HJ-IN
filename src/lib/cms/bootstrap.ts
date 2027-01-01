/** Server-only opt-in for fresh installations. An owner email by itself never enables setup. */
export function bootstrapEnabled(flag: string | undefined, owner: string | undefined) {
  return flag === "true" && Boolean(owner?.trim());
}

export function isBootstrapEmail(requested: string, configured: string | undefined) {
  return (
    Boolean(configured?.trim()) &&
    requested.trim().toLowerCase() === configured?.trim().toLowerCase()
  );
}

export function privatePasswordDestination(origin: string) {
  const url = new URL(origin);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "localhost")) {
    throw new Error("A secure invitation destination is required.");
  }
  return `${url.origin}/admin/reset-password`;
}

// The supplier's website (suppliers.website, drizzle/0058_supplier_website.sql):
// what an admin types in Admin -> Fornitori, checked before it is saved. Only
// https addresses of a public host, so a link members tap never leads to a
// plain-http page, a script or a local address. The database CHECK holds the
// same floor.

export const WEBSITE_MAX_LENGTH = 300;

export type WebsiteResult = { ok: true; value: string | null } | { ok: false; reason: "http" | "invalid" };

/**
 * Normalizes what an admin typed: empty is no website (null), "www.x.it" or
 * "x.it" gets https:// in front. Refuses http://, other schemes, credentials
 * in the address, hosts without a dot, localhost and IP addresses.
 */
export function normalizeWebsite(input: string | null | undefined): WebsiteResult {
  const raw = input?.trim() ?? "";
  if (raw === "") return { ok: true, value: null };
  if (/\s/.test(raw)) return { ok: false, reason: "invalid" };
  if (/^http:\/\//i.test(raw)) return { ok: false, reason: "http" };
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
  if (hasScheme && !/^https:\/\//i.test(raw)) return { ok: false, reason: "invalid" };
  let url: URL;
  try {
    url = new URL(hasScheme ? raw : `https://${raw}`);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return { ok: false, reason: "invalid" };
  const host = url.hostname;
  const labels = host.split(".");
  if (labels.length < 2 || labels.some((l) => l === "")) return { ok: false, reason: "invalid" };
  if (host === "localhost" || host.endsWith(".localhost") || host.startsWith("[")) return { ok: false, reason: "invalid" };
  if (/^\d+(\.\d+){3}$/.test(host)) return { ok: false, reason: "invalid" };
  if (!/^[a-z0-9-]+$/i.test(labels[labels.length - 1])) return { ok: false, reason: "invalid" };
  const value = url.href;
  if (value.length > WEBSITE_MAX_LENGTH) return { ok: false, reason: "invalid" };
  return { ok: true, value };
}

/** The host to show next to a link: "www.apicolturaboschetti.it" -> "apicolturaboschetti.it". */
export function websiteHost(website: string): string {
  try {
    return new URL(website).hostname.replace(/^www\./, "");
  } catch {
    return website;
  }
}

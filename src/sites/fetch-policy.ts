import { absoluteUrl } from "./extract";
import { providerForFeed, providerForItem, siteProviders, type SiteAuth, type SiteProvider } from "./provider";

/** Limits that every platform adapter applies to one site page read. */
export const siteFetchPolicy = { maxBytes: 4 * 1024 * 1024, timeoutMs: 30000, maxRedirects: 5, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5" };

function ownerOf(url: string): SiteProvider | null {
  try { return providerForFeed(url).provider; } catch { /* Not a collection. */ }
  return providerForItem(url)?.provider ?? siteProviders().find(provider => provider.hosts.length && provider.itemUrl(url) !== null) ?? null;
}
function sameSite(provider: SiteProvider, url: string) {
  const host = /^https:\/\/([^/?#]+)/i.exec(url)?.[1].toLowerCase().replace(/^www\./, "");
  return !!host && provider.hosts.some(item => host === item || host.endsWith("." + item));
}
/** The next address of a redirect, or null when the adapter must stop. Redirects stay on HTTPS and on the hosts of the same site. */
export function siteRedirect(from: string, location: string | null): string | null {
  const provider = ownerOf(from);
  if (!provider || !location) return null;
  const next = absoluteUrl(location, from, provider.hosts);
  // The generic fallback sends no session, so podcast hosts may redirect to any HTTPS address.
  return next && (!provider.hosts.length || sameSite(provider, next)) ? next : null;
}
/** True when the adapter may attach the built-in browser cookies of this host to the request. */
export function siteSessionAllowed(url: string, auth: SiteAuth): boolean {
  if (auth !== "site-session") return false;
  const provider = ownerOf(url);
  return !!provider && provider.auth === "site-session" && sameSite(provider, url);
}
/** Character set from a Content-Type header or an HTML meta tag in the first bytes. UTF-8 is the default. */
export function siteCharset(contentType: string | null, head: string): string {
  const fromHeader = /charset=["']?([A-Za-z0-9_-]{1,40})/i.exec(contentType ?? "")?.[1];
  const fromMeta = /<meta[^>]+charset=["']?([A-Za-z0-9_-]{1,40})/i.exec(head)?.[1];
  const value = (fromHeader ?? fromMeta ?? "utf-8").toLowerCase();
  return ["utf-8", "utf8", "windows-1251", "cp1251", "koi8-r", "iso-8859-1", "windows-1252"].includes(value) ? value.replace(/^utf8$/, "utf-8").replace(/^cp1251$/, "windows-1251") : "utf-8";
}

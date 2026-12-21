import { DataError } from "../data/model";
import { httpsUpgrade } from "./https";

export type FeedKind = "channel" | "playlist";
export type FeedAddress = { url: string; kind: FeedKind; externalId: string };
/** duration: seconds that the site reported for the entry, when known. */
export type FeedItem = { url: string; title: string; index: number; duration?: number };
export type FeedPage = FeedAddress & { title: string; offset: number; count: number; total: number | null; nextOffset: number | null; items: FeedItem[] };
export type SiteAuth = "none" | "site-session";
/** One bounded read that a platform adapter runs for a provider. The adapter returns the raw text unchanged. */
export type FeedRequest = { type: "yt-dlp"; arguments: string[] } | { type: "http"; url: string; auth: SiteAuth };

export type SiteProvider = {
  id: string;
  /** Hosts that this provider owns. An empty list means a fallback provider. */
  hosts: string[];
  itemSourceType: "video" | "site";
  itemMediaType: "audio" | "video";
  /** "site-session" only for configs that explicitly ask for the built-in browser session. */
  auth: SiteAuth;
  /** True when a channel lists the newest entries first, so a refresh can stop at known entries. */
  newestFirst: boolean;
  /** Returns null when the address does not belong to this provider. Throws DataError when it belongs here but is not valid. */
  feedAddress(input: string): FeedAddress | null;
  isCollectionLink(input: string): boolean;
  /** Returns the canonical item address or null. */
  itemUrl(input: string): string | null;
  feedRequest(address: FeedAddress, offset: number, titleLanguage?: string): FeedRequest;
  parseFeedPage(raw: unknown, address: FeedAddress, offset: number): FeedPage;
};

let registered: SiteProvider[] = [];

/** Hosts call this once with the built-in and user providers. The first match wins, so put specific providers first. */
export function setSiteProviders(list: SiteProvider[]) {
  const ids = new Set<string>();
  for (const provider of list) { if (ids.has(provider.id)) throw new DataError("format"); ids.add(provider.id); }
  registered = list.slice();
}
export const siteProviders = () => registered.slice();

export function hostOf(input: string): string | null {
  const match = /^https:\/\/([a-z0-9.-]+)(?:[/?#]|$)/i.exec(input.trim());
  return match ? match[1].toLowerCase().replace(/^www\./, "") : null;
}
export function ownsHost(provider: SiteProvider, input: string) {
  const host = hostOf(input);
  return !!host && provider.hosts.some(item => host === item || host.endsWith("." + item));
}

export function providerForFeed(input: string): { provider: SiteProvider; address: FeedAddress } {
  if (typeof input !== "string" || input.length > 2048 || /[\s\0]/.test(input.trim())) throw new DataError("format");
  input = httpsUpgrade(input.trim());
  for (const provider of registered) {
    const address = provider.feedAddress(input);
    if (address) return { provider, address };
  }
  throw new DataError("format");
}
export function providerForItem(input: string): { provider: SiteProvider; url: string } | null {
  if (typeof input !== "string" || input.length > 2048) return null;
  input = httpsUpgrade(input.trim());
  for (const provider of registered) {
    const url = provider.itemUrl(input);
    if (url) return { provider, url };
  }
  return null;
}

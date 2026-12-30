import { readAndroidRecords, newAndroidRecords } from "./data/android-records";
import { newSyncState, stampLocalChanges } from "./data/causal";
import { sourceFeedPolicy, type FeedAction } from "./source-feed-engine";
import { feedRequest, feedTitleLanguage, type FeedLocalState } from "./source-feeds";
import { useSiteConfigs } from "./sites/index";
import { checkSiteConfig } from "./sites/config";
import { mediaRedirect, siteCharset, siteFetchPolicy, siteRedirect, siteSessionAllowed } from "./sites/fetch-policy";
import { mediaContentType, siteMediaExtension, siteMediaFromPage, SiteMediaError, siteSource, type SiteSource } from "./sites/resolve";
import { httpFallback } from "./sites/https";

/** Private user site configs travel with each call because Rhino keeps no state between owners. Invalid entries are skipped. */
function installConfigs(configs: unknown) {
  if (!Array.isArray(configs)) { useSiteConfigs([]); return; }
  const checked = [];
  for (const config of configs.slice(0, 64)) { try { checked.push(checkSiteConfig(config)); } catch { /* A damaged private config must not stop other sites. */ } }
  useSiteConfigs(checked);
}
export function androidSourceFeeds(input: { store: string | null; deviceId?: string; locale?: string; languages?: string[]; siteConfigs?: unknown[]; action: FeedAction; now: number }) {
  installConfigs(input.siteConfigs);
  const store = (input.store === null ? newAndroidRecords(input.deviceId) : readAndroidRecords(input.store)) as ReturnType<typeof readAndroidRecords> & { sourceFeeds?: FeedLocalState };
  if (!store.sync) { store.sync = newSyncState(); store.library = stampLocalChanges({ schemaVersion: 1, records: [] }, store.library, store.deviceId, store.sync); }
  const locale = input.languages?.map(feedTitleLanguage).find(Boolean) ?? input.locale;
  const result = sourceFeedPolicy(store.library, store.sourceFeeds, input.action, input.now, locale);
  store.library = stampLocalChanges(store.library, result.library, store.deviceId, store.sync);
  store.sourceFeeds = result.local;
  const request = result.operation && ["queued", "running"].includes(result.operation.status) ? feedRequest(result.operation.url, result.operation.offset, result.operation.titleLanguage) : null;
  return { store: JSON.stringify(store), state: result.state, operation: result.operation, pending: result.pending, scheduled: result.scheduled, request, arguments: request?.type === "yt-dlp" ? request.arguments : [] };
}
/** Decisions for the native page and media readers: link matching, page parsing, redirects, cookie eligibility, character set and limits. */
type SitePolicyInput = { siteConfigs?: unknown[] } & ({ type: "redirect" | "media-redirect"; from: string; location: string | null } | { type: "session"; url: string; auth: "none" | "site-session" } | { type: "charset"; contentType: string | null; head: string } | { type: "limits" } | { type: "source"; url: string } | { type: "media"; source: SiteSource; html: string } | { type: "media-content"; contentType: string | null } | { type: "extension"; url: string; contentType: string | null } | { type: "http-fallback"; url: string });
export function androidSitePolicy(input: SitePolicyInput) {
  installConfigs(input.siteConfigs);
  if (input.type === "redirect") return { url: siteRedirect(input.from, input.location) };
  if (input.type === "media-redirect") return { url: mediaRedirect(input.from, input.location) };
  if (input.type === "http-fallback") return { url: httpFallback(input.url) };
  if (input.type === "source") return { source: typeof input.url === "string" ? siteSource(input.url) : null };
  if (input.type === "media-content") return { media: mediaContentType(input.contentType) };
  if (input.type === "extension") return { extension: siteMediaExtension(input.url, input.contentType) };
  if (input.type === "media") {
    // The source is checked again here, so a damaged native value cannot select another site or address.
    const source = siteSource(input.source?.url);
    if (!source || source.provider !== input.source.provider) return { error: "format" };
    try { const found = siteMediaFromPage(source, input.html); return { media: found.media, title: found.title, mediaType: found.mediaType, ...(found.item ? { item: found.item } : {}), ...(found.description ? { description: found.description } : {}) }; }
    // ES5 output loses Error subclass prototypes, so the code field identifies the failure.
    catch (error) { const code = (error as SiteMediaError | null)?.code; return { error: code === "auth" || code === "missing" ? code : "format" }; }
  }
  if (input.type === "session") return { allowed: siteSessionAllowed(input.url, input.auth) };
  if (input.type === "charset") return { charset: siteCharset(input.contentType, input.head) };
  return siteFetchPolicy;
}
Object.assign(globalThis, {
  shravanamSourceFeeds: (text: string) => JSON.stringify(androidSourceFeeds(JSON.parse(text))),
  shravanamSitePolicy: (text: string) => JSON.stringify(androidSitePolicy(JSON.parse(text))),
});

import { ContentHash } from "./data/content-identity";
import { utf8Bytes } from "./data/utf8";
import { canonical, DataError, maxMediaDuration, validateLibrary, type Library, type LibraryRecord } from "./data/model";
import { defaultFeedSubscription, feedPageSize, feedRecordId, maxFeedItems, maxSourceFeeds, validFeedSubscription, type FeedSubscription, type SourceFeed } from "./source-feed-types";
import { hostOf, providerForFeed, providerForItem, siteProviders, type FeedAddress, type FeedPage, type FeedRequest } from "./sites/index";
import { localHost } from "./sites/local-address";
import { youtubeContentLanguages, youtubeFeedArguments, youtubeTitleLanguage } from "./sites/youtube";

export type { FeedAddress, FeedPage, FeedRequest };
export type FeedCommand = { type: "state" | "cancel" } | { type: "import"; url: string; subscription: FeedSubscription; titleLanguage?: string } | { type: "refresh" | "more"; sourceId: string; titleLanguage?: string } | { type: "configure"; sourceId: string; subscription: FeedSubscription } | { type: "remove"; sourceId: string };
export type FeedOperation = { id: number; sourceId: string | null; url: string; offset: number; titleLanguage?: string; subscription: FeedSubscription | null; expected: string | null; status: "queued" | "running" | "failed" | "cancelled" | "complete"; automatic: boolean; attempts: number; retryAt: number; error: string };
export type FeedCheck = { attemptedAt: number; checkedAt: number | null; nextOffset: number | null; total: number | null; error: string; titleLanguage?: string };
export type FeedDownload = { sourceId: string; url: string; audioOnly: boolean; quality: number };
export type FeedLocalState = { version: 1; sequence: number; operation: FeedOperation | null; checks: Record<string, FeedCheck>; pending: FeedDownload[] };
export const newFeedLocalState = (): FeedLocalState => ({ version: 1, sequence: 0, operation: null, checks: {}, pending: [] });
export const feedDigest = (value: string) => { const hash = new ContentHash(); hash.update(utf8Bytes(value)); return hash.digest(); };
export function isCollectionLink(input: string): boolean {
  return typeof input === "string" && siteProviders().some(provider => provider.isCollectionLink(input));
}
export function feedAddress(input: string): FeedAddress { return providerForFeed(input).address; }
/** Returns the canonical recording address for any supported site, or null. */
export function feedItemUrl(input: string): string | null { return providerForItem(input)?.url ?? null; }
export function feedImportCommand(input: string, subscribe = false): Extract<FeedCommand, { type: "import" }> {
  return { type: "import", url: feedAddress(input).url, subscription: { ...defaultFeedSubscription, enabled: subscribe, autoDownload: "off" } };
}
const contentLanguages = youtubeContentLanguages;
export const feedTitleLanguage = youtubeTitleLanguage;
export function validFeedCommand(value: unknown): value is FeedCommand {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const command = value as FeedCommand;
  if ("titleLanguage" in command && (!["import", "refresh", "more"].includes(command.type) || typeof command.titleLanguage !== "string" || !contentLanguages.includes(command.titleLanguage))) return false;
  const names = Object.keys(command).filter(key => key !== "titleLanguage").sort().join(" ");
  if (command.type === "state" || command.type === "cancel") return names === "type";
  if (command.type === "import") { try { return names === "subscription type url" && validFeedSubscription(command.subscription) && !!feedAddress(command.url); } catch { return false; } }
  if (command.type === "configure") return names === "sourceId subscription type" && feedRecordId(command.sourceId) && validFeedSubscription(command.subscription);
  return ["refresh", "more", "remove"].includes(command.type) && names === "sourceId type" && feedRecordId((command as { sourceId?: string }).sourceId);
}
/** yt-dlp arguments for a YouTube collection. Other providers use feedRequest. */
export function feedArguments(url: string, offset: number, titleLanguage?: string): string[] {
  const { provider, address } = providerForFeed(url);
  if (provider.id !== "youtube") throw new DataError("format");
  return youtubeFeedArguments(address, offset, titleLanguage);
}
export function feedRequest(url: string, offset: number, titleLanguage?: string): FeedRequest {
  if (!Number.isInteger(offset) || offset < 0 || offset >= maxFeedItems) throw new DataError("format");
  const { provider, address } = providerForFeed(url);
  return provider.feedRequest(address, offset, titleLanguage);
}
export function parseFeedPage(input: unknown, url: string, offset: number): FeedPage {
  if (!Number.isInteger(offset) || offset < 0 || offset >= maxFeedItems) throw new DataError("format");
  const { provider, address } = providerForFeed(url);
  return checkedFeedPage(provider.parseFeedPage(input, address, offset), offset);
}
/** Shared bounds for every provider's page output. */
function checkedFeedPage(page: FeedPage, offset: number): FeedPage {
  const { provider, address } = providerForFeed(page.url);
  if (address.url !== page.url || address.kind !== page.kind || page.offset !== offset || typeof page.title !== "string" || !page.title.trim() || page.title.length > 4096) throw new DataError("format");
  if (!Array.isArray(page.items) || page.items.length > feedPageSize || !Number.isInteger(page.count) || page.count < page.items.length || page.count > feedPageSize) throw new DataError("format");
  if (page.total !== null && (!Number.isSafeInteger(page.total) || page.total < 0 || page.total > maxFeedItems)) throw new DataError("format");
  if (page.nextOffset !== null && (!Number.isSafeInteger(page.nextOffset) || page.nextOffset <= offset || page.nextOffset >= maxFeedItems)) throw new DataError("format");
  const seen = new Set<string>();
  for (const item of page.items) {
    if (!item || provider.itemUrl(item.url) !== item.url || seen.has(item.url) || item.duration !== undefined && !(typeof item.duration === "number" && Number.isFinite(item.duration) && item.duration > 0 && item.duration <= maxMediaDuration) || typeof item.title !== "string" || !item.title.trim() || item.title.length > 4096 || !Number.isInteger(item.index) || item.index < 1 || item.index > maxFeedItems) throw new DataError("format");
    seen.add(item.url);
  }
  return page;
}
function primary(records: LibraryRecord[]) { const seen = new Set<string>(); return records.filter(record => { if (seen.has(record.id)) return false; seen.add(record.id); return true; }); }
export function sourceFeeds(library: Library) { return primary(library.records).filter((record): record is Extract<LibraryRecord, { kind: "source" }> => record.kind === "source" && !!record.value.feed); }
export function feedRecordingIds(library: Library) {
  return new Set(sourceFeeds(library).flatMap(source => source.value.feed!.items.map(item => item.mediaId)));
}
/** False when a recording address came from a feed of another host. Such an address must not lead to the local network; an address that the person entered may. */
export function typedRecordingUrl(library: Library, url: string): boolean {
  const source = library.records.find(record => record.kind === "source" && record.value.url === url);
  const media = new Set(source ? library.records.filter(record => record.kind === "media" && record.value.sourceId === source.id).map(record => record.id) : []);
  const host = hostOf(url);
  return sourceFeeds(library).every(feed => !feed.value.feed!.items.some(item => media.has(item.mediaId)) || !!host && localHost(host) && hostOf(feed.value.url) === host);
}
export function applyFeedPage(library: Library, page: FeedPage, subscription: FeedSubscription | null, expected: string | null, now: number) {
  const checked = checkedFeedPage(page, page.offset), provider = providerForFeed(checked.url).provider;
  if (!Number.isSafeInteger(now) || now < 0 || subscription !== null && !validFeedSubscription(subscription)) throw new DataError("format");
  const records = library.records.slice(), visible = primary(records), deleted = new Set(library.tombstones?.map(item => item.id));
  const previous = visible.find((record): record is Extract<LibraryRecord, { kind: "source" }> => record.kind === "source" && record.value.url === checked.url);
  if (expected !== null && (!previous || canonical(previous.value.feed) !== expected)) throw new DataError("changed");
  if (!previous && sourceFeeds(library).length >= maxSourceFeeds) throw new DataError("size");
  const sourceId = previous?.id ?? "s-feed-" + feedDigest(checked.url), playlistId = previous?.value.feed?.playlistId ?? "pl-feed-" + feedDigest(checked.url);
  if (deleted.has(sourceId) || deleted.has(playlistId)) throw new DataError("changed");
  if (!previous && visible.some(record => record.id === sourceId || record.id === playlistId)) throw new DataError("changed");
  const entries = new Map(previous?.value.feed?.items.map(item => [item.mediaId, { ...item }]) ?? []), added: string[] = [];
  function upsert(record: LibraryRecord) { const idx = records.findIndex(item => item.id === record.id), active = visible.findIndex(item => item.id === record.id); if (idx < 0) { records.push(record); visible.push(record); } else if (canonical(records[idx].value) !== canonical(record.value)) { records[idx] = { ...record, updatedAt: Math.max(now, records[idx].updatedAt + 1) }; visible[active] = records[idx]; } }
  for (const item of page.items) {
    if (!checked.items.some(valid => valid.url === item.url) || !Number.isInteger(item.index) || item.index < 1 || item.index > maxFeedItems) throw new DataError("format");
    const video = visible.find((record): record is Extract<LibraryRecord, { kind: "source" }> => record.kind === "source" && record.value.url === item.url);
    const videoId = video?.id ?? "s-" + feedDigest(item.url), media = visible.find(record => record.kind === "media" && record.value.sourceId === videoId), mediaId = media?.id ?? "m-" + feedDigest(item.url);
    if (deleted.has(videoId) || deleted.has(mediaId)) continue;
    if (!video && visible.some(record => record.id === videoId) || !media && visible.some(record => record.id === mediaId)) throw new DataError("changed");
    const oldSourceTitle = video?.value.title;
    const managedTitle = entries.has(mediaId) && videoId === "s-" + feedDigest(item.url);
    if (!video) upsert({ id: videoId, kind: "source", updatedAt: now, value: { title: item.title, url: item.url, sourceType: provider.itemSourceType } });
    else if (managedTitle && video.value.title !== item.title) upsert({ ...video, value: { ...video.value, title: item.title } });
    // The reported duration shows on the card before the recording is first opened. It never replaces a duration that is already saved.
    const duration = item.duration !== undefined ? { duration: item.duration } : {};
    if (!media) { upsert({ id: mediaId, kind: "media", updatedAt: now, value: { title: item.title, mediaType: provider.itemMediaType, file: null, sourceId: videoId, ...duration } }); added.push(item.url); }
    else if (media.kind === "media") {
      const title = managedTitle && media.value.title === oldSourceTitle && media.value.title !== item.title ? { title: item.title } : {};
      const missingDuration = media.value.duration === undefined ? duration : {};
      if (Object.keys(title).length || Object.keys(missingDuration).length) upsert({ ...media, value: { ...media.value, ...title, ...missingDuration } });
    }
    entries.set(mediaId, { mediaId, index: item.index });
  }
  const items = [...entries.values()].sort((first, second) => first.index - second.index || first.mediaId.localeCompare(second.mediaId));
  if (items.length > maxFeedItems) throw new DataError("size");
  const config = subscription ?? previous?.value.feed?.subscription ?? { ...defaultFeedSubscription };
  const feed: SourceFeed = { subscription: { ...config }, playlistId, items };
  const previousList = visible.find(record => record.id === playlistId && record.kind === "playlist");
  const oldValue = previous?.value.feed ? { title: previous.value.title, mediaIds: previous.value.feed.items.map(item => item.mediaId), sourceId } : null;
  const playlistKept = !!previousList && (oldValue === null || canonical(previousList.value) !== canonical(oldValue));
  if (!playlistKept) upsert({ id: playlistId, kind: "playlist", updatedAt: now, value: { title: previous?.value.title ?? page.title, mediaIds: items.map(item => item.mediaId), sourceId } });
  upsert({ id: sourceId, kind: "source", updatedAt: now, value: { title: previous?.value.title ?? page.title, url: checked.url, sourceType: checked.kind, feed } });
  const result = validateLibrary({ ...library, records });
  return { library: result, sourceId, added: added.length, playlistKept, downloads: previous?.value.feed && config.autoDownload !== "off" ? added.map(url => ({ sourceId, url, audioOnly: config.autoDownload === "audio", quality: config.quality })) : [] };
}

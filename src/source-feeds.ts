import { ContentHash } from "./data/content-identity";
import { utf8Bytes, utf8Length } from "./data/utf8";
import { canonical, DataError, validateLibrary, type Library, type LibraryRecord } from "./data/model";
import { defaultFeedSubscription, feedPageSize, feedRecordId, maxFeedItems, maxSourceFeeds, validFeedSubscription, type FeedSubscription, type SourceFeed } from "./source-feed-types";

export type FeedAddress = { url: string; kind: "channel" | "playlist"; externalId: string };
export type FeedPage = FeedAddress & { title: string; offset: number; count: number; total: number | null; nextOffset: number | null; items: { url: string; title: string; index: number }[] };
export type FeedCommand = { type: "state" | "cancel" } | { type: "import"; url: string; subscription: FeedSubscription; titleLanguage?: string } | { type: "refresh" | "more"; sourceId: string; titleLanguage?: string } | { type: "configure"; sourceId: string; subscription: FeedSubscription } | { type: "remove"; sourceId: string };
export type FeedOperation = { id: number; sourceId: string | null; url: string; offset: number; titleLanguage?: string; subscription: FeedSubscription | null; expected: string | null; status: "queued" | "running" | "failed" | "cancelled" | "complete"; automatic: boolean; attempts: number; retryAt: number; error: string };
export type FeedCheck = { attemptedAt: number; checkedAt: number | null; nextOffset: number | null; total: number | null; error: string; titleLanguage?: string };
export type FeedDownload = { sourceId: string; url: string; audioOnly: boolean; quality: number };
export type FeedLocalState = { version: 1; sequence: number; operation: FeedOperation | null; checks: Record<string, FeedCheck>; pending: FeedDownload[] };
export const newFeedLocalState = (): FeedLocalState => ({ version: 1, sequence: 0, operation: null, checks: {}, pending: [] });
export const feedDigest = (value: string) => { const hash = new ContentHash(); hash.update(utf8Bytes(value)); return hash.digest(); };
export function isCollectionLink(input: string): boolean {
  const match = /^https:\/\/(?:(?:www\.|m\.)?youtube\.com|youtu\.be)\/([^#]*)(?:#.*)?$/i.exec(input.trim());
  if (!match) return false;
  const [path, query = ""] = match[1].split("?");
  return /^(?:playlist(?:\/|$)|channel\/|@)/.test(path) || /(?:^|&)list(?:=|&|$)/.test(query);
}
export function feedAddress(input: string): FeedAddress {
  if (typeof input !== "string" || input.length > 2048 || /[\s\0]/.test(input.trim())) throw new DataError("format");
  const match = /^https:\/\/((?:(?:www\.|m\.)?youtube\.com)|youtu\.be)\/([^#]*)(?:#.*)?$/i.exec(input.trim());
  if (!match) throw new DataError("format");
  const [path, query = ""] = match[2].split("?"), short = match[1].toLowerCase() === "youtu.be";
  if ((!short && ["playlist", "watch"].includes(path.replace(/\/$/, ""))) || short && /^[\w-]{11}$/.test(path)) {
    const values = query.split("&").filter(part => part.split("=")[0] === "list");
    if (values.length !== 1) throw new DataError("format");
    const externalId = decodeURIComponent(values[0].slice(5));
    if (!/^[A-Za-z0-9_-]{10,100}$/.test(externalId)) throw new DataError("format");
    return { url: `https://www.youtube.com/playlist?list=${externalId}`, kind: "playlist", externalId };
  }
  if (short) throw new DataError("format");
  const channel = /^(channel\/(UC[\w-]{22})|@([^/?]{1,300}))(?:\/(?:videos|featured))?\/?$/.exec(path);
  if (!channel) throw new DataError("format");
  const handle = channel[2] ?? decodeURIComponent(channel[3]);
  if (!handle || handle.length > 100 || /[\s/\\?#\0]/.test(handle)) throw new DataError("format");
  return { url: `https://www.youtube.com/${channel[2] ? "channel/" + handle : "@" + encodeURIComponent(handle)}/videos`, kind: "channel", externalId: handle };
}
export function feedImportCommand(input: string, subscribe = false): Extract<FeedCommand, { type: "import" }> {
  return { type: "import", url: feedAddress(input).url, subscription: { ...defaultFeedSubscription, enabled: subscribe, autoDownload: "off" } };
}
// YouTube's content languages in yt-dlp are case-sensitive and differ from its subtitle languages.
const contentLanguages = "af az id ms bs ca cs da de et en-IN en-GB en es es-419 es-US eu fil fr fr-CA gl hr zu is it sw lv lt hu nl no uz pl pt-PT pt ro sq sk sl sr-Latn fi sv vi tr be bg ky kk mk mn ru sr uk el hy iw ur ar fa ne mr hi as bn pa gu or ta te kn ml si th lo my ka am km zh-CN zh-TW zh-HK ja ko".split(" ");
export function feedTitleLanguage(locale: unknown): string | undefined {
  if (typeof locale !== "string") return;
  const tag = locale.toLowerCase(), base = tag.split("-")[0];
  const exact = contentLanguages.find(code => code.toLowerCase() === tag);
  if (exact) return exact;
  if (base === "he") return "iw";
  if (base === "zh") return /(?:^|-)(?:hant|tw|hk|mo)(?:-|$)/.test(tag) ? "zh-TW" : "zh-CN";
  return contentLanguages.includes(base) ? base : undefined;
}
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
export function feedArguments(url: string, offset: number, titleLanguage?: string): string[] {
  const source = feedAddress(url);
  if (!Number.isInteger(offset) || offset < 0 || offset >= maxFeedItems) throw new DataError("format");
  const language = feedTitleLanguage(titleLanguage);
  return ["--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-check-formats", "--socket-timeout", "15", "--retries", "1", "--extractor-retries", "1", "--ignore-errors", "--flat-playlist", "--skip-download", "--dump-single-json", ...(language ? ["--extractor-args", `youtube:lang=${language}`] : []), "--playlist-start", String(offset + 1), "--playlist-end", String(Math.min(offset + feedPageSize, maxFeedItems)), source.url];
}
export function parseFeedPage(input: unknown, url: string, offset: number): FeedPage {
  feedArguments(url, offset);
  if (typeof input === "string") {
    if (utf8Length(input) > 2 * 1024 * 1024) throw new DataError("size");
    const documents = input.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith("{"));
    if (documents.length !== 1) throw new DataError("format");
    try { input = JSON.parse(documents[0]); } catch { throw new DataError("format"); }
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new DataError("format");
  const raw = input as Record<string, any>, address = feedAddress(url);
  if (!Array.isArray(raw.entries) || raw.entries.length > feedPageSize || typeof raw.title !== "string" || !raw.title.trim() || raw.title.length > 4096) throw new DataError("format");
  let source = address;
  if (address.kind === "playlist" && raw.id !== address.externalId) throw new DataError("identity");
  if (address.kind === "channel") {
    const channel = raw.channel_id ?? (/^UC[\w-]{22}$/.test(raw.id) ? raw.id : null);
    if (typeof channel !== "string" || !/^UC[\w-]{22}$/.test(channel) || /^UC[\w-]{22}$/.test(address.externalId) && channel !== address.externalId) throw new DataError("identity");
    source = feedAddress(`https://www.youtube.com/channel/${channel}`);
  }
  const items: FeedPage["items"] = [], seen = new Set<string>();
  raw.entries.forEach((entry: Record<string, any> | null, idx: number) => {
    if (!entry || !/^[\w-]{11}$/.test(entry.id) || typeof entry.title !== "string" || !entry.title.trim() || entry.title.length > 4096 || ["is_live", "is_upcoming", "post_live"].includes(entry.live_status) || ["private", "premium_only", "subscriber_only"].includes(entry.availability) || /^\[(?:Deleted|Private) video\]$/.test(entry.title) || seen.has(entry.id)) return;
    seen.add(entry.id); items.push({ url: `https://www.youtube.com/watch?v=${entry.id}`, title: entry.title, index: offset + idx + 1 });
  });
  const total = Number.isSafeInteger(raw.playlist_count) && raw.playlist_count >= 0 ? Math.min(raw.playlist_count, maxFeedItems) : null;
  const cursor = offset + raw.entries.length;
  return { ...source, title: raw.title, offset, count: raw.entries.length, total, nextOffset: raw.entries.length > 0 && cursor < maxFeedItems && (total === null ? raw.entries.length === feedPageSize : cursor < total) ? cursor : null, items };
}
function primary(records: LibraryRecord[]) { const seen = new Set<string>(); return records.filter(record => { if (seen.has(record.id)) return false; seen.add(record.id); return true; }); }
export function sourceFeeds(library: Library) { return primary(library.records).filter((record): record is Extract<LibraryRecord, { kind: "source" }> => record.kind === "source" && !!record.value.feed); }
export function feedRecordingIds(library: Library) {
  return new Set(sourceFeeds(library).flatMap(source => source.value.feed!.items.map(item => item.mediaId)));
}
export function applyFeedPage(library: Library, page: FeedPage, subscription: FeedSubscription | null, expected: string | null, now: number) {
  const checked = parseFeedPage({ id: page.externalId, channel_id: page.kind === "channel" ? page.externalId : undefined, title: page.title, playlist_count: page.total, entries: page.items.map(item => ({ id: /[\w-]{11}$/.exec(item.url)?.[0], title: item.title })) }, page.url, page.offset);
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
    if (!video) upsert({ id: videoId, kind: "source", updatedAt: now, value: { title: item.title, url: item.url, sourceType: "video" } });
    else if (managedTitle && video.value.title !== item.title) upsert({ ...video, value: { ...video.value, title: item.title } });
    if (!media) { upsert({ id: mediaId, kind: "media", updatedAt: now, value: { title: item.title, mediaType: "video", file: null, sourceId: videoId } }); added.push(item.url); }
    else if (managedTitle && media.kind === "media" && media.value.title === oldSourceTitle && media.value.title !== item.title) upsert({ ...media, value: { ...media.value, title: item.title } });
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

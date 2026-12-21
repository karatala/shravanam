import { utf8Length } from "../data/utf8";
import { DataError, maxMediaDuration } from "../data/model";
import { feedPageSize, maxFeedItems } from "../source-feed-types";
import type { FeedAddress, FeedPage, SiteProvider } from "./provider";

const youtubeAddress = /^https:\/\/((?:(?:www\.|m\.)?youtube\.com)|youtu\.be)\/([^#]*)(?:#.*)?$/i;
// YouTube's content languages in yt-dlp are case-sensitive and differ from its subtitle languages.
export const youtubeContentLanguages = "af az id ms bs ca cs da de et en-IN en-GB en es es-419 es-US eu fil fr fr-CA gl hr zu is it sw lv lt hu nl no uz pl pt-PT pt ro sq sk sl sr-Latn fi sv vi tr be bg ky kk mk mn ru sr uk el hy iw ur ar fa ne mr hi as bn pa gu or ta te kn ml si th lo my ka am km zh-CN zh-TW zh-HK ja ko".split(" ");
export function youtubeTitleLanguage(locale: unknown): string | undefined {
  if (typeof locale !== "string") return;
  const tag = locale.toLowerCase(), base = tag.split("-")[0];
  const exact = youtubeContentLanguages.find(code => code.toLowerCase() === tag);
  if (exact) return exact;
  if (base === "he") return "iw";
  if (base === "zh") return /(?:^|-)(?:hant|tw|hk|mo)(?:-|$)/.test(tag) ? "zh-TW" : "zh-CN";
  return youtubeContentLanguages.includes(base) ? base : undefined;
}

function isCollectionLink(input: string): boolean {
  const match = youtubeAddress.exec(input.trim());
  if (!match) return false;
  const [path, query = ""] = match[2].split("?");
  return /^(?:playlist(?:\/|$)|channel\/|@)/.test(path) || /(?:^|&)list(?:=|&|$)/.test(query);
}
function feedAddress(input: string): FeedAddress | null {
  const match = youtubeAddress.exec(input.trim());
  if (!match) return null;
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
export function youtubeFeedArguments(address: FeedAddress, offset: number, titleLanguage?: string): string[] {
  if (!Number.isInteger(offset) || offset < 0 || offset >= maxFeedItems) throw new DataError("format");
  const language = youtubeTitleLanguage(titleLanguage);
  return ["--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-check-formats", "--socket-timeout", "15", "--retries", "1", "--extractor-retries", "1", "--ignore-errors", "--flat-playlist", "--skip-download", "--dump-single-json", ...(language ? ["--extractor-args", `youtube:lang=${language}`] : []), "--playlist-start", String(offset + 1), "--playlist-end", String(Math.min(offset + feedPageSize, maxFeedItems)), address.url];
}
function parseFeedPage(input: unknown, address: FeedAddress, offset: number): FeedPage {
  youtubeFeedArguments(address, offset);
  if (typeof input === "string") {
    if (utf8Length(input) > 2 * 1024 * 1024) throw new DataError("size");
    const documents = input.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith("{"));
    if (documents.length !== 1) throw new DataError("format");
    try { input = JSON.parse(documents[0]); } catch { throw new DataError("format"); }
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new DataError("format");
  const raw = input as Record<string, any>;
  if (!Array.isArray(raw.entries) || raw.entries.length > feedPageSize || typeof raw.title !== "string" || !raw.title.trim() || raw.title.length > 4096) throw new DataError("format");
  let source = address;
  if (address.kind === "playlist" && raw.id !== address.externalId) throw new DataError("identity");
  if (address.kind === "channel") {
    const channel = raw.channel_id ?? (/^UC[\w-]{22}$/.test(raw.id) ? raw.id : null);
    if (typeof channel !== "string" || !/^UC[\w-]{22}$/.test(channel) || /^UC[\w-]{22}$/.test(address.externalId) && channel !== address.externalId) throw new DataError("identity");
    source = feedAddress(`https://www.youtube.com/channel/${channel}`)!;
  }
  const items: FeedPage["items"] = [], seen = new Set<string>();
  raw.entries.forEach((entry: Record<string, any> | null, idx: number) => {
    if (!entry || !/^[\w-]{11}$/.test(entry.id) || typeof entry.title !== "string" || !entry.title.trim() || entry.title.length > 4096 || ["is_live", "is_upcoming", "post_live"].includes(entry.live_status) || ["private", "premium_only", "subscriber_only"].includes(entry.availability) || /^\[(?:Deleted|Private) video\]$/.test(entry.title) || seen.has(entry.id)) return;
    seen.add(entry.id); items.push({ url: `https://www.youtube.com/watch?v=${entry.id}`, title: entry.title, index: offset + idx + 1, ...(typeof entry.duration === "number" && entry.duration > 0 && entry.duration <= maxMediaDuration ? { duration: entry.duration } : {}) });
  });
  const total = Number.isSafeInteger(raw.playlist_count) && raw.playlist_count >= 0 ? Math.min(raw.playlist_count, maxFeedItems) : null;
  const cursor = offset + raw.entries.length;
  return { ...source, title: raw.title, offset, count: raw.entries.length, total, nextOffset: raw.entries.length > 0 && cursor < maxFeedItems && (total === null ? raw.entries.length === feedPageSize : cursor < total) ? cursor : null, items };
}

export const youtubeProvider: SiteProvider = {
  id: "youtube",
  hosts: ["youtube.com", "youtu.be"],
  itemSourceType: "video",
  itemMediaType: "video",
  auth: "none",
  newestFirst: true,
  feedAddress,
  isCollectionLink,
  itemUrl: input => /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(input) ? input : null,
  feedRequest: (address, offset, titleLanguage) => ({ type: "yt-dlp", arguments: youtubeFeedArguments(address, offset, titleLanguage) }),
  parseFeedPage,
};

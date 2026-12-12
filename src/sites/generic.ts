import { DataError } from "../data/model";
import { utf8Length } from "../data/utf8";
import { feedPageSize, maxFeedItems } from "../source-feed-types";
import { absoluteUrl, extractField, pageContext, parseDuration, parseUrl } from "./extract";
import { cleanText, parseHtml, selectAll, textOf, type HtmlNode } from "./html";
import { httpsUpgrade } from "./https";
import { ownsHost, siteProviders, type FeedAddress, type FeedPage, type SiteProvider } from "./provider";

/** Fallback for sites without a config: podcast/RSS/Atom feeds and direct media files. */
const mediaExtensions = /\.(?:mp3|m4a|m4b|aac|ogg|oga|opus|flac|wav|webm|mp4|m4v|mkv|mov)$/i;
const videoExtensions = /\.(?:webm|mp4|m4v|mkv|mov)$/i;
const feedPath = /(?:\.(?:rss|atom|xml)$|\/(?:feed|feeds|rss|atom|podcast|podcasts)(?:\.\w+)?\/?$)/i;
const maxPageBytes = 4 * 1024 * 1024;

function canonical(input: string) {
  if (typeof input !== "string" || input.length > 2048 || /[\s\0]/.test(input.trim())) return null;
  const url = parseUrl(httpsUpgrade(input.trim()));
  return url && url.scheme === "https" ? { url: `https://${url.host}${url.path}${url.query}`, path: url.path } : null;
}
/** A direct HTTPS media file address, without its fragment. */
export function directMediaUrl(input: string): string | null {
  const url = canonical(input);
  return url && mediaExtensions.test(url.path) ? url.url : null;
}
export const directMediaType = (url: string): "audio" | "video" => videoExtensions.test(parseUrl(url)?.path ?? "") ? "video" : "audio";

/** Configured sites own their hosts, including addresses such as a non-standard /rss page. */
const configuredHost = (input: string) => siteProviders().some(provider => provider.id !== "generic" && ownsHost(provider, input));
function feedAddress(input: string): FeedAddress | null {
  const url = canonical(input);
  return url && feedPath.test(url.path) && !configuredHost(url.url) ? { url: url.url, kind: "playlist", externalId: url.url } : null;
}
/** Feed items may be tracking addresses without a file extension, so any canonical HTTPS address outside configured sites is an item. */
function itemUrl(input: string): string | null {
  const url = canonical(input);
  return url && !configuredHost(url.url) ? url.url : null;
}
const childrenNamed = (node: HtmlNode, names: string[]) => node.children.filter((child): child is HtmlNode => typeof child !== "string" && names.includes(child.tag));
const childText = (node: HtmlNode, names: string[]) => { const child = childrenNamed(node, names)[0]; return child ? cleanText(textOf(child)) : ""; };

/** Media address of one RSS item or Atom entry: enclosure, then media:content, then an Atom enclosure link. */
function entryMedia(entry: HtmlNode, base: string): string | null {
  for (const enclosure of childrenNamed(entry, ["enclosure"])) { const url = directOrTyped(enclosure.attrs.url, enclosure.attrs.type, base); if (url) return url; }
  for (const group of [entry, ...childrenNamed(entry, ["media:group"])]) for (const content of childrenNamed(group, ["media:content"])) { const url = directOrTyped(content.attrs.url, content.attrs.type ?? content.attrs.medium, base); if (url) return url; }
  for (const link of childrenNamed(entry, ["link"])) if (link.attrs.rel === "enclosure") { const url = directOrTyped(link.attrs.href, link.attrs.type, base); if (url) return url; }
  return null;
}
/** Feeds often serve media through tracking addresses without an extension; a declared audio or video type is enough there. */
function directOrTyped(value: string | undefined, type: string | undefined, base: string) {
  const url = absoluteUrl(value ?? null, base);
  if (!url) return null;
  return directMediaUrl(url) ?? (/^(?:audio|video)(?:\/|$)/i.test(type ?? "") ? url : null);
}

export function parseMediaFeed(raw: unknown, address: FeedAddress, offset: number): FeedPage {
  if (typeof raw !== "string") throw new DataError("format");
  if (utf8Length(raw) > maxPageBytes) throw new DataError("size");
  const root = parseHtml(raw, { xml: true });
  const channel = selectAll(root, "channel", 1)[0] ?? selectAll(root, "feed", 1)[0];
  if (!channel) throw new DataError("format");
  const title = childText(channel, ["title"]).slice(0, 4096);
  if (!title) throw new DataError("format");
  const entries = [...selectAll(channel, "item", maxFeedItems), ...selectAll(channel, "entry", maxFeedItems)];
  const all: { url: string; title: string }[] = [], seen = new Set<string>();
  for (const entry of entries) {
    const media = entryMedia(entry, address.url), name = childText(entry, ["title"]).slice(0, 4096);
    if (!media || !name || seen.has(media)) continue;
    seen.add(media); all.push({ url: media, title: name });
    if (all.length >= maxFeedItems) break;
  }
  const items = all.slice(offset, offset + feedPageSize).map((item, idx) => ({ ...item, index: offset + idx + 1 }));
  const cursor = offset + items.length;
  return { ...address, title, offset, count: items.length, total: all.length, nextOffset: items.length > 0 && cursor < all.length ? cursor : null, items };
}

/** A feed advertised by an HTML page, for example a podcast page with link rel="alternate". */
export function discoverFeed(html: string, url: string): string | null {
  if (typeof html !== "string" || utf8Length(html) > maxPageBytes) return null;
  for (const link of selectAll(parseHtml(html), "link[rel][href]", 64)) {
    if (!/(?:^|\s)alternate(?:\s|$)/i.test(link.attrs.rel) || !/^application\/(?:rss|atom)\+xml$/i.test(link.attrs.type ?? "")) continue;
    const found = absoluteUrl(link.attrs.href, url);
    if (found) return found;
  }
  return null;
}

export type PageMedia = { url: string; title: string; mediaType: "audio" | "video"; duration?: number; description?: string; cover?: string };
/**
 * Media on an ordinary page without a site config, in this order: JSON-LD AudioObject/PodcastEpisode contentUrl,
 * og:audio or og:video, audio/video/source elements, then links to media files. Null means the yt-dlp generic extractor is next.
 */
export function genericPageMedia(html: string, url: string): PageMedia | null {
  if (typeof html !== "string" || utf8Length(html) > maxPageBytes) return null;
  const page = pageContext(html, url);
  const candidates: (string | null)[] = [];
  for (const item of page.jsonld) {
    const type = ([] as unknown[]).concat(item["@type"]).map(String);
    if (!type.some(name => /^(?:AudioObject|VideoObject|PodcastEpisode|MusicRecording|Episode)$/.test(name))) continue;
    const associated = item.associatedMedia as Record<string, unknown> | undefined;
    for (const value of [item.contentUrl, associated && typeof associated === "object" ? associated.contentUrl : undefined]) if (typeof value === "string") candidates.push(value);
  }
  candidates.push(extractField(page, ["og:audio:secure_url", "og:audio", "og:video:secure_url", "og:video"]));
  for (const node of selectAll(page.root, "audio[src], video[src], audio source[src], video source[src]", 16)) candidates.push(node.attrs.src);
  for (const node of selectAll(page.root, "a[href]", 2000)) if (mediaExtensions.test((node.attrs.href.split(/[?#]/)[0]))) candidates.push(node.attrs.href);
  for (const candidate of candidates) {
    const media = absoluteUrl(candidate, url);
    if (!media) continue;
    const title = (extractField(page, ["jsonld:name", "og:title", "css:title", "css:h1"]) ?? media).slice(0, 4096);
    const result: PageMedia = { url: media, title, mediaType: directMediaType(media) };
    const duration = parseDuration(extractField(page, "jsonld:duration")), description = extractField(page, ["jsonld:description", "og:description"]), cover = absoluteUrl(extractField(page, ["og:image", "jsonld:image"]), url);
    if (duration !== undefined) result.duration = duration;
    if (description) result.description = description.slice(0, 1000000);
    if (cover) result.cover = cover;
    return result;
  }
  return null;
}

export const genericProvider: SiteProvider = {
  id: "generic",
  hosts: [],
  auth: "none",
  itemSourceType: "site",
  itemMediaType: "audio",
  newestFirst: false,
  feedAddress,
  isCollectionLink: input => !!feedAddress(input),
  itemUrl,
  feedRequest: address => ({ type: "http", url: address.url, auth: "none" }),
  parseFeedPage: parseMediaFeed,
};

import { DataError } from "../data/model";
import { utf8Length } from "../data/utf8";
import { feedPageSize, maxFeedItems } from "../source-feed-types";
import { absoluteUrl, extractField, extractNodes, pageContext, parseClock, parseDuration, parseUrl, validFieldRule, type FieldRule, type PageContext } from "./extract";
import { cleanText, parseSelector, textOf } from "./html";
import type { FeedAddress, FeedKind, FeedPage, SiteAuth, SiteProvider } from "./provider";

/** Declarative description of one website. It contains only data; no code runs from it. */
export type SiteConfig = {
  format: 1;
  id: string;
  name: string;
  hosts: string[];
  /** "site-session" lets the app send the cookies of the built-in browser to these hosts only. */
  auth: SiteAuth;
  item: {
    path: string;
    title: FieldRule;
    author?: FieldRule;
    duration?: FieldRule;
    published?: FieldRule;
    cover?: FieldRule;
    description?: FieldRule;
    album?: FieldRule;
    media?: FieldRule;
    mediaType?: "audio" | "video";
    /** A value that is present only for guests, for example a sign-in message. */
    loginRequired?: FieldRule;
    transcript?: { cue: string; time: string; language?: string };
  };
  collection?: { path: string; title: FieldRule; items: string };
  author?: { path: string; title: FieldRule; items: string };
};
export type SiteItem = {
  provider: string;
  url: string;
  externalId: string;
  title: string;
  author?: string;
  duration?: number;
  published?: string;
  cover?: string;
  description?: string;
  album?: string;
  mediaType: "audio" | "video";
  media: { url: string; auth: SiteAuth } | null;
  loginRequired: boolean;
  transcript: { language: string; cues: { start: number; end: number; text: string }[] } | null;
};
export const maxSiteConfigBytes = 64 * 1024;
const maxPageBytes = 4 * 1024 * 1024;

/** A config problem for the person who imports it. field is a dotted path such as item.path. */
export class SiteConfigError extends Error {
  constructor(public field: string, public expected: string) { super(`${field}: ${expected}`); }
}
const fail = (field: string, expected: string): never => { throw new SiteConfigError(field, expected); };
const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
function onlyFields(value: Record<string, unknown>, field: string, required: string[], optional: string[]) {
  for (const name of required) if (!(name in value)) fail(field ? `${field}.${name}` : name, "a value is required");
  for (const name of Object.keys(value)) if (!required.includes(name) && !optional.includes(name)) fail(field ? `${field}.${name}` : name, "remove this unknown field");
}
function pathRule(value: unknown, field: string) {
  if (typeof value !== "string" || !value.startsWith("^") || value.length > 256) fail(field, "a regular expression for the address path that starts with ^, for example ^/audios/(\\d+)$");
  try { new RegExp(value as string); } catch { fail(field, "a valid regular expression, for example ^/audios/(\\d+)$"); }
}
function fieldRule(value: unknown, field: string, required = false) {
  if (value === undefined && !required) return;
  if (!validFieldRule(value)) fail(field, "a source such as \"jsonld:name\", \"og:title\", \"meta:author\", \"css:h1\", \"css:a.download@href\" or a list of them");
}
function selector(value: unknown, field: string) {
  try { if (typeof value !== "string") throw new Error(); parseSelector(value); } catch { fail(field, "a CSS selector such as a[href^='/audios/']"); }
}
function list(value: unknown, field: string) {
  if (value === undefined) return;
  if (!plain(value)) fail(field, "an object with path, title and items");
  const section = value as Record<string, unknown>;
  onlyFields(section, field, ["path", "title", "items"], []);
  pathRule(section.path, field + ".path"); fieldRule(section.title, field + ".title", true); selector(section.items, field + ".items");
}

/** Throws SiteConfigError with the first problem. Returns a deep copy of the accepted config. */
export function checkSiteConfig(value: unknown): SiteConfig {
  if (typeof value === "string") {
    if (utf8Length(value) > maxSiteConfigBytes) fail("", "a file up to 64 KiB");
    try { value = JSON.parse(value); } catch { fail("", "valid JSON text that starts with {"); }
  }
  if (!plain(value)) fail("", "a JSON object that starts with {");
  const config = value as Record<string, unknown>;
  onlyFields(config, "", ["format", "id", "name", "hosts", "auth", "item"], ["collection", "author"]);
  if (config.format !== 1) fail("format", "the number 1");
  if (typeof config.id !== "string" || !/^[a-z][a-z0-9-]{1,39}$/.test(config.id) || config.id === "youtube" || config.id === "generic") fail("id", "2 to 40 lowercase letters, digits or hyphens, for example audioveda");
  if (typeof config.name !== "string" || !config.name.trim() || config.name.length > 80) fail("name", "a short name, for example AudioVeda");
  if (!Array.isArray(config.hosts) || config.hosts.length < 1 || config.hosts.length > 8 || !config.hosts.every(host => typeof host === "string" && /^(?!www\.)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host) && host.length <= 253)) fail("hosts", "a list of site names without www, for example [\"audioveda.ru\"]");
  if ((config.hosts as string[]).some(host => /(?:^|\.)(?:youtube\.com|youtu\.be)$/.test(host))) fail("hosts", "a site other than YouTube; YouTube has its own built-in support");
  if (config.auth !== "none" && config.auth !== "site-session") fail("auth", "\"none\" or \"site-session\"");
  if (!plain(config.item)) fail("item", "an object with path and title");
  const item = config.item as Record<string, unknown>;
  onlyFields(item, "item", ["path", "title"], ["author", "duration", "published", "cover", "description", "album", "media", "mediaType", "loginRequired", "transcript"]);
  pathRule(item.path, "item.path");
  for (const name of ["title", "author", "duration", "published", "cover", "description", "album", "media", "loginRequired"]) fieldRule(item[name], "item." + name, name === "title");
  if (item.mediaType !== undefined && item.mediaType !== "audio" && item.mediaType !== "video") fail("item.mediaType", "\"audio\" or \"video\"");
  if (item.transcript !== undefined) {
    if (!plain(item.transcript)) fail("item.transcript", "an object with cue and time selectors");
    const transcript = item.transcript as Record<string, unknown>;
    onlyFields(transcript, "item.transcript", ["cue", "time"], ["language"]);
    selector(transcript.cue, "item.transcript.cue"); selector(transcript.time, "item.transcript.time");
    if (transcript.language !== undefined && (typeof transcript.language !== "string" || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{1,8})?$/.test(transcript.language))) fail("item.transcript.language", "a language code such as ru or en");
  }
  list(config.collection, "collection"); list(config.author, "author");
  return JSON.parse(JSON.stringify(config)) as SiteConfig;
}
export function siteConfigErrorText(error: unknown, russian: boolean): string {
  if (!(error instanceof SiteConfigError)) return russian ? "Не удалось прочитать конфиг сайта. Выберите файл JSON с описанием сайта, например audioveda.json." : "Cannot read the site config. Choose a JSON site description, for example audioveda.json.";
  const where = error.field ? (russian ? `Поле «${error.field}»` : `Field “${error.field}”`) : (russian ? "Конфиг" : "The config");
  return russian ? `${where}: ожидается ${error.expected}. Исправьте и сохраните снова.` : `${where}: expected ${error.expected}. Correct it and save again.`;
}

function hostMatches(config: SiteConfig, host: string) { const bare = host.replace(/^www\./, ""); return config.hosts.some(item => bare === item || bare.endsWith("." + item)); }
/** Canonical address on the first listed host. Query and fragment are dropped because site paths identify records. */
function matchPath(config: SiteConfig, input: string, pattern: string | undefined) {
  if (!pattern || typeof input !== "string" || input.length > 2048) return null;
  const url = parseUrl(input.trim());
  if (!url || url.scheme !== "https" && url.scheme !== "http" || !hostMatches(config, url.host)) return null;
  const path = url.path.length > 1 ? url.path.replace(/\/$/, "") : url.path, match = new RegExp(pattern).exec(path);
  if (!match) return null;
  return { url: `https://${config.hosts[0]}${path}`, externalId: (match[1] ?? path).slice(0, 200) };
}
const textValue = (value: string | null, max: number) => value ? value.slice(0, max) : undefined;

export function parseSiteItem(config: SiteConfig, html: string, url: string): SiteItem {
  const address = matchPath(config, url, config.item.path);
  if (!address) throw new DataError("format");
  if (typeof html !== "string" || utf8Length(html) > maxPageBytes) throw new DataError("size");
  const page = pageContext(html, address.url), rules = config.item;
  const title = textValue(extractField(page, rules.title), 4096);
  if (!title) throw new DataError("format");
  const mediaUrl = absoluteUrl(extractField(page, rules.media), address.url, config.hosts);
  const item: SiteItem = { provider: config.id, url: address.url, externalId: address.externalId, title, mediaType: rules.mediaType ?? "audio", media: mediaUrl ? { url: mediaUrl, auth: config.auth } : null, loginRequired: !mediaUrl && !!extractField(page, rules.loginRequired), transcript: rules.transcript ? transcript(page, rules.transcript) : null };
  const author = textValue(extractField(page, rules.author), 512), duration = parseDuration(extractField(page, rules.duration)), published = textValue(extractField(page, rules.published), 64);
  const cover = absoluteUrl(extractField(page, rules.cover), address.url, config.hosts), description = textValue(extractField(page, rules.description), 1000000), album = textValue(extractField(page, rules.album), 4096);
  if (author) item.author = author;
  if (duration !== undefined) item.duration = duration;
  if (published) item.published = published;
  if (cover) item.cover = cover;
  if (description) item.description = description;
  if (album) item.album = album;
  if (item.transcript && duration !== undefined) { const last = item.transcript.cues[item.transcript.cues.length - 1]; if (last && last.end <= last.start) last.end = Math.max(last.start, duration); }
  return item;
}
function transcript(page: PageContext, rule: NonNullable<SiteConfig["item"]["transcript"]>): SiteItem["transcript"] {
  const cues: { start: number; end: number; text: string }[] = [];
  for (const cue of extractNodes(page, rule.cue, 20000)) {
    const timeNode = extractNodes({ ...page, root: cue }, rule.time, 1)[0];
    if (!timeNode) continue;
    const timeText = cleanText(textOf(timeNode)), start = parseClock(timeText);
    if (start === null) continue;
    const text = cleanText(textOf(cue)).replace(timeText, "").trim();
    if (text) cues.push({ start, end: start, text: text.slice(0, 20000) });
  }
  if (!cues.length) return null;
  cues.sort((first, second) => first.start - second.start);
  cues.forEach((cue, idx) => { const next = cues[idx + 1]; if (next) cue.end = Math.max(cue.start, next.start); });
  return { language: rule.language ?? "und", cues };
}

function collectionPage(config: SiteConfig, rule: NonNullable<SiteConfig["collection"]>, raw: unknown, address: FeedAddress, offset: number): FeedPage {
  if (typeof raw !== "string") throw new DataError("format");
  if (utf8Length(raw) > maxPageBytes) throw new DataError("size");
  const page = pageContext(raw, address.url), title = textValue(extractField(page, rule.title), 4096);
  if (!title) throw new DataError("format");
  const all: { url: string; title: string }[] = [], seen = new Set<string>();
  for (const link of extractNodes(page, rule.items, maxFeedItems * 4)) {
    const href = absoluteUrl(link.attrs.href ?? null, address.url, config.hosts), item = href ? matchPath(config, href, config.item.path) : null;
    const name = cleanText(link.attrs.title || textOf(link)).slice(0, 4096);
    if (!item || !name || seen.has(item.url)) continue;
    seen.add(item.url); all.push({ url: item.url, title: name });
    if (all.length >= maxFeedItems) break;
  }
  const items = all.slice(offset, offset + feedPageSize).map((item, idx) => ({ ...item, index: offset + idx + 1 }));
  const cursor = offset + items.length;
  return { ...address, title, offset, count: items.length, total: all.length, nextOffset: items.length > 0 && cursor < all.length ? cursor : null, items };
}

export function configProvider(config: SiteConfig): SiteProvider {
  const lists: [FeedKind, SiteConfig["collection"]][] = [["playlist", config.collection], ["channel", config.author]];
  const feedAddress = (input: string): FeedAddress | null => {
    for (const [kind, rule] of lists) { const match = matchPath(config, input, rule?.path); if (match) return { url: match.url, kind, externalId: match.externalId }; }
    return null;
  };
  return {
    id: config.id,
    hosts: config.hosts.slice(),
    itemSourceType: "site",
    itemMediaType: config.item.mediaType ?? "audio",
    auth: config.auth,
    newestFirst: false,
    feedAddress,
    isCollectionLink: input => !!feedAddress(input),
    itemUrl: input => matchPath(config, input, config.item.path)?.url ?? null,
    feedRequest: address => ({ type: "http", url: address.url, auth: config.auth }),
    parseFeedPage: (raw, address, offset) => collectionPage(config, (address.kind === "playlist" ? config.collection : config.author)!, raw, address, offset),
  };
}

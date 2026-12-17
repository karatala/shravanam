import { DataError } from "../data/model";
import { cleanText, decodeEntities, parseHtml, selectAll, selectFirst, textOf, type HtmlNode } from "./html";
import { httpsUpgrade } from "./https";
import { localHost } from "./local-address";

/** One value source: jsonld:path, og:name, meta:name, css:selector, css:selector@attribute or regex:pattern. */
export type FieldSource = string;
/** Alternatives are tried in order; the first nonempty value wins. */
export type FieldRule = FieldSource | FieldSource[];
export type PageContext = { url: string; html: string; root: HtmlNode; jsonld: Record<string, unknown>[] };
export const maxPatternLength = 256;

export function pageContext(html: string, url: string): PageContext {
  const root = parseHtml(html), jsonld: Record<string, unknown>[] = [];
  const add = (value: unknown, depth: number) => {
    if (depth > 4 || jsonld.length >= 64 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) { for (const item of value) add(item, depth + 1); return; }
    jsonld.push(value as Record<string, unknown>);
    add((value as Record<string, unknown>)["@graph"], depth + 1);
  };
  for (const script of selectAll(root, "script[type]", 64)) {
    if (script.attrs.type.trim().toLowerCase() !== "application/ld+json") continue;
    try { add(JSON.parse(script.children.filter(child => typeof child === "string").join("")), 0); } catch { /* Ignore one malformed block and keep the others. */ }
  }
  return { url, html, root, jsonld };
}

function jsonPath(value: unknown, path: string[]): string | null {
  let current: unknown = value;
  for (const part of path) {
    if (Array.isArray(current)) current = current[0];
    if (!current || typeof current !== "object") return null;
    current = (current as Record<string, unknown>)[part];
  }
  if (Array.isArray(current)) current = current[0];
  if (typeof current === "number" && Number.isFinite(current)) return String(current);
  return typeof current === "string" ? current : null;
}

export function validFieldSource(source: unknown): source is FieldSource {
  if (typeof source !== "string" || source.length > 600) return false;
  const colon = source.indexOf(":"), kind = source.slice(0, colon), body = source.slice(colon + 1);
  if (colon < 0 || !body) return false;
  if (kind === "jsonld") return /^[@A-Za-z0-9_-]+(?:\.[@A-Za-z0-9_-]+){0,7}$/.test(body);
  if (kind === "og" || kind === "meta") return /^[A-Za-z0-9_:.-]{1,100}$/.test(body);
  if (kind === "css") {
    const at = body.lastIndexOf("@"), selector = at > 0 && /^[a-z][a-z0-9_:-]*$/i.test(body.slice(at + 1)) ? body.slice(0, at) : body;
    try { selectAll(parseHtml(""), selector); return true; } catch { return false; }
  }
  if (kind === "regex") { if (body.length > maxPatternLength) return false; try { new RegExp(body); return true; } catch { return false; } }
  return false;
}
export function validFieldRule(rule: unknown): rule is FieldRule {
  return validFieldSource(rule) || Array.isArray(rule) && rule.length >= 1 && rule.length <= 8 && rule.every(validFieldSource);
}

function cssParts(body: string) {
  const at = body.lastIndexOf("@");
  return at > 0 && /^[a-z][a-z0-9_:-]*$/i.test(body.slice(at + 1)) ? { selector: body.slice(0, at), attribute: body.slice(at + 1).toLowerCase() } : { selector: body, attribute: null };
}
function meta(page: PageContext, names: string[]) {
  for (const node of selectAll(page.root, "meta[content]", 2000)) {
    const key = (node.attrs.property ?? node.attrs.name ?? node.attrs.itemprop ?? "").toLowerCase();
    if (names.includes(key) && node.attrs.content.trim()) return node.attrs.content;
  }
  return null;
}

export function extractSource(page: PageContext, source: FieldSource): string | null {
  const colon = source.indexOf(":"), kind = source.slice(0, colon), body = source.slice(colon + 1);
  let value: string | null = null;
  // Some sites HTML-encode JSON-LD strings, so decode entities in these values too.
  if (kind === "jsonld") { const path = body.split("."); for (const item of page.jsonld) { value = jsonPath(item, path); if (value && value.trim()) { value = decodeEntities(value); break; } } }
  else if (kind === "og") value = meta(page, ["og:" + body.toLowerCase()]);
  else if (kind === "meta") value = meta(page, [body.toLowerCase()]);
  else if (kind === "css") {
    const { selector, attribute } = cssParts(body), node = selectFirst(page.root, selector);
    value = node ? attribute ? node.attrs[attribute] ?? null : textOf(node) : null;
  } else if (kind === "regex") {
    const match = new RegExp(body).exec(page.html);
    value = match ? match[1] ?? match[0] : null;
  } else throw new DataError("format");
  if (value === null) return null;
  value = cleanText(value);
  return value || null;
}
export function extractField(page: PageContext, rule: FieldRule | undefined): string | null {
  if (rule === undefined) return null;
  for (const source of Array.isArray(rule) ? rule : [rule]) { const value = extractSource(page, source); if (value) return value; }
  return null;
}
/** All matches of a css source, for lists. */
export function extractNodes(page: PageContext, selector: string, limit: number) { return selectAll(page.root, selector, limit); }

/** Accepts ISO 8601 durations (PT1H8M29S), clock values (01:08:29) and plain seconds. */
export function parseDuration(value: string | null): number | undefined {
  if (!value) return;
  const iso = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(value.trim());
  if (iso && value.trim().length > 1) { const seconds = Number(iso[1] ?? 0) * 86400 + Number(iso[2] ?? 0) * 3600 + Number(iso[3] ?? 0) * 60 + Number(iso[4] ?? 0); return seconds > 0 && seconds < 1e7 ? seconds : undefined; }
  const clock = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (clock) return Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  const plain = Number(value);
  return /^\d+(?:\.\d+)?$/.test(value.trim()) && plain > 0 && plain < 1e7 ? plain : undefined;
}
/** Parses a cue time such as 00:01:19 or 1:19. */
export function parseClock(value: string): number | null {
  const match = /(?:^|\s)(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?(?:\s|$)/.exec(" " + value.trim() + " ");
  if (!match || Number(match[3]) >= 60 || match[1] !== undefined && Number(match[2]) >= 60) return null;
  return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + (match[4] ? Number("0." + match[4]) : 0);
}

/**
 * Resolves a page address. Plain HTTP is upgraded to the same HTTPS address; other schemes are refused. A page or feed cannot
 * name an address of the local network, except its own host when the person opened a page of a local device.
 */
export function absoluteUrl(value: string | null, base: string): string | null {
  if (!value || value.length > 4096 || /[\s\0]/.test(value.trim())) return null;
  const url = resolveUrl(httpsUpgrade(value.trim()), base);
  if (!url) return null;
  if (url.scheme === "http") url.scheme = "https";
  if (url.scheme !== "https") return null;
  if (localHost(url.host) && url.host !== parseUrl(base)?.host) return null;
  return `https://${url.host}${url.path}${url.query}`;
}

export type ParsedUrl = { scheme: string; host: string; path: string; query: string };
/** A URL reader that also works in the Android script runtime, which has no URL class. Credentials and ports are refused. */
export function parseUrl(value: string): ParsedUrl | null {
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(?:#.*)?$/i.exec(value);
  if (!match || !/^[a-z0-9.-]+$/i.test(match[2]) || match[2].startsWith(".") || match[2].endsWith(".")) return null;
  return { scheme: match[1].toLowerCase(), host: match[2].toLowerCase(), path: normalizePath(match[3] || "/"), query: match[4] ?? "" };
}
function normalizePath(path: string) {
  const output: string[] = [];
  const parts = path.split("/");
  parts.forEach((part, idx) => {
    if (part === "..") { if (output.length > 1) output.pop(); if (idx === parts.length - 1) output.push(""); }
    else if (part === ".") { if (idx === parts.length - 1) output.push(""); }
    else output.push(part);
  });
  const joined = output.join("/");
  return joined.startsWith("/") ? joined : "/" + joined;
}
export function resolveUrl(value: string, base: string): ParsedUrl | null {
  const direct = /^[a-z][a-z0-9+.-]*:/i.test(value) ? parseUrl(value) : null;
  if (direct || /^[a-z][a-z0-9+.-]*:/i.test(value)) return direct;
  const origin = parseUrl(base);
  if (!origin) return null;
  if (value.startsWith("//")) return parseUrl(origin.scheme + ":" + value);
  const [rest] = value.split("#");
  if (!rest) return { ...origin };
  if (rest.startsWith("?")) return { ...origin, query: rest };
  const query = rest.indexOf("?"), path = query < 0 ? rest : rest.slice(0, query), search = query < 0 ? "" : rest.slice(query);
  const directory = origin.path.slice(0, origin.path.lastIndexOf("/") + 1);
  return { ...origin, path: normalizePath(path.startsWith("/") ? path : directory + path), query: search };
}

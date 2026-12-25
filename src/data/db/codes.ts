import { DataError } from "../model";
import type { Identity } from "./identity";
import { providerIds, subtitleOrigins, type Sql } from "./schema";

/** Readable code of a recording or source, for example yt-dQw4w9WgXcQ. It is computed and never stored. */
export const itemCode = (provider: string, ext: string) => `${provider}-${ext}`;
export const itemUrl = (template: string | null, ext: string) => template === null ? null : template.replace("{ext}", () => ext);

// These patterns have no Unicode classes, because the interpreter of the Android background work does not know them.
const unsafeInFileName = /[\u0000-\u001f\u007f-\u009f<>:"/\\|?*]+/g;
const firstChars = (value: string, count: number) => [...value].slice(0, count).join("");

const nameExt = (name: string, size: number) => `${firstChars(name.normalize("NFC").toLowerCase().trim().replace(/\s+/g, "_").replace(unsafeInFileName, "_"), 60)}-${size}`;
/** ext of a file that no rule recognized: its lowercase name without the extension, and its size. The same file has the same ext on each device. */
export const fileExt = (name: string, size: number) => nameExt(name.replace(/(.)\.(?:[\ud800-\udbff][\udc00-\udfff]|[^.\s]){1,8}$/, "$1"), size);
/** The name without the extension and the size of a recording that is only a file, from its ext. Null: the recording has an address. */
export const originalFile = (provider: string, ext: string) => provider === "file" ? { name: ext.replace(/-\d+$/, ""), size: Number(/-(\d+)$/.exec(ext)?.[1] ?? 0) } : null;
/** ext of a recording that has neither a file nor an address. */
export const titleExt = (title: string) => nameExt(title, 0);

/** The code as a part of a file name. Only an address code (web-https://...) changes: it gets a short name and a checksum of the complete code. */
export function codeFileName(code: string) {
  const safe = code.replace(unsafeInFileName, "_");
  if (safe === code && [...code].length <= 120) return code;
  let sum = 2166136261;
  for (const char of code) sum = Math.imul(sum ^ char.codePointAt(0)!, 16777619);
  return `${firstChars(safe, 80)}-${(sum >>> 0).toString(16).padStart(8, "0")}`;
}

export type CoverType = "jpg" | "png" | "webp";
export const coverFileName = (code: string, type: CoverType) => `${codeFileName(code)}.${type}`;

export type SubtitleOrigin = typeof subtitleOrigins[keyof typeof subtitleOrigins];
export type SubtitleFile = { code: string; language: string; origin: SubtitleOrigin; edited: boolean };
const originNames: Record<string, SubtitleOrigin> = { auto: subtitleOrigins.auto, whisper: subtitleOrigins.whisper, import: subtitleOrigins.import };
/** `<code>.<language>.<origin>[.edited].srt`. Subtitles of the source itself have the provider code as the origin: yt-dQw4w9WgXcQ.ru.yt.srt. */
export function subtitleFileName(provider: string, ext: string, language: string, origin: SubtitleOrigin, edited = false) {
  const name = Object.keys(originNames).find(key => originNames[key] === origin) ?? provider;
  return `${codeFileName(itemCode(provider, ext))}.${/^[A-Za-z0-9-]+$/.test(language) ? language : "und"}.${name}${edited ? ".edited" : ""}.srt`;
}
/** Reads a subtitle file name from its end, because the code can contain dots. `code` is the file name form of the code. */
export function parseSubtitleFileName(name: string): SubtitleFile | null {
  const match = /^(.+?)\.([A-Za-z0-9-]+)\.([a-z][a-z0-9-]*?)(\.edited)?\.srt$/.exec(name);
  return match && { code: match[1], language: match[2], origin: Object.hasOwn(originNames, match[3]) ? originNames[match[3]] : subtitleOrigins.source, edited: Boolean(match[4]) };
}

/** The id of a provider. A new provider is added with the next free number. */
export function providerId(sql: Sql, code: string, template: string | null = null, rules = 0): number {
  const found = () => sql.all<{ id: number }>("SELECT id FROM provider WHERE code = ?", code)[0]?.id;
  const existing = found();
  if (existing !== undefined) return existing;
  sql.run("INSERT INTO provider (code, url_template, rules) VALUES (?, ?, ?)", code, template, rules);
  return found()!;
}
/** The key of a recording or source in the tables. */
export type Key = { provider: number; code: string; ext: string };
export function identityKey(sql: Sql, identity: Identity): Key {
  const saved = sql.all<{ id: number; url_template: string | null }>("SELECT id, url_template FROM provider WHERE code = ?", identity.provider)[0];
  // The address form of a site changed after its provider was saved, so the saved template cannot give this address.
  if (saved && saved.url_template !== identity.template) return { provider: providerIds.web, code: "web", ext: itemUrl(identity.template, identity.ext)! };
  return { provider: saved?.id ?? providerId(sql, identity.provider, identity.template, identity.rules), code: identity.provider, ext: identity.ext };
}
export function languageId(sql: Sql, code: string): number {
  sql.run("INSERT OR IGNORE INTO lang (code) VALUES (?)", code);
  return sql.all<{ id: number }>("SELECT id FROM lang WHERE code = ?", code)[0].id;
}
/** The bit of a language in media.materials: 1 for the first language, 2 for the second, 4 for the third. */
export const languageBit = (id: number) => 2 ** (id - 1);

/**
 * Gives a recording its new provider and ext, for example after a file was recognized. The row and all links to it stay, and `renamed` tells other devices.
 * The caller owns the transaction and renames the cover and subtitle files. A recording that already has the new identity is an error: the caller must join the two recordings first.
 */
export function renameMedia(sql: Sql, media: number, provider: number, ext: string, now: number) {
  const previous = sql.all<{ provider: number; ext: string }>("SELECT provider, ext FROM media WHERE id = ?", media)[0];
  if (!previous) throw new DataError("reference");
  if (previous.provider === provider && previous.ext === ext) return;
  if (sql.all("SELECT id FROM media WHERE provider = ? AND ext = ?", provider, ext).length) throw new DataError("identity");
  sql.run("UPDATE media SET provider = ?, ext = ?, changed = ? WHERE id = ?", provider, ext, now, media);
  sql.run("UPDATE renamed SET new_provider = ?, new_ext = ? WHERE new_provider = ? AND new_ext = ?", provider, ext, previous.provider, previous.ext);
  sql.run("INSERT OR REPLACE INTO renamed VALUES (?, ?, ?, ?)", previous.provider, previous.ext, provider, ext);
  sql.run("DELETE FROM renamed WHERE old_provider = new_provider AND old_ext = new_ext");
}

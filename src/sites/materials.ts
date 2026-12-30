import { ContentHash } from "../data/content-identity";
import { DataError, validImageDataUrl, validateLibrary, type Library, type LibraryRecord } from "../data/model";
import { utf8Bytes, utf8Length } from "../data/utf8";
import { parseSubtitles } from "../timed-text";
import type { SiteItem } from "./config";
import { providerForItem } from "./provider";

const maxTranscriptBytes = 1000000;
const pad = (value: number, size = 2) => String(value).padStart(size, "0");
function clock(seconds: number) {
  const millis = Math.round(seconds * 1000), hours = Math.floor(millis / 3600000), minutes = Math.floor(millis / 60000) % 60, rest = Math.floor(millis / 1000) % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(rest)}.${pad(millis % 1000, 3)}`;
}
/** WebVTT text for timed site transcripts, cut at whole cues to stay within the subtitle size limit. */
export function transcriptVtt(cues: { start: number; end: number; text: string }[]): string {
  let output = "WEBVTT\n";
  for (const cue of cues) {
    const block = `\n${clock(cue.start)} --> ${clock(Math.max(cue.start, cue.end))}\n${cue.text.replace(/\r?\n\s*\n/g, "\n").replace(/-->/g, "->")}\n`;
    if (utf8Length(output + block) > maxTranscriptBytes) break;
    output += block;
  }
  return output;
}
function digest(value: string) { const hash = new ContentHash(); hash.update(utf8Bytes(value)); return hash.digest(); }

/** Canonical site address of a recording, or an error when the media is not linked to a supported site page. */
export function siteItemUrl(library: Library, mediaId: string): string {
  const media = library.records.find(record => record.id === mediaId);
  const source = media?.kind === "media" && library.records.find(record => record.id === media.value.sourceId);
  if (!source || source.kind !== "source" || source.value.sourceType !== "site" || providerForItem(source.value.url)?.url !== source.value.url) throw new DataError("reference");
  return source.value.url;
}
export function shouldAutoLoadSiteMaterials(library: Library, mediaId: string) {
  try { siteItemUrl(library, mediaId); } catch { return false; }
  return !library.records.some(record => record.kind === "youtube-materials" && record.value.mediaId === mediaId);
}

/** What one page read found for the library. item is absent for a site without its own parser. */
export type SitePageTexts = { item?: SiteItem | null; description?: string | null };
/** New library records for the texts of a site page; a page without a parser has only a description. */
export function importSiteTexts(library: Library, mediaId: string, texts: SitePageTexts): LibraryRecord[] {
  if (texts.item) return importSiteMaterials(library, mediaId, texts.item, null);
  const id = `site-${digest(siteItemUrl(library, mediaId)).slice(0, 24)}-description`, original = texts.description?.trim().slice(0, 1000000);
  if (!original || library.records.some(record => record.id === id || record.kind === "text" && record.value.targetId === mediaId && record.value.role === "description")) return [];
  return [{ id, kind: "text", updatedAt: 0, value: { targetId: mediaId, role: "description", language: "", original, edited: null, cues: [] } }];
}

/** New library records for a parsed site page. Existing and edited records stay unchanged. */
export function importSiteMaterials(library: Library, mediaId: string, item: SiteItem, cover: string | null): LibraryRecord[] {
  const url = siteItemUrl(library, mediaId);
  if (!item || item.url !== url) throw new DataError("reference");
  if (cover !== null && !validImageDataUrl(cover)) throw new DataError("format");
  const prefix = "site-" + digest(url).slice(0, 24), existing = new Set(library.records.map(record => record.id)), updates: LibraryRecord[] = [];
  const add = (record: LibraryRecord) => { if (!existing.has(record.id)) updates.push(record); };
  if (item.description?.trim()) add({ id: `${prefix}-description`, kind: "text", updatedAt: 0, value: { targetId: mediaId, role: "description", language: "", original: item.description.slice(0, 1000000), edited: null, cues: [] } });
  if (item.transcript?.cues.length) {
    const original = transcriptVtt(item.transcript.cues), language = item.transcript.language;
    add({ id: `${prefix}-transcript-${language.toLowerCase()}`, kind: "text", updatedAt: 0, value: { targetId: mediaId, role: "transcript", language, original, edited: null, cues: parseSubtitles(original) } });
  }
  if (cover) add({ id: `${prefix}-cover`, kind: "image", updatedAt: 0, value: { targetId: mediaId, role: "cover", dataUrl: cover } });
  // The acquisition marker kind is shared with YouTube; it records one completed attempt per recording.
  add({ id: `${prefix}-materials`, kind: "youtube-materials", updatedAt: 0, value: { mediaId, language: item.transcript?.language ?? "und" } });
  validateLibrary({ ...library, records: [...library.records, ...updates] });
  return updates;
}

import type { Library, LibraryRecord } from "./data/model";
import { primaryRecords } from "./library";
import { trashedRecordingIds } from "./recording-trash";
import { savedItemGroups, savedKinds, type SavedKind } from "./saved-items";

/**
 * Search over the whole library (owner request of 2026-12-28): the Search page and the search of one recording use it. It reuses the material index of
 * the Library search (saved-items.ts) and adds recording titles, authors and playlists. Results are grouped by kind; a result with a time opens the
 * recording at that place.
 */
export type SearchKind = "recording" | "author" | "playlist" | SavedKind;
export const searchKinds: SearchKind[] = ["recording", "author", "playlist", "chapter", "bookmark", "note", "description", "subtitle", "comment"];
/** The kinds inside one recording. */
export const recordingSearchKinds: SearchKind[] = ["chapter", "bookmark", "note", "description", "subtitle", "comment"];
export type SearchResult = { key: string; kind: SearchKind; title: string; preview: string; mediaId?: string; playlistId?: string; recordId?: string; time?: number };

export function searchWords(query: string) {
  return [...new Set(query.trim().slice(0, 300).toLocaleLowerCase().split(/\s+/).filter(Boolean))].slice(0, 32);
}

/** All results for the query, in the order of searchKinds; only the given recording when mediaId is set. The library search shows up to 8 lines of one subtitle track, the search of one recording all of them. */
export function searchLibrary(library: Library, query: string, kinds: readonly SearchKind[] = searchKinds, mediaId?: string): SearchResult[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const results: SearchResult[] = [];
  const has = (value: string | undefined) => { const lower = (value ?? "").toLocaleLowerCase(); return !!lower && words.every(word => lower.includes(word)); };
  const records = primaryRecords(library), trashed = trashedRecordingIds(library);
  const media = records.filter((record): record is Extract<LibraryRecord, { kind: "media" }> => record.kind === "media" && !trashed.has(record.id) && (!mediaId || record.id === mediaId));
  if (!mediaId) {
    if (kinds.includes("recording")) for (const record of media) if (has(record.value.title)) results.push({ key: "recording:" + record.id, kind: "recording", title: record.value.title, preview: record.value.title, mediaId: record.id });
    if (kinds.includes("author")) for (const record of media) if (has(record.value.author)) results.push({ key: "author:" + record.id, kind: "author", title: record.value.title, preview: record.value.author!, mediaId: record.id });
    if (kinds.includes("playlist")) for (const record of records) if (record.kind === "playlist" && has(record.value.title)) results.push({ key: "playlist:" + record.id, kind: "playlist", title: record.value.title, preview: record.value.title, playlistId: record.id });
  }
  const materialKinds = savedKinds.filter(kind => kinds.includes(kind));
  if (materialKinds.length) for (const group of savedItemGroups(library, materialKinds, query, false, true, mediaId ? 5000 : 8)) {
    if (mediaId && group.mediaId !== mediaId) continue;
    for (const item of group.items) {
      // Words match the material itself; a recording found by its title is the "recording" result.
      (item.matches ?? []).forEach((match, idx) => results.push({ key: `${item.id}:${idx}`, kind: item.kind, title: group.title, preview: match.preview, mediaId: group.mediaId, recordId: item.id, ...(match.time === undefined ? {} : { time: match.time }) }));
    }
  }
  const order = new Map(searchKinds.map((kind, idx) => [kind, idx]));
  return results.sort((first, second) => order.get(first.kind)! - order.get(second.kind)! || first.title.localeCompare(second.title) || (first.time ?? 0) - (second.time ?? 0));
}

export function groupedResults(results: readonly SearchResult[]) {
  const groups = new Map<SearchKind, SearchResult[]>();
  for (const result of results) { const list = groups.get(result.kind); if (list) list.push(result); else groups.set(result.kind, [result]); }
  return [...groups];
}

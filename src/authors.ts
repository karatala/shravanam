import type { Library, LibraryRecord } from "./data/model";
import { primaryRecords } from "./library";
import { trashedRecordingIds } from "./recording-trash";

export type AuthorGroup = { author: string; mediaIds: string[]; duration: number };
export const maxAuthorLength = 512;

/** Normalizes an author name for storage: one line, trimmed, at most 512 characters. Empty means "no author". */
export function cleanAuthor(value: string) {
  return value.replace(/[\r\n\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxAuthorLength).trim();
}

/** Groups recordings that are not in Trash by author. Recordings without an author go to the group with an empty name, last. */
export function authorGroups(library: Library | null | undefined): AuthorGroup[] {
  if (!library) return [];
  const records = primaryRecords(library), trashed = trashedRecordingIds(library), durations = new Map<string, number>();
  for (const record of records) if (record.kind === "progress" && record.value.duration > 0) durations.set(record.value.mediaId, Math.max(durations.get(record.value.mediaId) ?? 0, record.value.duration));
  const groups = new Map<string, AuthorGroup>();
  for (const record of records) {
    if (record.kind !== "media" || trashed.has(record.id)) continue;
    const author = record.value.author ?? "", key = author.toLocaleLowerCase();
    const group = groups.get(key) ?? { author, mediaIds: [], duration: 0 };
    group.mediaIds.push(record.id);
    group.duration += durations.get(record.id) ?? record.value.duration ?? 0;
    groups.set(key, group);
  }
  return [...groups.values()].sort((first, second) => Number(!first.author) - Number(!second.author));
}

const separators = /\s+[-\u2013\u2014|/\u00b7\u2022]\s+|\s*[|]\s*|:\s+/;
/**
 * Quick author choices for a recording: channel or site names that list it, then parts of its title.
 * Example: "Ivan Petrov - Lecture 5 | Channel" gives "Ivan Petrov", "Lecture 5", "Channel".
 */
export function authorSuggestions(library: Library | null | undefined, mediaId: string, limit = 6): string[] {
  if (!library) return [];
  const records = primaryRecords(library), media = records.find((record): record is Extract<LibraryRecord, { kind: "media" }> => record.kind === "media" && record.id === mediaId);
  if (!media) return [];
  const candidates: string[] = [];
  for (const record of records) if (record.kind === "source" && record.value.sourceType === "channel" && record.value.feed?.items.some(item => item.mediaId === mediaId)) candidates.push(record.value.title);
  const title = media.value.title;
  for (const pattern of [/\(([^()]{2,80})\)\s*$/, /\[([^[\]]{2,80})\]\s*$/, /(?:^|\s)(?:by|автор|лектор)[:\s]+(.{2,80})$/i]) {
    const match = title.match(pattern);
    if (match) candidates.push(match[1]);
  }
  const parts = title.split(separators).map(part => part.trim()).filter(part => part.length >= 2 && part.length <= 80 && /\p{L}/u.test(part));
  if (parts.length > 1) candidates.push(parts[0], parts[parts.length - 1], ...parts.slice(1, -1));
  const seen = new Set<string>(), result: string[] = [];
  for (const candidate of candidates.map(cleanAuthor)) {
    const key = candidate.toLocaleLowerCase();
    if (!candidate || seen.has(key) || candidate === title) continue;
    seen.add(key); result.push(candidate);
    if (result.length >= limit) break;
  }
  return result;
}

/** Most common author choice among several recordings, for bulk edit: a name that every recording offers first wins. */
export function commonAuthorSuggestions(library: Library | null | undefined, mediaIds: readonly string[], limit = 6) {
  const counts = new Map<string, { name: string; count: number; rank: number }>();
  for (const mediaId of mediaIds) authorSuggestions(library, mediaId, limit).forEach((name, rank) => {
    const key = name.toLocaleLowerCase(), entry = counts.get(key) ?? { name, count: 0, rank: 0 };
    entry.count++; entry.rank += rank;
    counts.set(key, entry);
  });
  return [...counts.values()].sort((first, second) => second.count - first.count || first.rank - second.rank).slice(0, limit).map(entry => entry.name);
}

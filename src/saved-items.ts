import type { Library, LibraryRecord } from "./data/model";
import { primaryRecords } from "./library";
import { youtubeCover } from "./youtube-library";
import { trashedRecordingIds } from "./recording-trash";
import { parseSubtitles } from "./timed-text";

export type SavedKind = "bookmark" | "note" | "description" | "subtitle" | "comment" | "chapter";
export type SavedMatch = { preview: string; time?: number };
export type SavedItem = { id: string; kind: SavedKind; preview: string; signature: string; time?: number; language?: string; updatedAt: number; matches?: SavedMatch[]; automaticDescription?: boolean };
export type SavedGroup = { mediaId: string; title: string; items: SavedItem[]; listenedSeconds: number; updatedAt: number; cover?: string; video?: boolean };
export const savedKinds: SavedKind[] = ["bookmark", "note", "description", "subtitle", "comment", "chapter"];

function summarize(chunks: Iterable<string | { text: string; hidden: true }>) {
  let firstHash = 2166136261;
  let secondHash = 5381;
  let length = 0;
  let preview = "";
  let whitespace = false;
  for (const part of chunks) {
    const chunk = typeof part === "string" ? part : part.text;
    for (let idx = 0; idx < chunk.length; idx++) {
      const code = chunk.charCodeAt(idx);
      firstHash = Math.imul(firstHash ^ code, 16777619);
      secondHash = Math.imul(secondHash, 33) ^ code;
      length++;
      if (typeof part !== "string" || preview.length >= 240) continue;
      const character = chunk[idx];
      if (/\s/.test(character)) whitespace = preview.length > 0;
      else { if (whitespace && preview.length < 239) preview += " "; preview += character; whitespace = false; }
    }
    firstHash = Math.imul(firstHash ^ 0xffff, 16777619);
    secondHash = Math.imul(secondHash, 33) ^ 0xffff;
    whitespace = preview.length > 0;
  }
  return { preview, signature: `${length}:${(firstHash >>> 0).toString(36)}:${(secondHash >>> 0).toString(36)}` };
}

function* textChunks(value: Extract<LibraryRecord, { kind: "text" }>["value"]) {
  if (value.edited !== null) yield value.edited;
  else if (value.cues.length) for (const cue of value.cues) { yield { text: `${cue.start}:${cue.end}`, hidden: true as const }; yield cue.text; }
  else yield value.original;
}

function savedItem(record: LibraryRecord): SavedItem | null {
  if (record.kind === "bookmark") return { id: record.id, kind: "bookmark", ...summarize([record.value.label]), time: record.value.time, updatedAt: record.updatedAt };
  if (record.kind === "note") return { id: record.id, kind: "note", ...summarize([record.value.text]), ...(record.value.time === null ? {} : { time: record.value.time }), updatedAt: record.updatedAt };
  if (record.kind === "chapter") return { id: record.id, kind: "chapter", ...summarize([record.value.title]), time: record.value.start, updatedAt: record.updatedAt };
  if (record.kind === "text" && ["description", "subtitle", "transcript", "comment"].includes(record.value.role)) return { id: record.id, kind: record.value.role === "transcript" ? "subtitle" : record.value.role as SavedKind, ...summarize(textChunks(record.value)), language: record.value.language, updatedAt: record.updatedAt, ...(record.value.role === "description" && record.value.edited === null && /^yt-[a-f0-9]{22}-description$/.test(record.id) ? { automaticDescription: true } : {}) };
  return null;
}

function matchesWords(record: LibraryRecord, title: string, language: string | undefined, words: string[]) {
  const heading = `${title} ${language ?? ""}`.toLocaleLowerCase();
  let missing = words.filter(word => !heading.includes(word));
  if (!missing.length) return true;
  const chunks = record.kind === "text" ? textChunks(record.value) : record.kind === "note" ? [record.value.text, record.value.fragment?.quote ?? ""] : record.kind === "bookmark" ? [record.value.label] : record.kind === "chapter" ? [record.value.title] : [];
  for (const chunk of chunks) {
    if (typeof chunk !== "string") continue;
    const content = chunk.toLocaleLowerCase();
    missing = missing.filter(word => !content.includes(word));
    if (!missing.length) return true;
  }
  return false;
}

function excerpt(content: string, words: string[]) {
  const normalized = content.replace(/\s+/g, " ").trim();
  const lower = normalized.toLocaleLowerCase();
  const positions = words.map(word => lower.indexOf(word)).filter(position => position >= 0);
  const start = Math.max(0, (positions.length ? Math.min(...positions) : 0) - 60);
  return `${start ? "…" : ""}${normalized.slice(start, start + 220)}${start + 220 < normalized.length ? "…" : ""}`;
}

function searchMatches(record: LibraryRecord, item: SavedItem, title: string, words: string[], limit: number): SavedMatch[] {
  const contentWords = words.filter(word => !`${title} ${item.language ?? ""}`.toLocaleLowerCase().includes(word));
  if (!contentWords.length) return [];
  if (record.kind === "text" && ["subtitle", "transcript"].includes(record.value.role)) {
    let cues = record.value.cues;
    if (record.value.edited !== null) { try { cues = parseSubtitles(record.value.edited); } catch { cues = []; } }
    const matches: SavedMatch[] = [];
    for (const cue of cues) {
      if (contentWords.length && !contentWords.some(word => cue.text.toLocaleLowerCase().includes(word))) continue;
      matches.push({ time: cue.start, preview: excerpt(cue.text, contentWords) });
      if (matches.length === limit) break;
    }
    if (matches.length) return matches;
  }
  const content = record.kind === "text" ? record.value.edited ?? record.value.original : record.kind === "note" ? `${record.value.text}\n${record.value.fragment?.quote ?? ""}` : item.preview;
  return [{ preview: excerpt(content || item.preview, contentWords), ...(item.time === undefined ? {} : { time: item.time }) }];
}

/** contentOnly: words match the material itself, not the title of its recording (the Search page, search-results.ts). matchLimit: found subtitle lines of one track. */
export function savedItemGroups(library: Library, selected: readonly SavedKind[], query: string, includeTrashed = false, contentOnly = false, matchLimit = 8): SavedGroup[] {
  const records = primaryRecords(library);
  const trashed = trashedRecordingIds(library);
  const media = records.filter((record): record is Extract<LibraryRecord, { kind: "media" }> => record.kind === "media" && (includeTrashed || !trashed.has(record.id)));
  const mediaById = new Map(media.map(record => [record.id, record]));
  const sourceOwners = new Map<string, string>();
  for (const record of media) if (record.value.sourceId && !sourceOwners.has(record.value.sourceId)) sourceOwners.set(record.value.sourceId, record.id);
  const groups = new Map<string, SavedGroup>();
  const listened = new Map<string, number>();
  const seenItems = new Map<string, Map<string, SavedItem>>();
  for (const record of records) {
    if (record.kind === "history") listened.set(record.value.mediaId, (listened.get(record.value.mediaId) ?? 0) + Math.max(0, record.value.endedAt - record.value.startedAt) / 1000);
  }
  const words = [...new Set(query.trim().slice(0, 300).toLocaleLowerCase().split(/\s+/).filter(Boolean))].slice(0, 32);
  if (!contentOnly && savedKinds.every(kind => selected.includes(kind))) for (const owner of media) {
    if (!words.every(word => owner.value.title.toLocaleLowerCase().includes(word))) continue;
    groups.set(owner.id, {mediaId:owner.id,title:owner.value.title,items:[],listenedSeconds:listened.get(owner.id) ?? 0,updatedAt:owner.updatedAt,cover:youtubeCover(library,owner.id),video:owner.value.mediaType === "video"});
    seenItems.set(owner.id,new Map());
  }
  for (const record of records) {
    const item = savedItem(record);
    if (!item || !selected.includes(item.kind)) continue;
    if (item.automaticDescription && !words.length) continue;
    const target = record.kind === "bookmark" || record.kind === "chapter" ? record.value.mediaId : record.kind === "note" || record.kind === "text" ? record.value.targetId : "";
    const owner = mediaById.get(target) ?? mediaById.get(sourceOwners.get(target) ?? "");
    if (!owner) continue;
    const heading = contentOnly ? "" : owner.value.title;
    if (!matchesWords(record, heading, item.language, words)) continue;
    if (words.length) item.matches = searchMatches(record, item, heading, words, matchLimit);
    let group = groups.get(owner.id);
    if (!group) {
      group = { mediaId: owner.id, title: owner.value.title, items: [], listenedSeconds: listened.get(owner.id) ?? 0, updatedAt: 0, cover: youtubeCover(library, owner.id), video: owner.value.mediaType === "video" };
      groups.set(owner.id, group);
      seenItems.set(owner.id, new Map());
    }
    const signature = JSON.stringify([item.kind, item.time, item.language, item.signature]);
    const duplicate = seenItems.get(owner.id)!.get(signature);
    if (duplicate) {
      if (duplicate.automaticDescription && !item.automaticDescription) {
        group.items[group.items.indexOf(duplicate)] = item;
        seenItems.get(owner.id)!.set(signature, item);
        group.updatedAt = Math.max(group.updatedAt, item.updatedAt);
      }
      continue;
    }
    seenItems.get(owner.id)!.set(signature, item);
    group.items.push(item);
    group.updatedAt = Math.max(group.updatedAt, item.updatedAt);
  }
  for (const group of groups.values()) group.items.sort((first, second) => second.updatedAt - first.updatedAt || first.id.localeCompare(second.id));
  return [...groups.values()].sort((first, second) => second.updatedAt - first.updatedAt || first.mediaId.localeCompare(second.mediaId));
}

export function savedResourceCounts(items: readonly SavedItem[]) {
  const counts = Object.fromEntries(savedKinds.map(kind => [kind, 0])) as Record<SavedKind, number>;
  for (const item of items) if (!item.automaticDescription && (item.kind !== "description" || item.preview.trim())) counts[item.kind]++;
  return counts;
}

export function highlightedExcerpt(content: string, query: string): { text: string; matched: boolean }[] {
  const words = [...new Set(query.trim().slice(0, 300).split(/\s+/).filter(Boolean))].sort((first, second) => second.length - first.length).slice(0, 32);
  if (!words.length) return [{ text: content, matched: false }];
  const pattern = new RegExp(words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "giu");
  const parts: { text: string; matched: boolean }[] = [];
  let end = 0;
  for (const match of content.matchAll(pattern)) {
    if (match.index! > end) parts.push({ text: content.slice(end, match.index), matched: false });
    parts.push({ text: match[0], matched: true }); end = match.index! + match[0].length;
  }
  if (end < content.length) parts.push({ text: content.slice(end), matched: false });
  return parts;
}

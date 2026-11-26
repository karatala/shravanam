import type { Library, LibraryRecord } from "./data/model";
import { primaryRecords } from "./library";
import { youtubeCover } from "./youtube-library";

export type SavedKind = "bookmark" | "note" | "description" | "subtitle" | "comment" | "chapter";
export type SavedItem = { id: string; kind: SavedKind; preview: string; signature: string; time?: number; language?: string; updatedAt: number };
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
  if (record.kind === "text" && ["description", "subtitle", "transcript", "comment"].includes(record.value.role)) return { id: record.id, kind: record.value.role === "transcript" ? "subtitle" : record.value.role as SavedKind, ...summarize(textChunks(record.value)), language: record.value.language, updatedAt: record.updatedAt };
  return null;
}

function matchesWords(record: LibraryRecord, title: string, language: string | undefined, words: string[]) {
  const heading = `${title} ${language ?? ""}`.toLocaleLowerCase();
  let missing = words.filter(word => !heading.includes(word));
  if (!missing.length) return true;
  const chunks = record.kind === "text" ? textChunks(record.value) : record.kind === "note" ? [record.value.text] : record.kind === "bookmark" ? [record.value.label] : record.kind === "chapter" ? [record.value.title] : [];
  for (const chunk of chunks) {
    if (typeof chunk !== "string") continue;
    const content = chunk.toLocaleLowerCase();
    missing = missing.filter(word => !content.includes(word));
    if (!missing.length) return true;
  }
  return false;
}

export function savedItemGroups(library: Library, selected: readonly SavedKind[], query: string): SavedGroup[] {
  const records = primaryRecords(library);
  const media = records.filter(record => record.kind === "media");
  const mediaById = new Map(media.map(record => [record.id, record]));
  const sourceOwners = new Map<string, string>();
  for (const record of media) if (record.value.sourceId && !sourceOwners.has(record.value.sourceId)) sourceOwners.set(record.value.sourceId, record.id);
  const groups = new Map<string, SavedGroup>();
  const listened = new Map<string, number>();
  const seenItems = new Map<string, Set<string>>();
  for (const record of records) {
    if (record.kind === "history") listened.set(record.value.mediaId, (listened.get(record.value.mediaId) ?? 0) + Math.max(0, record.value.endedAt - record.value.startedAt) / 1000);
  }
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  for (const record of records) {
    const item = savedItem(record);
    if (!item || !selected.includes(item.kind)) continue;
    const target = record.kind === "bookmark" || record.kind === "chapter" ? record.value.mediaId : record.kind === "note" || record.kind === "text" ? record.value.targetId : "";
    const owner = mediaById.get(target) ?? mediaById.get(sourceOwners.get(target) ?? "");
    if (!owner) continue;
    if (!matchesWords(record, owner.value.title, item.language, words)) continue;
    let group = groups.get(owner.id);
    if (!group) {
      group = { mediaId: owner.id, title: owner.value.title, items: [], listenedSeconds: listened.get(owner.id) ?? 0, updatedAt: 0, cover: youtubeCover(library, owner.id), video: owner.value.mediaType === "video" };
      groups.set(owner.id, group);
      seenItems.set(owner.id, new Set());
    }
    const signature = JSON.stringify([item.kind, item.time, item.language, item.signature]);
    if (seenItems.get(owner.id)!.has(signature)) continue;
    seenItems.get(owner.id)!.add(signature);
    group.items.push(item);
    group.updatedAt = Math.max(group.updatedAt, item.updatedAt);
  }
  for (const group of groups.values()) group.items.sort((first, second) => second.updatedAt - first.updatedAt || first.id.localeCompare(second.id));
  return [...groups.values()].sort((first, second) => second.updatedAt - first.updatedAt || first.mediaId.localeCompare(second.mediaId));
}

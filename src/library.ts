import { validateLibrary, type Library, type LibraryRecord, type Values } from "./data/model";
import { validSubtitleLanguage } from "./youtube-library";

export type EditableKind = "note" | "chapter" | "playlist" | "text" | "bookmark";
export type LibraryCommand = { [Kind in EditableKind]: { type: "save"; kind: Kind; id?: string; value: Values[Kind] } }[EditableKind] | { type: "play"; mediaId: string; playlistId?: string; time?: number } | { type: "import-youtube"; mediaId: string; language: string };

export function primaryRecords(library: Library): LibraryRecord[] {
  const seen = new Set<string>();
  return library.records.filter(record => { if (seen.has(record.id)) return false; seen.add(record.id); return true; });
}

export function validLibraryCommand(input: unknown): input is LibraryCommand {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const command = input as LibraryCommand;
  const validId = (value: unknown) => typeof value === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(value);
  if (command.type === "import-youtube") return Object.keys(command).every(key => ["type", "mediaId", "language"].includes(key)) && validId(command.mediaId) && validSubtitleLanguage(command.language);
  if (command.type === "play") return Object.keys(command).every(key => ["type", "mediaId", "playlistId", "time"].includes(key)) && validId(command.mediaId) && (command.playlistId === undefined || validId(command.playlistId)) && (command.time === undefined || (Number.isFinite(command.time) && command.time >= 0 && command.time <= Number.MAX_SAFE_INTEGER / 1000));
  if (command.type !== "save" || !["note", "chapter", "playlist", "text", "bookmark"].includes(command.kind)) return false;
  if (!Object.keys(command).every(key => ["type", "kind", "id", "value"].includes(key)) || (command.id !== undefined && !validId(command.id))) return false;
  try {
    const references = command.kind === "playlist" ? command.value.mediaIds : [command.kind === "note" || command.kind === "text" ? command.value.targetId : command.value.mediaId];
    let nextId = "edited-record";
    let counter = 0;
    while (references.includes(nextId)) nextId = `edited-record-${++counter}`;
    const record = { id: command.id ?? nextId, kind: command.kind, updatedAt: 0, value: command.value } as LibraryRecord;
    const records = [record, ...[...new Set(references)].map(mediaId => ({ id: mediaId, kind: "media", updatedAt: 0, value: { title: "", mediaType: "audio", file: null, sourceId: null } }))];
    validateLibrary({ schemaVersion: 1, records });
    return true;
  } catch { return false; }
}

export function searchHistory(library: Library, query: string) {
  const records = primaryRecords(library);
  const titles = new Map(records.filter(record => record.kind === "media").map(record => [record.id, record.value.title]));
  const words = query.toLocaleLowerCase().trim().split(/\s+/);
  return records.filter(record => record.kind === "history").map(record => ({ id: record.id, ...record.value, title: titles.get(record.value.mediaId) || record.value.mediaId }))
    .filter(item => words.every(word => item.title.toLocaleLowerCase().includes(word))).sort((first, second) => second.endedAt - first.endedAt);
}

export function matchingFilePositions(records: LibraryRecord[], mediaId: string | null) {
  const selected = records.find(record => record.id === mediaId);
  const file = selected?.kind === "media" && selected.value.file;
  if (!file) return [];
  const matches = new Set(records.filter(record => record.kind === "media" && record.id !== mediaId && record.value.file?.name === file.name && record.value.file.size === file.size && record.value.file.lastModified === file.lastModified).map(record => record.id));
  return records.filter(record => record.kind === "progress").filter(record => matches.has(record.value.mediaId)).sort((first, second) => second.updatedAt - first.updatedAt);
}

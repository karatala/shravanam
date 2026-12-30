import { canonical, validateLibrary, type Library, type LibraryRecord, type Values } from "./data/model";
import { validSubtitleLanguage } from "./youtube-library";
import { playbackQueueLimit, type PlaybackQueueEdit } from "./playback-queue";
import { recordingStateId, trashedRecordingIds, validTrashTargets, type TrashTarget } from "./recording-trash";

export type EditableKind = "recording-state" | "audio-effects" | "note" | "chapter" | "playlist" | "text" | "bookmark" | "segment" | "media" | "image";
/** A new chapter or bookmark. */
export type NewMark = { [Kind in "chapter" | "bookmark"]: { kind: Kind; value: Values[Kind] } }["chapter" | "bookmark"];
export const marksInCommand = 500;
export type LibraryCommand = { [Kind in EditableKind]: { type: "save"; kind: Kind; id?: string; value: Values[Kind] } }[EditableKind]
  | { type: "play"; mediaId: string; playlistId?: string; time?: number }
  | { type: "queue"; mediaIds: string[]; afterCurrent: boolean }
  | { type: "queue-play"; mediaId: string; index: number }
  | ({ type: "queue-edit" } & PlaybackQueueEdit)
  | { type: "import-youtube"; mediaId: string; language: string }
  /** Android: saves the description and the transcript of the site page that was read to open this recording. */
  | { type: "import-site"; mediaId: string }
  | { type: "save-marks"; marks: NewMark[] }
  | { type: "remove-bookmarks"; ids: string[] }
  | { type: "purge-recordings"; targets: TrashTarget[] };

/** The commands that add these marks. A host saves all marks of one command in one step. */
export function saveMarkCommands(marks: readonly NewMark[]): LibraryCommand[] {
  const commands: LibraryCommand[] = [];
  for (let offset = 0; offset < marks.length; offset += marksInCommand) commands.push({ type: "save-marks", marks: marks.slice(offset, offset + marksInCommand) });
  return commands;
}

export function primaryRecords(library: Library): LibraryRecord[] {
  const seen = new Set<string>();
  return library.records.filter(record => { if (seen.has(record.id)) return false; seen.add(record.id); return true; });
}

export function validLibraryCommand(input: unknown): input is LibraryCommand {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const command = input as LibraryCommand;
  const validId = (value: unknown) => typeof value === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(value);
  if (command.type === "purge-recordings") return Object.keys(command).every(key => key === "type" || key === "targets") && validTrashTargets(command.targets);
  if (command.type === "save-marks") return Object.keys(command).every(key => ["type", "marks"].includes(key)) && Array.isArray(command.marks) && command.marks.length > 0 && command.marks.length <= marksInCommand
    && command.marks.every(mark => !!mark && Object.keys(mark).every(key => ["kind", "value"].includes(key)) && ["chapter", "bookmark"].includes(mark.kind) && validLibraryCommand({ type: "save", ...mark }));
  if (command.type === "remove-bookmarks") return Object.keys(command).every(key => ["type", "ids"].includes(key)) && Array.isArray(command.ids) && command.ids.length > 0 && command.ids.length <= 500 && new Set(command.ids).size === command.ids.length && command.ids.every(validId);
  if (command.type === "import-youtube") return Object.keys(command).every(key => ["type", "mediaId", "language"].includes(key)) && validId(command.mediaId) && validSubtitleLanguage(command.language);
  if (command.type === "import-site") return Object.keys(command).every(key => ["type", "mediaId"].includes(key)) && validId(command.mediaId);
  if (command.type === "queue") return Object.keys(command).every(key => ["type", "mediaIds", "afterCurrent"].includes(key)) && typeof command.afterCurrent === "boolean" && Array.isArray(command.mediaIds) && command.mediaIds.length > 0 && command.mediaIds.length <= playbackQueueLimit && command.mediaIds.every(validId);
  const validIndex = (index: number) => Number.isInteger(index) && index >= 0 && index < playbackQueueLimit;
  if (command.type === "queue-play") return Object.keys(command).every(key => ["type", "mediaId", "index"].includes(key)) && validId(command.mediaId) && validIndex(command.index);
  if (command.type === "queue-edit") {
    const destination = command.destination;
    return Object.keys(command).every(key => ["type", "queueId", "mediaId", "index", "destination"].includes(key))
      && validId(command.queueId) && validId(command.mediaId) && validIndex(command.index)
      && (destination === undefined || !!destination && Object.keys(destination).every(key => ["mediaId", "index"].includes(key))
        && validId(destination.mediaId) && validIndex(destination.index));
  }
  if (command.type === "play") return Object.keys(command).every(key => ["type", "mediaId", "playlistId", "time"].includes(key)) && validId(command.mediaId) && (command.playlistId === undefined || validId(command.playlistId)) && (command.time === undefined || (Number.isFinite(command.time) && command.time >= 0 && command.time <= Number.MAX_SAFE_INTEGER / 1000));
  if (command.type !== "save" || !["recording-state", "audio-effects", "note", "chapter", "playlist", "text", "bookmark", "segment", "media", "image"].includes(command.kind)) return false;
  if (!Object.keys(command).every(key => ["type", "kind", "id", "value"].includes(key)) || (command.id !== undefined && !validId(command.id))) return false;
  try {
    if (command.kind === "recording-state" && command.id !== recordingStateId(command.value.mediaId)) return false;
    if (command.kind === "media") {
      if (!command.id) return false;
      const record = { id: command.id, kind: command.kind, updatedAt: 0, value: command.value } as LibraryRecord;
      const source: LibraryRecord[] = command.value.sourceId ? [{ id: command.value.sourceId, kind: "source", updatedAt: 0, value: { title: "", url: "https://example.invalid", sourceType: "video" } }] : [];
      validateLibrary({ schemaVersion: 1, records: [record, ...source] });
      return true;
    }
    const references = command.kind === "playlist" ? command.value.mediaIds : [command.kind === "note" || command.kind === "text" || command.kind === "image" ? command.value.targetId : command.value.mediaId];
    let nextId = "edited-record";
    let counter = 0;
    while (references.includes(nextId)) nextId = `edited-record-${++counter}`;
    const record = { id: command.id ?? nextId, kind: command.kind, updatedAt: 0, value: command.value } as LibraryRecord;
    const records = [record, ...[...new Set(references)].map(mediaId => ({ id: mediaId, kind: "media", updatedAt: 0, value: { title: "", mediaType: "audio", file: null, sourceId: null } }))];
    if (command.kind === "note" && command.value.fragment) records.push({ id: command.value.fragment.textId, kind: "text", updatedAt: 0, value: { targetId: command.value.targetId, role: "subtitle", language: "", original: "", edited: null, cues: [] } } as LibraryRecord);
    validateLibrary({ schemaVersion: 1, records });
    return true;
  } catch { return false; }
}

export function validLibrarySave(library: Library, command: Extract<LibraryCommand, { type: "save" }>) {
  if (command.kind === "recording-state") {
    const existing = library.records.find(record => record.id === command.id);
    return command.id === recordingStateId(command.value.mediaId) && (!existing || existing.kind === "recording-state" && existing.value.mediaId === command.value.mediaId) && library.records.some(record => record.kind === "media" && record.id === command.value.mediaId);
  }
  if (command.kind !== "media") return true;
  const existing = library.records.find(record => record.id === command.id);
  return existing?.kind === "media" && existing.value.mediaType === command.value.mediaType && existing.value.sourceId === command.value.sourceId
    && canonical(existing.value.file) === canonical(command.value.file);
}

/** Removes marker records by ID: bookmarks, saved A-B segments and chapters ("remove-bookmarks"; Undo of automatic chapters uses it). Other kinds with such an ID stay. */
export function removeBookmarksById(library: Library, ids: string[]): Library {
  const selected = new Set(ids.filter(id => {
    const variants = library.records.filter(record => record.id === id);
    return variants.length && variants.every(record => record.kind === "bookmark" || record.kind === "segment" || record.kind === "chapter");
  }));
  return { ...library, records: library.records.filter(record => !selected.has(record.id)) };
}

export function groupedHistory(library: Library, query: string) {
  const groups = new Map<string, { mediaId: string; title: string; listenedSeconds: number; sessions: ReturnType<typeof searchHistory> }>();
  const seen = new Set<string>();
  for (const item of searchHistory(library, query)) {
    const signature = `${item.mediaId}:${item.startedAt}:${item.endedAt}:${item.from}:${item.to}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    let group = groups.get(item.mediaId);
    if (!group) { group = { mediaId: item.mediaId, title: item.title, listenedSeconds: 0, sessions: [] }; groups.set(item.mediaId, group); }
    group.sessions.push(item); group.listenedSeconds += Math.max(0, (item.endedAt - item.startedAt) / 1000);
  }
  return [...groups.values()];
}

export function resumeHistory(library: Library, query: string, currentMediaId: string | null) {
  const groups = groupedHistory(library, query);
  if (!currentMediaId || groups.some(group => group.mediaId === currentMediaId) || trashedRecordingIds(library).has(currentMediaId)) return groups;
  const records = primaryRecords(library), current = records.find(record => record.kind === "media" && record.id === currentMediaId);
  const words = query.trim().toLocaleLowerCase().split(/\s+/);
  const hasPosition = records.some(record => record.kind === "progress" && record.value.mediaId === currentMediaId) || matchingFilePositions(records, currentMediaId).some(record => record.kind === "progress");
  if (current?.kind === "media" && hasPosition && words.every(word => current.value.title.toLocaleLowerCase().includes(word))) groups.unshift({ mediaId: currentMediaId, title: current.value.title, listenedSeconds: 0, sessions: [] });
  return groups;
}

export function searchHistory(library: Library, query: string) {
  const records = primaryRecords(library);
  const trashed = trashedRecordingIds(library);
  const titles = new Map(records.filter(record => record.kind === "media").map(record => [record.id, record.value.title]));
  const words = query.toLocaleLowerCase().trim().split(/\s+/);
  return records.filter(record => record.kind === "history").map(record => ({ id: record.id, ...record.value, title: titles.get(record.value.mediaId) || record.value.mediaId }))
    .filter(item => !trashed.has(item.mediaId) && words.every(word => item.title.toLocaleLowerCase().includes(word))).sort((first, second) => second.endedAt - first.endedAt);
}

export function matchingFilePositions(records: LibraryRecord[], mediaId: string | null) {
  const selected = records.find(record => record.id === mediaId);
  const file = selected?.kind === "media" && selected.value.file;
  if (!file) return [];
  const matches = new Set(records.filter(record => record.kind === "media" && record.id !== mediaId && record.value.file?.name === file.name && record.value.file.size === file.size && record.value.file.lastModified === file.lastModified).map(record => record.id));
  return records.filter(record => record.kind === "progress").filter(record => matches.has(record.value.mediaId)).sort((first, second) => second.updatedAt - first.updatedAt);
}

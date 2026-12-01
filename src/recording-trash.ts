import type { Library } from "./data/model";
import type { LibraryCommand } from "./library";
import { recordingStateId } from "./data/recording-state-id";
export { recordingStateId } from "./data/recording-state-id";

export function trashRecordingCommand(mediaId: string, trashed: boolean): Extract<LibraryCommand, { type: "save"; kind: "recording-state" }> {
  return { type: "save", kind: "recording-state", id: recordingStateId(mediaId), value: { mediaId, trashed } };
}

export function trashedRecordingIds(library: Library | null | undefined) {
  const seen = new Set<string>(), trashed = new Set<string>();
  for (const record of library?.records ?? []) {
    if (record.kind !== "recording-state" || seen.has(record.id)) continue;
    seen.add(record.id);
    if (record.value.trashed) trashed.add(record.value.mediaId);
  }
  return trashed;
}

export function isRecordingTrashed(library: Library | null | undefined, mediaId: string) { return trashedRecordingIds(library).has(mediaId); }

export function trashedRecordings(library: Library) {
  const trashed = trashedRecordingIds(library), seen = new Set<string>();
  return library.records.filter(record => {
    if (record.kind !== "media" || seen.has(record.id)) return false;
    seen.add(record.id); return trashed.has(record.id);
  }).filter(record => record.kind === "media");
}

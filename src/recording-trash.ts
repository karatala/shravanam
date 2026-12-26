import { DataError, MAX_RECORDS, validateLibrary, type Library, type LibraryRecord } from "./data/model";
import type { LibraryCommand } from "./library";
import { recordingStateId } from "./data/recording-state-id";
import { keptLongEnough } from "./storage-policy";
export { recordingStateId } from "./data/recording-state-id";

type RecordingState = Extract<LibraryRecord, { kind: "recording-state" }>["value"];
/** A change of one recording state. listened null removes the mark set by hand, so playback decides again. */
export type RecordingStateChange = { trashed?: boolean; listened?: boolean | null };
export function nextRecordingState(mediaId: string, previous: RecordingState | undefined, change: RecordingStateChange): RecordingState {
  const value = { mediaId, trashed: change.trashed ?? previous?.trashed ?? false };
  const listened = change.listened === undefined ? previous?.listened : change.listened ?? undefined;
  return listened === undefined ? value : { ...value, listened };
}
export function savedRecordingState(library: Library | null | undefined, mediaId: string) {
  const id = recordingStateId(mediaId), record = library?.records.find(item => item.id === id);
  return record?.kind === "recording-state" ? record.value : undefined;
}
/** The save keeps the other part of the state, so moving to Trash does not lose the listened mark and the reverse. */
export function recordingStateCommand(library: Library | null | undefined, mediaId: string, change: RecordingStateChange): Extract<LibraryCommand, { type: "save"; kind: "recording-state" }> {
  return { type: "save", kind: "recording-state", id: recordingStateId(mediaId), value: nextRecordingState(mediaId, savedRecordingState(library, mediaId), change) };
}
export function trashRecordingCommand(mediaId: string, trashed: boolean, library?: Library | null) { return recordingStateCommand(library, mediaId, { trashed }); }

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

export type TrashTarget = { mediaId: string; updatedAt: number; revision?: string };

export function trashTargets(library: Library): TrashTarget[] {
  const seen = new Set<string>();
  const recordings = new Set(library.records.flatMap(record => record.kind === "media" ? [record.id] : []));
  return library.records.flatMap(record => {
    if (record.kind !== "recording-state" || seen.has(record.id)) return [];
    seen.add(record.id);
    if (!record.value.trashed || !recordings.has(record.value.mediaId)) return [];
    return [{ mediaId: record.value.mediaId, updatedAt: record.updatedAt, ...(record.revision ? { revision: record.revision.changeId } : {}) }];
  });
}

/** Recordings that are in Trash longer than `days`. 0: none. The open recording stays. */
export function expiredTrash(library: Library, days: number, now: number, openId?: string | null): TrashTarget[] {
  return trashTargets(library).filter(target => target.mediaId !== openId && keptLongEnough(target.updatedAt, days, now));
}

export function validTrashTargets(value: unknown): value is TrashTarget[] {
  return Array.isArray(value) && value.length > 0 && value.length <= MAX_RECORDS / 2 && value.every(target =>
    target && typeof target === "object" && !Array.isArray(target) && Object.keys(target).every(key => ["mediaId", "updatedAt", "revision"].includes(key)) &&
    typeof target.mediaId === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(target.mediaId) &&
    Number.isSafeInteger(target.updatedAt) && target.updatedAt >= 0 &&
    (target.revision === undefined || typeof target.revision === "string" && /^[bd][a-f0-9]{32}-[1-9][0-9]{0,15}$/.test(target.revision))) &&
    new Set(value.map(target => target.mediaId)).size === value.length;
}

export function tombstonedRecordings(library: Library) {
  const live = new Set(library.records.flatMap(record => record.kind === "media" ? [record.id] : []));
  return new Set((library.tombstones ?? []).flatMap(marker => marker.kind === "media" && !live.has(marker.id) ? [marker.id] : []));
}

export function verifyTrashTargets(library: Library, targets: TrashTarget[], activeId?: string | null) {
  if (!validTrashTargets(targets)) throw new DataError("format");
  if (activeId && targets.some(target => target.mediaId === activeId)) throw new Error("Open another recording before deleting the current one. / Чтобы удалить текущую запись, откройте другую.");
  const current = new Map(trashTargets(library).map(target => [target.mediaId, target]));
  const deleted = tombstonedRecordings(library);
  for (const target of targets) {
    const saved = current.get(target.mediaId);
    if (!deleted.has(target.mediaId) && (!saved || saved.updatedAt !== target.updatedAt || saved.revision !== target.revision)) throw new DataError("changed");
  }
  return new Set(targets.map(target => target.mediaId));
}

// Keep shared sources, independent notes and playlists. Only remove the links
// that would otherwise reference records removed by this operation.
export function purgeRecordingData(library: Library, ids: ReadonlySet<string>): Library {
  const candidateSources = new Set<string>(), retainedSources = new Set<string>();
  for (const record of library.records) {
    if (record.kind === "media" && record.value.sourceId) (ids.has(record.id) ? candidateSources : retainedSources).add(record.value.sourceId);
    if (record.kind === "playlist" && record.value.sourceId) retainedSources.add(record.value.sourceId);
  }
  const sources = new Set(library.records.flatMap(record => record.kind === "source" && record.value.sourceType === "video" && !record.value.feed && candidateSources.has(record.id) && !retainedSources.has(record.id) ? [record.id] : []));
  for (const record of library.records) if (record.kind === "source" && (record.value.feed || record.value.sourceType !== "video")) sources.delete(record.id);
  const removedTarget = (id: string) => ids.has(id) || sources.has(id);
  const retainedText = new Set(library.records.flatMap(record => record.kind === "text" && !removedTarget(record.value.targetId) ? [record.id] : []));
  const records = library.records.flatMap<typeof library.records[number]>(record => {
    switch (record.kind) {
      case "media": return ids.has(record.id) ? [] : [record];
      case "recording-state": case "progress": case "history": case "bookmark": case "segment": case "chapter": case "audio-effects": case "youtube-materials":
        return ids.has(record.value.mediaId) ? [] : [record];
      case "text": case "image": return removedTarget(record.value.targetId) ? [] : [record];
      case "note": {
        if (removedTarget(record.value.targetId)) return [];
        if (!record.value.fragment || retainedText.has(record.value.fragment.textId)) return [record];
        const { fragment, ...value } = record.value;
        return [{ ...record, value }];
      }
      case "playlist": {
        const mediaIds = record.value.mediaIds.filter(id => !ids.has(id));
        return [mediaIds.length !== record.value.mediaIds.length ? { ...record, value: { ...record.value, mediaIds } } : record];
      }
      case "source": {
        if (sources.has(record.id)) return [];
        const feed = record.value.feed;
        if (!feed) return [record];
        const items = feed.items.filter(item => !ids.has(item.mediaId));
        return [items.length !== feed.items.length ? { ...record, value: { ...record.value, feed: { ...feed, items } } } : record];
      }
      default: return [record];
    }
  });
  return validateLibrary({ ...library, records });
}

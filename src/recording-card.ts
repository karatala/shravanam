import type { Library } from "./data/model";
import { primaryRecords } from "./library";
import { recordingCover, recordingMediaId, type RecordingTarget } from "./recording-cover";
import { savedItemGroups, savedKinds, savedResourceCounts, type SavedKind } from "./saved-items";
import { inferRecordingAlbum, playlistTitlesByMedia, playlistTrackTitle } from "./playlist-view";

export type LibraryView = "compact" | "covers" | "text";
/** completed: a device played the recording to its end. listenedMark: the listened mark that the person set by hand. position: the last saved playback position in seconds. */
export type RecordingCardData = { mediaId?: string; title: string; album?: string; author?: string; cover?: string; video?: boolean; listenedSeconds: number; duration?: number; position?: number; size?: number; sourceUrl?: string; completed?: boolean; listenedMark?: boolean; resources: { kind: SavedKind; count: number; recordId: string }[] };
export type RecordingCardAction = { label: string; path: string; run: () => unknown; disabled?: boolean };
export function recordingCards(library: Library | null | undefined) {
  if (!library) return new Map<string, RecordingCardData>();
  const records = primaryRecords(library), playlists = playlistTitlesByMedia(records);
  const explicitAlbums = new Map(records.flatMap(record => record.kind === "media" && record.value.album ? [[record.id, record.value.album] as const] : []));
  const facts = recordingFacts(library);
  return new Map<string, RecordingCardData>(savedItemGroups(library, savedKinds, "", true).map(group => {
    const counts = savedResourceCounts(group.items);
    const album = explicitAlbums.get(group.mediaId) ?? inferRecordingAlbum(group.title, playlists.get(group.mediaId));
    return [group.mediaId, { mediaId: group.mediaId, title: group.title, ...(album ? { album } : {}), ...facts.get(group.mediaId), cover: recordingCover(library, { mediaId: group.mediaId }), video: group.video, listenedSeconds: group.listenedSeconds, resources: savedKinds.filter(kind => counts[kind]).map(kind => ({ kind, count: counts[kind], recordId: group.items.find(item => item.kind === kind && !item.automaticDescription && (kind !== "description" || item.preview.trim()))!.id })) }];
  }));
}
type RecordingFacts = Pick<RecordingCardData, "author" | "duration" | "position" | "size" | "sourceUrl" | "completed" | "listenedMark">;
/** Part of the duration that counts a recording as listened when no device reached its end. */
export const listenedShare = 0.9;
/** Listened by playback: a device reached the end, or the listening history covers most of the duration. */
export function playedToEnd(data: Pick<RecordingCardData, "completed" | "listenedSeconds">, duration: number | undefined) { return !!data.completed || !!duration && data.listenedSeconds >= duration * listenedShare; }
/** The mark set by hand wins over playback. */
export function recordingListened(data: Pick<RecordingCardData, "completed" | "listenedSeconds" | "listenedMark">, duration: number | undefined) { return data.listenedMark ?? playedToEnd(data, duration); }
/** Listening state of a card (variant 2): none = not started, no ring; started = a ring by the share and the minutes left; listened = a full ring.
 * The share comes from the saved position, or from the listening total when no position is saved. A started recording always shows a small arc,
 * also under one minute or one percent. remaining is undefined when the duration is not known. */
export type ListeningProgress = { state: "none" | "started" | "listened"; share: number; remaining?: number };
export const smallestArc = 0.03;
export function listeningProgress(data: Pick<RecordingCardData, "completed" | "listenedSeconds" | "listenedMark" | "position">, duration: number | undefined, position = data.position): ListeningProgress {
  if (recordingListened(data, duration)) return { state: "listened", share: 1 };
  const heard = position && position > 0 ? position : data.listenedSeconds;
  if (!(heard > 0)) return { state: "none", share: 0 };
  if (!duration) return { state: "started", share: smallestArc };
  return { state: "started", share: Math.min(1, Math.max(smallestArc, heard / duration)), remaining: Math.max(0, duration - Math.min(duration, heard)) };
}
/** Author, known duration, local file size and web address of each media record. */
const factCache = new WeakMap<Library, Map<string, RecordingFacts>>();
export function recordingFacts(library: Library | null | undefined) {
  const facts = new Map<string, RecordingFacts>();
  if (!library) return facts;
  const cached = factCache.get(library);
  if (cached) return cached;
  factCache.set(library, facts);
  const records = primaryRecords(library), sources = new Map(records.flatMap(record => record.kind === "source" ? [[record.id, record.value.url] as const] : []));
  const durations = new Map<string, number>(), completed = new Set<string>(), marks = new Map<string, boolean>(), positions = new Map<string, { at: number; position: number }>();
  for (const record of records) if (record.kind === "progress" && Number.isFinite(record.value.duration) && record.value.duration > 0) durations.set(record.value.mediaId, Math.max(durations.get(record.value.mediaId) ?? 0, record.value.duration));
  for (const record of records) if (record.kind === "progress" && record.value.completed) completed.add(record.value.mediaId);
  // The position of the progress record that changed last; positions of other devices stay in their own records.
  for (const record of records) if (record.kind === "progress" && Number.isFinite(record.value.position) && record.updatedAt >= (positions.get(record.value.mediaId)?.at ?? -Infinity)) positions.set(record.value.mediaId, { at: record.updatedAt, position: record.value.position });
  for (const record of records) if (record.kind === "recording-state" && record.value.listened !== undefined) marks.set(record.value.mediaId, record.value.listened);
  for (const record of records) {
    if (record.kind !== "media") continue;
    // Measured playback duration first; the duration that the source reported covers recordings that were never opened.
    const duration = durations.get(record.id) ?? record.value.duration, size = record.value.file?.size, sourceUrl = record.value.sourceId ? sources.get(record.value.sourceId) : undefined;
    facts.set(record.id, { ...(record.value.author ? { author: record.value.author } : {}), ...(duration ? { duration } : {}), ...(positions.get(record.id)?.position ? { position: positions.get(record.id)!.position } : {}), ...(size ? { size } : {}), ...(sourceUrl ? { sourceUrl } : {}), ...(completed.has(record.id) ? { completed: true } : {}), ...(marks.has(record.id) ? { listenedMark: marks.get(record.id) } : {}) });
  }
  return facts;
}
/** Total known duration of a playlist or group, and whether every recording of it is listened. Recordings with an unknown duration add nothing. */
export function collectionTotals(cards: ReadonlyMap<string, RecordingCardData>, mediaIds: readonly string[]) {
  let duration = 0, listened = mediaIds.length > 0;
  for (const mediaId of mediaIds) {
    const card = cards.get(mediaId);
    duration += card?.duration ?? 0;
    if (!card || !recordingListened(card, card.duration)) listened = false;
  }
  return { duration, listened };
}
/** File size in decimal megabytes, the same unit as the download facts, for example "0.3 MB" or "37 MB". */
export function formatMegabytes(bytes: number, russian = false) {
  const size = bytes / 1000000, value = size < 10 ? size.toFixed(1) : String(Math.round(size));
  return `${value} ${russian ? "МБ" : "MB"}`;
}
export function recordingTrackTitle(data: Pick<RecordingCardData, "title" | "album">, playlist = "") {
  const album = data.album || playlist;
  return album ? playlistTrackTitle(data.title, album) : data.title;
}
export function recordingCardData(cards: Map<string, RecordingCardData>, library: Library | null | undefined, target: RecordingTarget): RecordingCardData {
  const mediaId = recordingMediaId(library, target), existing = mediaId ? cards.get(mediaId) : undefined;
  return existing ?? { mediaId, title: target.title ?? "", cover: recordingCover(library, target), listenedSeconds: 0, resources: [], ...(mediaId ? recordingFacts(library).get(mediaId) : {}) };
}

import type { Library } from "./data/model";
import { primaryRecords } from "./library";
import { recordingCover, recordingMediaId, type RecordingTarget } from "./recording-cover";
import { savedItemGroups, savedKinds, savedResourceCounts, type SavedKind } from "./saved-items";
import { inferRecordingAlbum, playlistTitlesByMedia, playlistTrackTitle } from "./playlist-view";

export type LibraryView = "compact" | "covers" | "text";
export type RecordingCardData = { mediaId?: string; title: string; album?: string; author?: string; cover?: string; video?: boolean; listenedSeconds: number; duration?: number; size?: number; sourceUrl?: string; resources: { kind: SavedKind; count: number; recordId: string }[] };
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
type RecordingFacts = Pick<RecordingCardData, "author" | "duration" | "size" | "sourceUrl">;
/** Author, known duration, local file size and web address of each media record. */
const factCache = new WeakMap<Library, Map<string, RecordingFacts>>();
export function recordingFacts(library: Library | null | undefined) {
  const facts = new Map<string, RecordingFacts>();
  if (!library) return facts;
  const cached = factCache.get(library);
  if (cached) return cached;
  factCache.set(library, facts);
  const records = primaryRecords(library), sources = new Map(records.flatMap(record => record.kind === "source" ? [[record.id, record.value.url] as const] : []));
  const durations = new Map<string, number>();
  for (const record of records) if (record.kind === "progress" && Number.isFinite(record.value.duration) && record.value.duration > 0) durations.set(record.value.mediaId, Math.max(durations.get(record.value.mediaId) ?? 0, record.value.duration));
  for (const record of records) {
    if (record.kind !== "media") continue;
    // Measured playback duration first; the duration that the source reported covers recordings that were never opened.
    const duration = durations.get(record.id) ?? record.value.duration, size = record.value.file?.size, sourceUrl = record.value.sourceId ? sources.get(record.value.sourceId) : undefined;
    facts.set(record.id, { ...(record.value.author ? { author: record.value.author } : {}), ...(duration ? { duration } : {}), ...(size ? { size } : {}), ...(sourceUrl ? { sourceUrl } : {}) });
  }
  return facts;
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

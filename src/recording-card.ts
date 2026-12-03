import type { Library } from "./data/model";
import { primaryRecords } from "./library";
import { recordingCover, recordingMediaId, type RecordingTarget } from "./recording-cover";
import { savedItemGroups, savedKinds, savedResourceCounts, type SavedKind } from "./saved-items";
import { inferRecordingAlbum, playlistTitlesByMedia, playlistTrackTitle } from "./playlist-view";

export type LibraryView = "compact" | "covers" | "text";
export type RecordingCardData = { mediaId?: string; title: string; album?: string; cover?: string; video?: boolean; listenedSeconds: number; resources: { kind: SavedKind; count: number; recordId: string }[] };
export type RecordingCardAction = { label: string; path: string; run: () => unknown; disabled?: boolean };
export function recordingCards(library: Library | null | undefined) {
  if (!library) return new Map<string, RecordingCardData>();
  const records = primaryRecords(library), playlists = playlistTitlesByMedia(records);
  const explicitAlbums = new Map(records.flatMap(record => record.kind === "media" && record.value.album ? [[record.id, record.value.album] as const] : []));
  return new Map<string, RecordingCardData>(savedItemGroups(library, savedKinds, "", true).map(group => {
    const counts = savedResourceCounts(group.items);
    const album = explicitAlbums.get(group.mediaId) ?? inferRecordingAlbum(group.title, playlists.get(group.mediaId));
    return [group.mediaId, { mediaId: group.mediaId, title: group.title, ...(album ? { album } : {}), cover: recordingCover(library, { mediaId: group.mediaId }), video: group.video, listenedSeconds: group.listenedSeconds, resources: savedKinds.filter(kind => counts[kind]).map(kind => ({ kind, count: counts[kind], recordId: group.items.find(item => item.kind === kind && !item.automaticDescription && (kind !== "description" || item.preview.trim()))!.id })) }];
  }));
}
export function recordingTrackTitle(data: Pick<RecordingCardData, "title" | "album">, playlist = "") {
  const album = data.album || playlist;
  return album ? playlistTrackTitle(data.title, album) : data.title;
}
export function recordingCardData(cards: Map<string, RecordingCardData>, library: Library | null | undefined, target: RecordingTarget): RecordingCardData {
  const mediaId = recordingMediaId(library, target), existing = mediaId ? cards.get(mediaId) : undefined;
  return existing ?? { mediaId, title: target.title ?? "", cover: recordingCover(library, target), listenedSeconds: 0, resources: [] };
}

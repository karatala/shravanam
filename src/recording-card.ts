import type { Library } from "./data/model";
import { recordingCover, recordingMediaId, type RecordingTarget } from "./recording-cover";
import { savedItemGroups, savedKinds, savedResourceCounts, type SavedKind } from "./saved-items";

export type LibraryView = "compact" | "covers" | "text";
export type RecordingCardData = { mediaId?: string; title: string; cover?: string; video?: boolean; listenedSeconds: number; resources: { kind: SavedKind; count: number; recordId: string }[] };
export type RecordingCardAction = { label: string; path: string; run: () => unknown; disabled?: boolean };
export function recordingCards(library: Library | null | undefined) {
  return new Map<string, RecordingCardData>(library ? savedItemGroups(library, savedKinds, "", true).map(group => {
    const counts = savedResourceCounts(group.items);
    return [group.mediaId, { mediaId: group.mediaId, title: group.title, cover: recordingCover(library, { mediaId: group.mediaId }), video: group.video, listenedSeconds: group.listenedSeconds, resources: savedKinds.filter(kind => counts[kind]).map(kind => ({ kind, count: counts[kind], recordId: group.items.find(item => item.kind === kind && !item.automaticDescription && (kind !== "description" || item.preview.trim()))!.id })) }];
  }) : []);
}
export function recordingCardData(cards: Map<string, RecordingCardData>, library: Library | null | undefined, target: RecordingTarget): RecordingCardData {
  const mediaId = recordingMediaId(library, target), existing = mediaId ? cards.get(mediaId) : undefined;
  return existing ?? { mediaId, title: target.title ?? "", cover: recordingCover(library, target), listenedSeconds: 0, resources: [] };
}

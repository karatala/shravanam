import type { Library } from "./model";

/** The ID of the removal mark of a chapter in the library that the hosts give to the interface (`LibraryTables.removedIds`). It is not the ID of a chapter record, so it never hides a chapter that is in the library. */
export const removedChapterId = (mediaId: string, start: number) => `${mediaId}-xch-${Math.round(start).toString(36)}`;

/** The starts (whole seconds) of the chapters of a recording that a person removed on this or another device. */
export function removedChapterStarts(library: Pick<Library, "tombstones"> | null | undefined, mediaId: string): number[] {
  const prefix = `${mediaId}-xch-`;
  return (library?.tombstones ?? []).flatMap(marker => {
    if (marker.kind !== "chapter" || !marker.id.startsWith(prefix)) return [];
    const start = parseInt(marker.id.slice(prefix.length), 36);
    return Number.isSafeInteger(start) ? [start] : [];
  });
}

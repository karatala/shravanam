import type { AndroidRecords } from "./android-records";
import { canonical, type Library, type LibraryRecord } from "./model";

/** The records that differ between two states, with the facts of the new state. */
export type LibraryChange = Omit<AndroidRecords, "library" | "previous"> & { records: LibraryRecord[]; removed: string[] };

/**
 * The small difference between two states of the Android library, for AndroidTables.saveChange: the phone runs these rules in a slow interpreter, so it must not read the complete library for one bookmark.
 * Null: the complete text is necessary. A changed recording or address can rename the files of other records, whose contents the phone does not keep in memory, and variants of one record have no clear place.
 */
export function libraryChange(before: AndroidRecords, after: AndroidRecords): LibraryChange | null {
  const byId = (library: Library) => new Map(library.records.map(record => [record.id, record])), old = byId(before.library), next = byId(after.library);
  if (old.size !== before.library.records.length || next.size !== after.library.records.length) return null;
  const records = after.library.records.filter(record => { const saved = old.get(record.id); return !saved || canonical(saved) !== canonical(record); }), removed = before.library.records.filter(record => !next.has(record.id));
  if ([...records, ...removed].some(record => record.kind === "media" || record.kind === "source")) return null;
  const { library, previous, ...facts } = after;
  return { ...facts, records, removed: removed.map(record => record.id) };
}
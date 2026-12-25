import { DataError, MAX_RECORDS, validateLibrary, type Library, type LibraryRecord } from "../model";
import { grouped, type SkippedRecord } from "./convert";

/** A record of an old library that did not move. For another part of the old data `kind` is the name of this part. */
export type LeftRecord = { id: string; kind: string; reason: string };

/** A link to a record that is absent does not make a library unusable: the conversion finds the place of each record itself. */
export function usableLibrary(library: unknown) { try { validateLibrary(library); return true; } catch (error) { return error instanceof DataError && error.code === "reference"; } }
export const usableRecord = (record: unknown) => usableLibrary({ schemaVersion: 1, records: [record] });

/**
 * An old library without the records that break a rule. A library with no good record is refused, so it is never opened as an empty one.
 * Concurrent changes of one record can have the same ID. The earlier version used the first of them, so the others are in `superseded` and not in `left`: the record itself moves.
 * `checked`: the caller has already validated the library.
 */
export function usableRecords(library: Library, checked = false): { library: Library; left: LeftRecord[]; superseded: LeftRecord[] } {
  let failure: unknown;
  if (!checked) try { validateLibrary(library); } catch (error) { failure = error; }
  const { records, tombstones } = library ?? {}, left: LeftRecord[] = [], superseded: LeftRecord[] = [], active = new Map<string, LibraryRecord>();
  if (failure && (library?.schemaVersion !== 1 || !Array.isArray(records) || records.length > MAX_RECORDS)) throw failure;
  for (const record of records) {
    const item = { id: String(record?.id), kind: String(record?.kind) }, first = active.get(item.id);
    if (first?.kind === item.kind) superseded.push({ ...item, reason: "variant" });
    else if (failure && !usableRecord(record)) left.push({ ...item, reason: "damaged" });
    else if (first) left.push({ ...item, reason: "same-id" });
    else active.set(item.id, record);
  }
  if (failure && !active.size) throw failure;
  const marks = failure ? Array.isArray(tombstones) ? tombstones.filter(mark => usableLibrary({ schemaVersion: 1, records: [], tombstones: [mark] })) : [] : tombstones ?? [];
  return { library: { schemaVersion: 1, records: [...active.values()], ...(marks.length ? { tombstones: marks } : {}) }, left, superseded };
}

/** The records that the conversion left out. `other` are the records that the private file of the device keeps: a note of a list is not lost there. A mark of a removed recording is not a record of the person. */
export function recordsLeft(library: Library, skipped: SkippedRecord[], other: LibraryRecord[]): LeftRecord[] {
  const kinds = new Map(library.records.map(record => [record.id, record.kind]));
  const kept = new Set(other.filter(record => "targetId" in record.value && ["playlist", "source"].includes(kinds.get(record.value.targetId) ?? "")).map(record => record.id));
  return skipped.filter(item => item.reason !== "no-key" && !kept.has(item.id));
}
/** Counts by kind and reason for the log. They have no IDs and no contents. */
export const leftReasons = (left: LeftRecord[]): Record<string, number> => Object.fromEntries([...grouped(left, item => `${item.kind}:${item.reason}`)].map(([name, items]) => [name, items.length]));

import { completeDatabase, encryptedHead } from "../folder-file";
import { decodeArchive } from "./archive";
import { usableRecords } from "./db/earlier";
import { mergeSnapshot } from "./db/exchange";
import { LibraryTables } from "./db/records";
import { databaseVersion, openSchema, transaction, type Sql } from "./db/schema";
import { DataError, defaultSettings, type Library, type LibraryRecord } from "./model";

/** A library file that the person opens to look at it. Nothing in this module writes to the current library. */
export type LibraryFileFormat = "archive" | "earlier" | "database" | "snapshot";
export type LibraryFileProblem = "size" | "memory" | "unknown" | "damaged" | "newer" | "encrypted";
export class LibraryFileError extends Error {
  constructor(public problem: LibraryFileProblem, cause?: unknown) { super(problem, { cause }); Object.setPrototypeOf(this, LibraryFileError.prototype); }
}
export type LibraryFileView = {
  format: LibraryFileFormat;
  /** The time of the latest change in the file, or null when the records have no time. */
  latest: number | null;
  library: Library;
  /** Records that the file has but that break a rule, so they are not shown. */
  left: number;
  /** Marks of removed records. A removed record is not in `library`. */
  removed: number;
  /** A database whose header says another size: the copy did not arrive completely, or its last changes are in a -wal file beside it. */
  incomplete: boolean;
};
/** Opens a SQLite file in memory. Null gives a new empty database. The host supplies it: bun:sqlite, SQLite WASM or the Android engine. */
export type OpenDatabase = (bytes: Uint8Array | null) => Sql & { close(): void };

export const maxLibraryFileBytes = 512 * 1024 * 1024;
/** Android WebView: opening a database takes about 5 to 9 times its size in memory (measured with SQLite WASM), so a phone refuses larger files before it runs out of memory. */
export const androidLibraryFileBytes = 64 * 1024 * 1024;
/** The engine could not get memory: a JavaScript RangeError, a WASM allocation error or SQLite "out of memory". */
export const memoryShortage = (error: unknown) => error instanceof RangeError || error instanceof Error && (error.name === "WasmAllocError" || /out of memory|allocation failed/i.test(error.message));
const failure = (error: unknown) => error instanceof LibraryFileError ? error : new LibraryFileError(memoryShortage(error) ? "memory" : "damaged", error);
const sqliteHead = new TextEncoder().encode("SQLite format 3\0");
const startsWith = (bytes: Uint8Array, head: Uint8Array) => bytes.length >= head.length && head.every((value, idx) => bytes[idx] === value);

/** The format of a file from its contents, not from its name. A database is told from a snapshot only when it is opened. */
export function detectLibraryFile(bytes: Uint8Array): LibraryFileFormat | "encrypted" | "unknown" {
  if (startsWith(bytes, sqliteHead)) return "database";
  if (encryptedHead(bytes)) return "encrypted";
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch (error) { if (memoryShortage(error)) throw new LibraryFileError("memory", error); return "unknown"; }
  if (!value || typeof value !== "object") return "unknown";
  if ((value as { format?: unknown }).format === "shravanam-library") return "archive";
  const store = value as { deviceId?: unknown; library?: { records?: unknown } };
  return typeof store.deviceId === "string" && Array.isArray(store.library?.records) ? "earlier" : "unknown";
}

export async function inspectLibraryFile(bytes: Uint8Array, openDatabase: OpenDatabase, limit = maxLibraryFileBytes): Promise<LibraryFileView> {
  if (bytes.length > limit) throw new LibraryFileError("size");
  const format = detectLibraryFile(bytes);
  if (format === "encrypted" || format === "unknown") throw new LibraryFileError(format);
  if (format === "database") return inspectDatabase(bytes, openDatabase);
  const text = new TextDecoder().decode(bytes);
  if (format === "archive") {
    try { return view("archive", (await decodeArchive(text)).payload, 0); }
    catch (error) { throw error instanceof DataError && error.code === "version" ? new LibraryFileError("newer", error) : failure(error); }
  }
  let checked: ReturnType<typeof usableRecords>;
  try { checked = usableRecords((JSON.parse(text) as { library: Library }).library); } catch (error) { throw failure(error); }
  return view("earlier", checked.library, checked.left.length);
}

function view(format: LibraryFileFormat, library: Library, left: number, removed = library.tombstones?.length ?? 0, incomplete = false): LibraryFileView {
  const times = library.records.map(record => record.updatedAt).filter(time => time > 0);
  return { format, latest: times.length ? Math.max(...times) : null, library, left, removed, incomplete };
}

/** A database or a snapshot: its synchronized tables are joined into a new empty database, so both forms are read the same way. */
function inspectDatabase(bytes: Uint8Array, openDatabase: OpenDatabase): LibraryFileView {
  let file: (Sql & { close(): void }) | undefined, target: (Sql & { close(): void }) | undefined;
  try {
    file = openDatabase(bytes);
    const version = file.all<{ user_version: number }>("PRAGMA user_version")[0].user_version;
    if (version > databaseVersion) throw new LibraryFileError("newer");
    const tables = new Set(file.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map(row => row.name));
    if (version !== databaseVersion || !tables.has("media") || !tables.has("provider")) throw new LibraryFileError("unknown");
    if (file.all<{ quick_check: string }>("PRAGMA quick_check(1)")[0]?.quick_check !== "ok") throw new LibraryFileError("damaged");
    const source = file;
    target = openDatabase(null);
    openSchema(target);
    const sql = target;
    transaction(sql, () => mergeSnapshot(sql, source));
    const library = new LibraryTables(sql).load({ settings: defaultSettings, covers: [], subs: [] });
    const removed = sql.all<{ count: number }>("SELECT count(*) AS count FROM deleted")[0].count;
    return view(tables.has("media_file") ? "database" : "snapshot", library, 0, removed, !completeDatabase(bytes));
  } catch (error) { throw failure(error); }
  finally { file?.close(); target?.close(); }
}

/**
 * Checks a copy before it is saved: it must be a complete snapshot that opens like any library file.
 * A copy has only the tables that go to other devices, so it has no local path, file grant or secret. Covers and subtitles are separate files and are not in it.
 */
export async function checkLibraryCopy(bytes: Uint8Array, openDatabase: OpenDatabase): Promise<LibraryFileView> {
  const view = await inspectLibraryFile(bytes, openDatabase);
  if (view.format !== "snapshot" || view.incomplete) throw new LibraryFileError("damaged");
  return view;
}
/** The file name of a copy, for example `shravanam-copy-2026-12-26-0130.db`, in local time. */
export function libraryCopyName(time: number): string {
  const date = new Date(time), two = (value: number) => String(value).padStart(2, "0");
  return `shravanam-copy-${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}.db`;
}

/** The number of records of each kind. Texts count by their role, for example `text:comment`. The settings record is not counted. */
export function libraryCounts(library: Library): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const record of library.records) if (record.kind !== "settings") { const key = record.kind === "text" ? `text:${record.value.role}` : record.kind; counts[key] = (counts[key] ?? 0) + 1; }
  return counts;
}

export type LibraryFileRow = { id: string; kind: LibraryRecord["kind"]; title: string; detail: string; recording: string };
/** Rows of a file for the list: recordings, sources, playlists, positions, bookmarks, notes, chapters and texts. Other records are only counted. */
export function libraryRows(library: Library): LibraryFileRow[] {
  const titles = new Map<string, string>();
  for (const record of library.records) if (record.kind === "media" || record.kind === "source" || record.kind === "playlist") titles.set(record.id, record.value.title);
  const rows: LibraryFileRow[] = [];
  for (const record of library.records) {
    const row = (title: string, detail: string, recording = "") => rows.push({ id: record.id, kind: record.kind, title, detail, recording });
    if (record.kind === "media") row(record.value.title, record.value.author ?? "", record.value.title);
    else if (record.kind === "source") row(record.value.title, record.value.url);
    else if (record.kind === "playlist") row(record.value.title, String(record.value.mediaIds.length));
    else if (record.kind === "progress") row(titles.get(record.value.mediaId) ?? "", String(record.value.position), titles.get(record.value.mediaId) ?? "");
    else if (record.kind === "bookmark") row(record.value.label, String(record.value.time), titles.get(record.value.mediaId) ?? "");
    else if (record.kind === "chapter") row(record.value.title, String(record.value.start), titles.get(record.value.mediaId) ?? "");
    else if (record.kind === "note") row(record.value.text.slice(0, 200), record.value.time === null ? "" : String(record.value.time), titles.get(record.value.targetId) ?? "");
    else if (record.kind === "text") row(record.value.role, record.value.language, titles.get(record.value.targetId) ?? "");
  }
  return rows;
}
/** Rows whose title, detail or recording contain the query, case ignored. */
export function findRows(rows: LibraryFileRow[], query: string): LibraryFileRow[] {
  const needle = query.trim().toLocaleLowerCase();
  return needle ? rows.filter(row => `${row.title}\n${row.detail}\n${row.recording}`.toLocaleLowerCase().includes(needle)) : rows;
}

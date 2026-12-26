import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { encodeArchive } from "../src/data/archive";
import { convertLibrary } from "../src/data/db/convert";
import { fillSnapshot } from "../src/data/db/exchange";
import { openSchema, transaction, type Sql, type SqlValue } from "../src/data/db/schema";
import { checkLibraryCopy, detectLibraryFile, findRows, libraryCopyName, inspectLibraryFile, libraryCounts, libraryRows, LibraryFileError, snapshotCounts, type OpenDatabase } from "../src/data/library-file";
import { validateLibrary, type Library } from "../src/data/model";

// Made-up records only.
const time = 1797558400000;
const library = (): Library => validateLibrary({ schemaVersion: 1, records: [
  { id: "s-one", kind: "source", updatedAt: time, value: { title: "Лекция", url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", sourceType: "video" } },
  { id: "m-one", kind: "media", updatedAt: time, value: { title: "Лекция", mediaType: "audio", file: null, sourceId: "s-one" } },
  { id: "m-two", kind: "media", updatedAt: time + 1000, value: { title: "song_two", mediaType: "audio", file: { name: "song_two.mp3", size: 1000, lastModified: 1 }, sourceId: null } },
  { id: "p-one", kind: "progress", updatedAt: time, value: { mediaId: "m-one", position: 120, duration: 600, completed: false } },
  { id: "b-one", kind: "bookmark", updatedAt: time, value: { mediaId: "m-one", time: 30, label: "важное место" } },
  { id: "n-one", kind: "note", updatedAt: time, value: { targetId: "m-one", text: "мысль о лекции", time: 31 } },
  { id: "pl-one", kind: "playlist", updatedAt: time, value: { title: "Курс", mediaIds: ["m-one", "m-two"] } },
  { id: "playback-settings", kind: "settings", updatedAt: time, value: { speed: 1, backward: 15, forward: 30 } },
] });

const bytes = (text: string) => new TextEncoder().encode(text);
const openDatabase: OpenDatabase = source => {
  const database = source ? Database.deserialize(source) : new Database(":memory:");
  return { exec: text => { database.exec(text); }, run: (text, ...values) => { database.query(text).run(...values); }, all: <Row>(text: string, ...values: SqlValue[]) => database.query(text).all(...values) as Row[], close: () => database.close() };
};
/** A shravanam.db of the made-up library, and its snapshot. */
function database(): { file: Uint8Array; snapshot: Uint8Array; sql: Sql & { close(): void }; raw: Database } {
  const raw = new Database(":memory:");
  const sql: Sql & { close(): void } = { exec: text => { raw.exec(text); }, run: (text, ...values) => { raw.query(text).run(...values); }, all: <Row>(text: string, ...values: SqlValue[]) => raw.query(text).all(...values) as Row[], close: () => raw.close() };
  openSchema(sql);
  transaction(sql, () => convertLibrary(sql, library()));
  sql.exec("ATTACH ':memory:' AS snapshot");
  fillSnapshot(sql);
  const snapshot = raw.serialize("snapshot");
  sql.exec("DETACH snapshot");
  return { file: raw.serialize(), snapshot, sql, raw };
}
const problem = async (work: Promise<unknown>) => { try { await work; return "none"; } catch (error) { return error instanceof LibraryFileError ? error.problem : String(error); } };

test("the format is found from the contents, not from the name", async () => {
  expect(detectLibraryFile(bytes(await encodeArchive(library())))).toBe("archive");
  expect(detectLibraryFile(bytes(JSON.stringify({ deviceId: "d" + "0".repeat(32), library: library() })))).toBe("earlier");
  expect(detectLibraryFile(database().file)).toBe("database");
  expect(detectLibraryFile(new Uint8Array([0x4b, 0x54, 0x4b, 0x53, 1, 2, 3]))).toBe("encrypted");
  expect(detectLibraryFile(bytes("{\"other\":1}"))).toBe("unknown");
  expect(detectLibraryFile(new Uint8Array([0xff, 0xfe, 0x00]))).toBe("unknown");
});

test("an archive and an earlier library.json show their records without a change", async () => {
  const archive = await inspectLibraryFile(bytes(await encodeArchive(library())), openDatabase);
  expect(archive).toMatchObject({ format: "archive", latest: time + 1000, left: 0, incomplete: false });
  expect(libraryCounts(archive.library)).toEqual({ source: 1, media: 2, progress: 1, bookmark: 1, note: 1, playlist: 1 });
  const broken = { ...library(), records: [...library().records, { id: "b-bad", kind: "bookmark", updatedAt: time, value: { mediaId: "m-one", time: -5, label: "" } }] };
  const earlier = await inspectLibraryFile(bytes(JSON.stringify({ deviceId: "d" + "1".repeat(32), library: broken })), openDatabase);
  expect(earlier).toMatchObject({ format: "earlier", left: 1 });
  expect(libraryCounts(earlier.library).bookmark).toBe(1);
});

test("a database and a snapshot are read the same way, with positions, bookmarks, notes and playlists", async () => {
  const { file, snapshot, sql } = database();
  sql.close();
  const before = file.slice();
  await inspectLibraryFile(file, openDatabase);
  expect(file).toEqual(before);
  // A copy whose size does not match its header: its last changes can be in a -wal file beside it.
  const longer = new Uint8Array(file.length + 4096); longer.set(file);
  expect((await inspectLibraryFile(longer, openDatabase)).incomplete).toBe(true);
  for (const [source, format] of [[file, "database"], [snapshot, "snapshot"]] as const) {
    const opened = await inspectLibraryFile(source, openDatabase);
    expect(opened.format).toBe(format);
    expect(opened.incomplete).toBe(false);
    const counts = libraryCounts(opened.library);
    // A recording at position 0 has no saved position in the tables.
    expect(counts).toEqual({ source: 1, media: 2, progress: 1, bookmark: 1, note: 1, playlist: 1 });
    const rows = libraryRows(opened.library);
    expect(findRows(rows, "ВАЖНОЕ").map(row => row.kind)).toEqual(["bookmark"]);
    expect(findRows(rows, "мысль")[0]).toMatchObject({ kind: "note", recording: "Лекция" });
  }
});

test("the window counts a file with the join rules and shows positions on their recordings", async () => {
  const { snapshot, sql } = database();
  sql.close();
  expect(snapshotCounts(snapshot, openDatabase)).toEqual({ recordings: 2, positions: 1, listened: 0, bookmarks: 1, segments: 0, notes: 1, chapters: 0, playlists: 1, sources: 0 });
  const rows = libraryRows(library());
  expect(rows.find(row => row.id === "m-one")?.position).toBe(120);
  expect(rows.find(row => row.id === "m-two")?.position).toBeUndefined();
});

test("a copy is saved only as a complete snapshot and gets a dated name", async () => {
  const { file, snapshot, sql } = database();
  sql.close();
  expect(libraryCounts((await checkLibraryCopy(snapshot, openDatabase)).library).media).toBe(2);
  // A full shravanam.db has local file facts, so it is not a copy.
  expect(await problem(checkLibraryCopy(file, openDatabase))).toBe("damaged");
  const longer = new Uint8Array(snapshot.length + 4096); longer.set(snapshot);
  expect(await problem(checkLibraryCopy(longer, openDatabase))).toBe("damaged");
  expect(libraryCopyName(new Date(2026, 11, 26, 1, 30).getTime())).toBe("shravanam-copy-2026-12-26-0130.db");
});

test("damaged, changed, newer, encrypted and too large files are refused with their reason", async () => {
  const archive = await encodeArchive(library());
  expect(await problem(inspectLibraryFile(bytes(archive.replace("Лекция", "Другая")), openDatabase))).toBe("damaged");
  expect(await problem(inspectLibraryFile(bytes(archive.replace("\"version\":1", "\"version\":2")), openDatabase))).toBe("newer");
  expect(await problem(inspectLibraryFile(new Uint8Array([0x4b, 0x54, 0x4b, 0x53, 0]), openDatabase))).toBe("encrypted");
  expect(await problem(inspectLibraryFile(bytes("{}"), openDatabase))).toBe("unknown");
  expect(await problem(inspectLibraryFile(bytes(archive), openDatabase, 10))).toBe("size");
  const { raw, sql } = database();
  sql.exec("PRAGMA user_version = 2");
  const newer = raw.serialize();
  sql.close();
  expect(await problem(inspectLibraryFile(newer, openDatabase))).toBe("newer");
  const empty = new Database(":memory:"); empty.exec("CREATE TABLE other (id INTEGER)"); const other = empty.serialize(); empty.close();
  expect(await problem(inspectLibraryFile(other, openDatabase))).toBe("unknown");
  const { file } = database();
  expect(await problem(inspectLibraryFile(file.slice(0, 1024), openDatabase))).toBe("damaged");
  // A phone without enough memory gives its own reason, not "damaged".
  for (const shortage of [new RangeError("Array buffer allocation failed"), new Error("sqlite3 result code 7: out of memory"), Object.assign(new Error("Allocation failed."), { name: "WasmAllocError" })]) {
    expect(await problem(inspectLibraryFile(file, () => { throw shortage; }))).toBe("memory");
  }
  const cause = await inspectLibraryFile(file.slice(0, 1024), openDatabase).catch(error => (error as Error).cause);
  expect(String(cause)).toContain("malformed");
});

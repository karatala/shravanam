import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { encodeArchive } from "../src/data/archive";
import { convertLibrary } from "../src/data/db/convert";
import { fillSnapshot, mergeSnapshot } from "../src/data/db/exchange";
import { joinFile, replaceWithFile } from "../src/data/db/join-file";
import { deletedKinds, openSchema, transaction, type Sql, type SqlValue } from "../src/data/db/schema";
import { librarySnapshot, type OpenDatabase, type SnapshotDatabase } from "../src/data/library-file";
import { validateLibrary, type Library, type LibraryRecord } from "../src/data/model";

// Made-up records only.
const time = 1797558400000;
const records = (): LibraryRecord[] => [
  { id: "s-one", kind: "source", updatedAt: time, value: { title: "Lecture", url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", sourceType: "video" } },
  { id: "m-one", kind: "media", updatedAt: time, value: { title: "Lecture", mediaType: "audio", file: null, sourceId: "s-one" } },
  { id: "m-two", kind: "media", updatedAt: time, value: { title: "song_two", mediaType: "audio", file: { name: "song_two.mp3", size: 1000, lastModified: 1 }, sourceId: null } },
  { id: "p-one", kind: "progress", updatedAt: time, value: { mediaId: "m-one", position: 120, duration: 600, completed: false } },
  { id: "b-one", kind: "bookmark", updatedAt: time, value: { mediaId: "m-one", time: 30, label: "important" } },
];
const library = (changes: (list: LibraryRecord[]) => LibraryRecord[] = list => list): Library => validateLibrary({ schemaVersion: 1, records: changes(records()) });

type Open = Sql & { close(): void; raw: Database };
function connect(raw: Database): Open {
  return { raw, exec: text => { raw.exec(text); }, run: (text, ...values) => { raw.query(text).run(...values); }, all: <Row>(text: string, ...values: SqlValue[]) => raw.query(text).all(...values) as Row[], close: () => raw.close() };
}
const openDatabase: OpenDatabase = source => connect(source ? Database.deserialize(source) : new Database(":memory:"));
const snapshotOf = (sql: Open) => { sql.exec("ATTACH ':memory:' AS snapshot"); try { fillSnapshot(sql); return sql.raw.serialize("snapshot"); } finally { sql.exec("DETACH snapshot"); } };
const emptyDatabase: SnapshotDatabase = () => { const sql = connect(new Database(":memory:")); openSchema(sql); return { ...sql, snapshot: () => snapshotOf(sql) }; };
/** A library database of these records. */
function database(value: Library): Open {
  const sql = connect(new Database(":memory:"));
  openSchema(sql);
  transaction(sql, () => convertLibrary(sql, value));
  return sql;
}
/** The join in one transaction, as the hosts run it. */
function joined(sql: Open, file: Uint8Array, revive?: number) {
  const other = openDatabase(file);
  try { return transaction(sql, () => joinFile(sql, other, { revive })); } finally { other.close(); }
}

test("a join takes the later change, counts it and a second join changes nothing", async () => {
  const here = database(library());
  const later = library(list => [...list.map(record => record.id === "m-two" ? { ...record, updatedAt: time + 60000, value: { ...record.value, title: "song_two (live)" } } as LibraryRecord : record), { id: "b-two", kind: "bookmark", updatedAt: time + 60000, value: { mediaId: "m-one", time: 50, label: "" } }]);
  const file = snapshotOf(database(later));
  const first = joined(here, file);
  expect(first.changed).toBe(true);
  expect(first.counts.before).toMatchObject({ recordings: 2, bookmarks: 1, positions: 1 });
  expect(first.counts.after).toMatchObject({ recordings: 2, bookmarks: 2, positions: 1 });
  expect(first.counts.tally.taken).toBeGreaterThanOrEqual(1);
  expect(first.counts.tally.conflicts).toBeGreaterThanOrEqual(first.counts.tally.taken);
  expect(here.all<{ title: string }>("SELECT title FROM media ORDER BY title").map(row => row.title)).toEqual(["Lecture", "song_two (live)"]);
  expect(joined(here, file).changed).toBe(false);
});

test("an older change of the file does not replace a later change here", async () => {
  const here = database(library(list => list.map(record => record.id === "m-two" ? { ...record, updatedAt: time + 120000, value: { ...record.value, title: "song_two (edited here)" } } as LibraryRecord : record)));
  const older = library(list => list.map(record => record.id === "m-two" ? { ...record, updatedAt: time + 60000, value: { ...record.value, title: "song_two (live)" } } as LibraryRecord : record));
  const result = joined(here, snapshotOf(database(older)));
  expect(result.changed).toBe(false);
  expect(result.counts.tally).toMatchObject({ conflicts: 1, taken: 0 });
});

test("an earlier library.json with fractions of a second gives no second bookmark", async () => {
  const here = database(library());
  const earlier = library(list => list.map(record => record.kind === "bookmark" ? { ...record, value: { ...record.value, time: 30.4 } } as LibraryRecord : record));
  const { snapshot, view, skipped } = await librarySnapshot(new TextEncoder().encode(JSON.stringify({ deviceId: "d" + "1".repeat(32), library: earlier })), openDatabase, emptyDatabase);
  expect(view.format).toBe("earlier");
  expect(skipped).toBe(0);
  const result = joined(here, snapshot);
  expect(result.counts.after.bookmarks).toBe(1);
  expect(result.changed).toBe(false);
});

test("an archive joins with the same rules", async () => {
  const here = database(library(list => list.filter(record => record.id !== "b-one")));
  const { snapshot } = await librarySnapshot(new TextEncoder().encode(await encodeArchive(library())), openDatabase, emptyDatabase);
  expect(joined(here, snapshot).counts.after.bookmarks).toBe(1);
  expect(joined(here, snapshot).changed).toBe(false);
});

test("what was removed here stays removed unless the person brings it back", async () => {
  const here = database(library());
  const file = snapshotOf(database(library()));
  const row = here.all<{ id: number; provider: number; ext: string; changed: number }>("SELECT id, provider, ext, changed FROM media WHERE title = 'song_two'")[0];
  here.run("DELETE FROM media WHERE id = ?", row.id);
  here.run("INSERT INTO deleted VALUES (?, ?, ?, ?)", row.provider, row.ext, deletedKinds.media, row.changed + 100);
  const kept = joined(here, file);
  expect(kept.changed).toBe(false);
  expect(kept.counts.tally.removedHere).toBe(1);
  expect(kept.counts.after.recordings).toBe(1);
  const revived = joined(here, file, Math.floor(Date.now() / 1000));
  expect(revived.changed).toBe(true);
  expect(revived.counts.after.recordings).toBe(2);
  expect(joined(here, file).changed).toBe(false);
});

test("a removal in the file removes a row here only when it is later than the change here", async () => {
  const fileSql = database(library());
  const row = fileSql.all<{ id: number; provider: number; ext: string; changed: number }>("SELECT id, provider, ext, changed FROM media WHERE title = 'song_two'")[0];
  fileSql.run("DELETE FROM media WHERE id = ?", row.id);
  fileSql.run("INSERT INTO deleted VALUES (?, ?, ?, ?)", row.provider, row.ext, deletedKinds.media, row.changed + 100);
  const file = snapshotOf(fileSql);
  const changedHere = database(library(list => list.map(record => record.id === "m-two" ? { ...record, updatedAt: time + 200000, value: { ...record.value, title: "song_two (edited here)" } } as LibraryRecord : record)));
  const kept = joined(changedHere, file);
  expect(kept.counts.after.recordings).toBe(2);
  expect(kept.counts.tally.removedByFile).toBe(0);
  const unchanged = database(library());
  const removed = joined(unchanged, file);
  expect(removed.counts.after.recordings).toBe(1);
  expect(removed.counts.tally.removedByFile).toBe(1);
  expect(joined(unchanged, file).changed).toBe(false);
});

/** The replacement in one transaction, as the hosts run it. */
function replaced(sql: Open, file: Uint8Array, everywhere: boolean, now = time + 600000) {
  const other = openDatabase(file);
  try { return transaction(sql, () => replaceWithFile(sql, other, { everywhere, now })); } finally { other.close(); }
}
const titles = (sql: Sql) => sql.all<{ title: string }>("SELECT title FROM media WHERE changed > 0 ORDER BY title").map(row => row.title);

test("replace makes the library equal to the file", async () => {
  const here = database(library(list => [...list, { id: "m-three", kind: "media", updatedAt: time + 300000, value: { title: "only_here", mediaType: "audio", file: { name: "only_here.mp3", size: 5, lastModified: 1 }, sourceId: null } }]));
  const file = snapshotOf(database(library(list => list.filter(record => record.id !== "b-one"))));
  const result = replaced(here, file, false);
  expect(result.counts.before).toMatchObject({ recordings: 3, bookmarks: 1 });
  expect(result.counts.after).toMatchObject({ recordings: 2, bookmarks: 0, positions: 1 });
  expect(titles(here)).toEqual(["Lecture", "song_two"]);
  // Only on this device: the rows keep the times of the file and no removal marks are made.
  expect(here.all<{ count: number }>("SELECT count(*) AS count FROM deleted")[0].count).toBe(0);
  expect(Math.max(...here.all<{ changed: number }>("SELECT changed FROM media WHERE changed > 0").map(row => row.changed))).toBe(time / 1000);
});

test("replace on all devices wins over the earlier library of another device and removes what the file does not have", async () => {
  const other = database(library(list => [...list, { id: "m-three", kind: "media", updatedAt: time + 300000, value: { title: "only_here", mediaType: "audio", file: { name: "only_here.mp3", size: 5, lastModified: 1 }, sourceId: null } }]));
  const here = database(library(list => [...list, { id: "m-three", kind: "media", updatedAt: time + 300000, value: { title: "only_here", mediaType: "audio", file: { name: "only_here.mp3", size: 5, lastModified: 1 }, sourceId: null } }]));
  const file = snapshotOf(database(library(list => list.filter(record => record.id !== "b-one").map(record => record.id === "m-two" ? { ...record, value: { ...record.value, title: "song_two (old name)" } } as LibraryRecord : record))));
  replaced(here, file, true);
  expect(titles(here)).toEqual(["Lecture", "song_two (old name)"]);
  // The other device joins this library at the next exchange and gets the same rows.
  const snapshot = openDatabase(snapshotOf(here));
  try { transaction(other, () => mergeSnapshot(other, snapshot)); } finally { snapshot.close(); }
  expect(titles(other)).toEqual(["Lecture", "song_two (old name)"]);
  expect(other.all<{ count: number }>("SELECT count(*) AS count FROM bookmark")[0].count).toBe(0);
  // And its older library does not bring the old rows back here.
  const back = openDatabase(snapshotOf(database(library(list => [...list, { id: "m-three", kind: "media", updatedAt: time + 300000, value: { title: "only_here", mediaType: "audio", file: { name: "only_here.mp3", size: 5, lastModified: 1 }, sourceId: null } }]))));
  try { expect(transaction(here, () => mergeSnapshot(here, back))).toBe(false); } finally { back.close(); }
  expect(titles(here)).toEqual(["Lecture", "song_two (old name)"]);
});
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { findChapters, type ChapterSource } from "../src/auto-chapters";
import { mergeSnapshot } from "../src/data/db/exchange";
import { addressMediaId, LibraryTables } from "../src/data/db/records";
import { openSchema, transaction, type Sql, type SqlValue } from "../src/data/db/schema";
import { validateLibrary, type Library, type LibraryRecord } from "../src/data/model";
import { removedChapterId, removedChapterStarts } from "../src/data/removed-chapters";
import { feedDigest } from "../src/source-feeds";

function memory(): Sql {
  const database = new Database(":memory:");
  const sql: Sql = { exec: text => { database.exec(text); }, run: (text, ...values) => { database.query(text).run(...values); }, all: <Row>(text: string, ...values: SqlValue[]) => database.query(text).all(...values) as Row[] };
  openSchema(sql);
  return sql;
}
const settings = { speed: 1, backward: 10, forward: 30 };
/** One device: its tables, opened and saved as a platform does it. */
function device() {
  const sql = memory();
  return {
    sql,
    /** The hosts add the removal marks of the tables as tombstones (desktop/library-tables.js, AndroidTables.library). */
    open() {
      const tables = new LibraryTables(sql), library = tables.load({ settings, feedItems: {}, other: [], covers: [], subs: [] }), ids = new Set(library.records.map(record => record.id));
      const tombstones = tables.removedIds().filter(item => !ids.has(item.id)).map((item, idx) => ({ ...item, revision: { changeId: `d${String(idx).padStart(32, "0")}-1`, clock: { [`d${String(idx).padStart(32, "0")}`]: 1 } } }));
      return { tables, library: validateLibrary({ ...library, ...(tombstones.length ? { tombstones } : {}) }) };
    },
    save(next: (library: Library) => Library) { const { tables, library } = this.open(); tables.save(library, validateLibrary(next(library))); },
  };
}
const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", mediaId = addressMediaId(url), time = 1797558400000;
const description = "0:00 Intro\n1:35 Main part\n2:40 End";
const sources: ChapterSource[] = [{ origin: { kind: "description" }, text: description }];
const chapter = (start: number, title: string): LibraryRecord => ({ id: `c-${start}`, kind: "chapter", updatedAt: time, value: { mediaId, start, end: start, title } });
const starts = (library: Library) => library.records.flatMap(record => record.kind === "chapter" && record.value.mediaId === mediaId ? [record.value.start] : []).sort((first, second) => first - second);
/** The chapters that the automatic search adds on a device, as LibraryPanel asks for them. */
const automatic = (library: Library) => findChapters(sources, 300, starts(library), removedChapterStarts(library, mediaId)).entries.map(entry => entry.start);

test("a chapter that a person removed on one device is not added again by the automatic search on another device", () => {
  const phone = device(), desktop = device();
  phone.save(library => ({ ...library, records: [...library.records,
    { id: `s-${feedDigest(url)}`, kind: "source", updatedAt: time, value: { title: "", url, sourceType: "video" } },
    { id: mediaId, kind: "media", updatedAt: time, value: { title: "Talk", duration: 300, mediaType: "audio", file: null, sourceId: `s-${feedDigest(url)}` } },
    chapter(0, "Intro"), chapter(95, "Main part"), chapter(160, "End")] }));
  transaction(desktop.sql, () => mergeSnapshot(desktop.sql, phone.sql));
  expect(starts(desktop.open().library)).toEqual([0, 95, 160]);
  expect(automatic(desktop.open().library)).toEqual([]);

  // The person removes "Main part" on the phone; the mark goes to the desktop with the next exchange.
  phone.save(library => ({ ...library, records: library.records.filter(record => !(record.kind === "chapter" && record.value.start === 95)) }));
  transaction(desktop.sql, () => mergeSnapshot(desktop.sql, phone.sql));
  const seen = desktop.open().library;
  expect(starts(seen)).toEqual([0, 160]);
  expect(seen.tombstones?.map(marker => marker.id)).toContain(removedChapterId(mediaId, 95));
  expect(removedChapterStarts(seen, mediaId)).toEqual([95]);
  // Without the mark the search would add 1:35 again; with it the desktop adds nothing, and the phone neither.
  expect(findChapters(sources, 300, starts(seen), []).entries.map(entry => entry.start)).toEqual([95]);
  expect(automatic(seen)).toEqual([]);
  expect(automatic(phone.open().library)).toEqual([]);

  // A chapter that the person adds again at that time by hand is a chapter again, and its mark goes away.
  desktop.save(library => ({ ...library, records: [...library.records, chapter(95, "Main part again")] }));
  const again = desktop.open().library;
  expect(starts(again)).toEqual([0, 95, 160]);
  expect(removedChapterStarts(again, mediaId)).toEqual([]);
});

test("removal marks of chapters of an unknown recording give nothing", () => {
  expect(removedChapterStarts(null, mediaId)).toEqual([]);
  expect(removedChapterStarts({ tombstones: [{ id: removedChapterId("m-other", 95), kind: "chapter", deletedAt: 1, revision: { changeId: `d${"0".repeat(32)}-1`, clock: { [`d${"0".repeat(32)}`]: 1 } } }] }, mediaId)).toEqual([]);
});

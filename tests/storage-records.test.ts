import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { defaultAudioEffects } from "../src/audio-effects";
import { convertLibrary, type ConvertedFile } from "../src/data/db/convert";
import { addressMediaId, fileMediaId, LibraryTables, noteRecordId, tableProgressId, tableRecord, type LibraryChanges, type LibraryParts } from "../src/data/db/records";
import { openSchema, transaction, type Sql, type SqlValue } from "../src/data/db/schema";
import { validateLibrary, type Library, type LibraryRecord } from "../src/data/model";
import { recordingStateId } from "../src/data/recording-state-id";
import { feedDigest } from "../src/source-feeds";

function memory(): Sql {
  const database = new Database(":memory:");
  const sql: Sql = { exec: text => { database.exec(text); }, run: (text, ...values) => { database.query(text).run(...values); }, all: <Row>(text: string, ...values: SqlValue[]) => database.query(text).all(...values) as Row[] };
  openSchema(sql);
  return sql;
}
/** Tables with their files, as a platform keeps them. */
function profile(sql = memory()) {
  const files = new Map<string, Uint8Array | string>(), settings = { speed: 1.25, backward: 10, forward: 30 };
  let feedItems: LibraryChanges["feedItems"] = {}, other: LibraryRecord[] = [];
  const parts = (): LibraryParts => {
    const named = [...files].map(([path, data]) => ({ folder: path.split("/")[0], name: path.slice(path.indexOf("/") + 1), data }));
    return { settings, feedItems, other, covers: named.filter(file => file.folder === "covers").map(({ name, data }) => ({ name, data: data as Uint8Array })), subs: named.filter(file => file.folder === "subs").map(({ name, data }) => ({ name, text: data as string })) };
  };
  const write = (items: ConvertedFile[]) => { for (const file of items) files.set(`${file.folder}/${file.name}`, file.data); };
  return {
    sql, files, write,
    open() { const tables = new LibraryTables(sql), library = validateLibrary(tables.load(parts())); return { tables, library }; },
    save(tables: LibraryTables, before: Library, after: Library) { const changes = tables.save(before, validateLibrary(after)); write(changes.write); for (const file of changes.remove) files.delete(`${file.folder}/${file.name}`); feedItems = changes.feedItems; other = changes.other; return changes; },
  };
}
const time = 1797558400000, seconds = time / 1000;
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", online = addressMediaId(url), local = fileMediaId(1), channel = "https://www.youtube.com/channel/UC1a2b3c4d5e6f7g8h9i0j1k/videos", feed = `s-feed-${feedDigest(channel)}`, list = `pl-feed-${feedDigest(channel)}`;
const prefix = "yt-" + Array.from("dQw4w9WgXcQ", char => char.charCodeAt(0).toString(16)).join("");

function library(): Library {
  const records: LibraryRecord[] = [
    { id: "playback-settings", kind: "settings", updatedAt: 0, value: { speed: 1.25, backward: 10, forward: 30 } },
    { id: local, kind: "media", updatedAt: time, value: { title: "Гита 2.13", mediaType: "audio", file: { name: "gita_2_13.audio", size: 48213344, lastModified: 0 }, sourceId: null, duration: 3022 } },
    { id: `s-${feedDigest(url)}`, kind: "source", updatedAt: time, value: { title: "", url, sourceType: "video" } },
    { id: online, kind: "media", updatedAt: time, value: { title: "Лекция 12", author: "Лектор", album: "Курс", duration: 5410, mediaType: "video", file: null, sourceId: `s-${feedDigest(url)}` } },
    { id: tableProgressId(online), kind: "progress", updatedAt: time, value: { mediaId: online, position: 1834.2, duration: 5410, completed: false } },
    { id: tableProgressId(local), kind: "progress", updatedAt: time, value: { mediaId: local, position: 0, duration: 3022, completed: true } },
    { id: recordingStateId(online), kind: "recording-state", updatedAt: time, value: { mediaId: online, trashed: false, listened: true } },
    { id: "ae-2", kind: "audio-effects", updatedAt: time, value: { mediaId: online, settings: { ...defaultAudioEffects, tapeRate: 104 } } },
    { id: "h-2-1", kind: "history", updatedAt: time, value: { mediaId: online, startedAt: time - 45000, endedAt: time, from: 15, to: 60 } },
    { id: `${prefix}-materials-ru`, kind: "youtube-materials", updatedAt: time, value: { mediaId: online, language: "ru" } },
    { id: "b-2-xc", kind: "bookmark", updatedAt: time, value: { mediaId: online, time: 1200, label: "про душу" } },
    { id: `${prefix}-ch-0`, kind: "chapter", updatedAt: time, value: { mediaId: online, start: 0, end: 610, title: "Вступление" } },
    { id: `${prefix}-ch-${(610000).toString(36)}`, kind: "chapter", updatedAt: time, value: { mediaId: online, start: 610, end: 5410, title: "Шлока 2.13" } },
    { id: `${prefix}-description`, kind: "text", updatedAt: time, value: { targetId: online, role: "description", language: "", original: "Описание", edited: "Моё описание", cues: [] } },
    { id: `${prefix}-sub-ru`, kind: "text", updatedAt: time, value: { targetId: online, role: "subtitle", language: "ru", original: "1\n00:00:01,000 --> 00:00:02,500\nПервая\n", edited: null, cues: [{ start: 1, end: 2.5, text: "Первая" }] } },
    { id: noteRecordId(online), kind: "note", updatedAt: time, value: { targetId: online, text: "мысль", time: null } },
    { id: list, kind: "playlist", updatedAt: time, value: { title: "Лектор", mediaIds: [online], sourceId: feed } },
    { id: "pl-2", kind: "playlist", updatedAt: 0, value: { title: "Гита, курс", mediaIds: [local, online, local] } },
    { id: feed, kind: "source", updatedAt: time, value: { title: "Лектор", url: channel, sourceType: "channel", feed: { subscription: { enabled: true, intervalHours: 24, autoDownload: "audio", quality: 720 }, playlistId: list, items: [{ mediaId: online, index: 1 }] } } },
    { id: `${prefix}-cover`, kind: "image", updatedAt: time, value: { targetId: online, role: "cover", dataUrl: png } },
  ];
  return validateLibrary({ schemaVersion: 1, records });
}
const empty: Library = { schemaVersion: 1, records: [] };
// A listening span gets the date of the last use, because the tables keep only the counts.
const sorted = (value: Library) => Object.fromEntries(value.records.map(record => [record.id, record.kind === "history" ? { ...record.value, startedAt: 0, endedAt: 0 } : record.value]).sort(([first], [second]) => String(first).localeCompare(String(second))));
const change = (value: Library, id: string, next: object): Library => ({ ...value, records: value.records.map(record => record.id === id ? { ...record, updatedAt: record.updatedAt + 1000, value: { ...record.value, ...next } } as LibraryRecord : record) });
const without = (value: Library, ...ids: string[]): Library => ({ ...value, records: value.records.filter(record => !ids.includes(record.id)) });

test("a library is the same after it is saved and opened again", () => {
  const place = profile(), first = place.open();
  place.save(first.tables, first.library, library());
  expect([...place.files.keys()].sort()).toEqual(["covers/yt-dQw4w9WgXcQ.png", "subs/yt-dQw4w9WgXcQ.ru.yt.srt"]);
  const second = place.open();
  expect(sorted(second.library)).toEqual(sorted(library()));
  // A save without a change writes nothing.
  const before = place.sql.all("SELECT total_changes() AS count");
  expect(place.save(second.tables, second.library, second.library)).toMatchObject({ write: [], remove: [] });
  expect(place.sql.all("SELECT total_changes() AS count")).toEqual(before);
});

test("the converted old library opens as records", () => {
  const place = profile();
  const old = library();
  old.records = JSON.parse(JSON.stringify(old.records).replaceAll(`"${local}"`, '"m-old"').replaceAll(`"${online}"`, '"m-video"'));
  place.write(transaction(place.sql, () => convertLibrary(place.sql, old)).files);
  const kinds = (value: Library) => value.records.map(record => record.kind).sort();
  expect(kinds(place.open().library)).toEqual(kinds(library()));
});

test("each edit reaches the tables", () => {
  const place = profile(), first = place.open(), base = library();
  place.save(first.tables, first.library, base);
  let { tables, library: saved } = place.open();
  const step = (next: Library) => { place.save(tables, saved, next); const reopened = place.open(); expect(sorted(reopened.library)).toEqual(sorted(next)); ({ tables, library: saved } = reopened); };
  step(change(saved, online, { title: "Новое имя", author: "Другой" }));
  step(change(saved, tableProgressId(online), { position: 90.5 }));
  step(change(saved, recordingStateId(online), { trashed: true }));
  step(change(saved, "b-2-xc", { label: "важно" }));
  step(change(saved, noteRecordId(online), { text: "новая мысль" }));
  step(change(saved, "pl-2", { title: "Другой список", mediaIds: [online] }));
  step(change(saved, "ae-2", { settings: { ...defaultAudioEffects, equalizer: { ...defaultAudioEffects.equalizer, enabled: true, low: 3 } } }));
  step(change(saved, `${prefix}-sub-ru`, { edited: "1\n00:00:01,000 --> 00:00:02,500\nПравка\n", cues: [{ start: 1, end: 2.5, text: "Правка" }] }));
  expect([...place.files.keys()]).toContain("subs/yt-dQw4w9WgXcQ.ru.yt.edited.srt");
  step(change(saved, feed, { feed: { subscription: { enabled: false, intervalHours: 24, autoDownload: "off", quality: 720 }, playlistId: list, items: [{ mediaId: online, index: 1 }, { mediaId: local, index: 2 }] } }));
  step(without(saved, "b-2-xc", `${prefix}-sub-ru`, `${prefix}-cover`, `${prefix}-description`, "ae-2"));
  expect(place.files.size).toBe(0);
  // The list has another title now, so other devices must remove the old one.
  expect(place.sql.all("SELECT ext, what FROM deleted ORDER BY what")).toEqual([{ ext: "Гита, курс", what: 2 }, { ext: "dQw4w9WgXcQ@1200", what: 4 }]);
  step({ ...saved, records: [...saved.records, { id: "b-2-xc", kind: "bookmark", updatedAt: time, value: { mediaId: online, time: 1200, label: "" } }] });
  expect(place.sql.all("SELECT ext, what FROM deleted")).toEqual([{ ext: "Гита, курс", what: 2 }]);
});

test("a removed recording leaves a mark, and its row and files go away", () => {
  const place = profile(), first = place.open();
  place.save(first.tables, first.library, library());
  const { tables, library: saved } = place.open(), owned = saved.records.filter(record => { const value = record.value as { mediaId?: string; targetId?: string }; return record.id === online || record.id === `s-${feedDigest(url)}` || value.mediaId === online || value.targetId === online; }).map(record => record.id);
  let next = without(saved, ...owned);
  next = change(change(change(next, list, { mediaIds: [] }), "pl-2", { mediaIds: [local] }), feed, { feed: { subscription: { enabled: true, intervalHours: 24, autoDownload: "audio", quality: 720 }, playlistId: list, items: [] } });
  place.save(tables, saved, next);
  expect(place.sql.all("SELECT ext FROM media")).toEqual([{ ext: "gita_2_13-48213344" }]);
  for (const table of ["bookmark", "note", "chapter", "description", "listening", "effect_chain"]) expect(place.sql.all(`SELECT * FROM ${table}`)).toEqual([]);
  expect(place.files.size).toBe(0);
  expect(tables.removedIds().map(item => item.id)).toEqual([online, `s-${feedDigest(url)}`]);
});

test("a listening span that grows adds only its new part", () => {
  const place = profile(), first = place.open();
  place.save(first.tables, first.library, without(library(), "h-2-1"));
  const { tables, library: saved } = place.open(), heat = () => [...place.sql.all<{ heat: Uint8Array }>("SELECT heat FROM listening")[0].heat];
  const span = (to: number): Library => ({ ...saved, records: [...saved.records, { id: "h-new", kind: "history", updatedAt: time, value: { mediaId: online, startedAt: time, endedAt: time + to * 1000, from: 0, to } }] });
  place.save(tables, saved, span(30));
  place.save(tables, span(30), span(37));
  place.save(tables, span(37), span(60));
  expect(heat()).toEqual([1, 1, 1, 1]);
});

test("a failed save changes neither the tables nor the later saves", () => {
  const place = profile(), first = place.open();
  place.save(first.tables, first.library, library());
  const { tables, library: saved } = place.open(), twin: LibraryRecord = { id: fileMediaId(9), kind: "media", updatedAt: time, value: { title: "Twin", mediaType: "audio", file: { name: "GITA_2_13.mp3", size: 48213344, lastModified: 5 }, sourceId: null } };
  expect(() => tables.save(saved, { ...saved, records: [...saved.records, twin] })).toThrow("identity");
  place.save(tables, saved, change(saved, online, { title: "После ошибки" }));
  expect(place.sql.all("SELECT title FROM media ORDER BY id")).toEqual([{ title: "Гита 2.13" }, { title: "После ошибки" }]);
});

test("a new file recording keeps the number of its ID as its row", () => {
  const place = profile(), { tables, library: saved } = place.open();
  const record: LibraryRecord = { id: fileMediaId(tables.lastMediaRow() + 1), kind: "media", updatedAt: time, value: { title: "a", mediaType: "audio", file: { name: "a.mp3", size: 5, lastModified: 1 }, sourceId: null } };
  place.save(tables, saved, { ...saved, records: [...saved.records, record] });
  expect(tables.mediaRow(record.id)).toBe(1);
  expect(place.open().library.records.at(-1)!.id).toBe(record.id);
  expect(place.sql.all("SELECT ext, changed FROM media")).toEqual([{ ext: "a-5", changed: seconds }]);
});

test("times are whole seconds before they are saved", () => {
  expect(tableRecord({ id: "b", kind: "bookmark", updatedAt: 0, value: { mediaId: local, time: 12.7, label: "" } }).value).toMatchObject({ time: Math.floor(12.7) });
});

test("an A-B segment is saved, moved in place, opened again and removed with a mark", () => {
  const device = profile(), { tables, library: empty } = device.open(), withMedia = { ...empty, records: [...empty.records, { id: local, kind: "media", updatedAt: time, value: { title: "Book", mediaType: "audio", file: { name: "book.audio", size: 100, lastModified: 0 }, sourceId: null, duration: 600 } } as LibraryRecord] };
  device.save(tables, empty, withMedia);
  const segment: LibraryRecord = { id: "ab-new", kind: "segment", updatedAt: time, value: { mediaId: local, start: 12.34, end: 20, label: "" } };
  const first = { ...withMedia, records: [...withMedia.records, segment] };
  device.save(tables, withMedia, first);
  expect(device.sql.all("SELECT start, stop, label, added FROM segment")).toEqual([{ start: 123, stop: 200, label: "", added: seconds }]);
  const moved = { ...first, records: first.records.map(record => record.id === "ab-new" ? { ...record, updatedAt: time + 5000, value: { mediaId: local, start: 15, end: 20, label: "Chorus" } } as LibraryRecord : record) };
  device.save(tables, first, moved);
  expect(device.sql.all("SELECT start, stop, label, added FROM segment")).toEqual([{ start: 150, stop: 200, label: "Chorus", added: seconds }]);
  const opened = device.open(), saved = opened.library.records.filter(record => record.kind === "segment");
  expect(saved).toEqual([{ id: `ab-1-${seconds.toString(36)}`, kind: "segment", updatedAt: time + 5000, value: { mediaId: local, start: 15, end: 20, label: "Chorus" } }]);
  expect(tableRecord(segment)).toEqual({ ...segment, value: { ...segment.value, start: 12.3 } });
  opened.tables.save(opened.library, { ...opened.library, records: opened.library.records.filter(record => record.kind !== "segment") });
  expect(device.sql.all("SELECT count(*) AS count FROM segment")).toEqual([{ count: 0 }]);
  expect(device.sql.all("SELECT ext, what FROM deleted")).toEqual([{ ext: `book-100@${seconds}`, what: 7 }]);
});

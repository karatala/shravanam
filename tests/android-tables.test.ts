import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { expect, test } from "bun:test";
import { AndroidTables, type StoredRecords, type TableFiles, type TableFolder } from "../src/data/android-tables";
import { libraryChange } from "../src/data/android-change";
import { collectPlaybackSync, newAndroidRecords } from "../src/data/android-records";
import type { NativeFile, PlaybackFacts } from "../src/android-data";
import type { Sql, SqlValue } from "../src/data/db/schema";
import type { LibraryRecord } from "../src/data/model";
import { OpeningFacts } from "../src/data/opening-facts";

const hash = (text: string) => createHash("sha256").update(text).digest("hex"), settings = { speed: 1.25, backward: 15, forward: 30 };
const deviceId = `d${"a".repeat(32)}`, cover = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
/** `exec` runs the statements as the Android engine does (LibraryDatabase.Connection.exec): a statement ends with ";" and a new line, so a second statement on the same line is not run. */
function connection(database: Database): Sql { return { exec: text => { for (const part of text.split(/;\s*\n/)) if (part.trim()) database.prepare(part).run(); }, run: (text, ...values) => { database.query(text).run(...values as SqlValue[]); }, all: <Row>(text: string, ...values: SqlValue[]) => database.query(text).all(...values) as Row[] }; }
function memoryFiles() {
  const saved = new Map<string, Uint8Array | string>(), path = (folder: TableFolder, name: string) => `${folder}/${name}`;
  const files: TableFiles = { list: folder => [...saved.keys()].filter(key => key.startsWith(`${folder}/`)).map(key => key.slice(folder.length + 1)), bytes: (folder, name) => saved.get(path(folder, name)) as Uint8Array, text: (folder, name) => String(saved.get(path(folder, name))), write: (folder, name, data) => { saved.set(path(folder, name), data); }, remove: (folder, name) => { saved.delete(path(folder, name)); } };
  return { saved, files };
}
const youtube: NativeFile = { id: "1".repeat(64), name: "Video", kind: "video", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", position: 61, duration: 600, completed: false };
const local: NativeFile = { id: "2".repeat(64), name: "Book.mp3", kind: "audio", file: { name: "Book.mp3", size: 1000, lastModified: 5 }, position: 30.5, duration: 300, completed: false };
const bookmark = { file: local, marker: { id: "marker-1", kind: "bookmark" as const, time: 12, createdAt: 1700000000000 } };
const facts = (files: NativeFile[]): PlaybackFacts => ({ currentId: files[0]?.id ?? null, files, history: [], settings, bookmarks: [bookmark] as PlaybackFacts["bookmarks"] });
function oldLibrary() {
  const store: StoredRecords = newAndroidRecords(deviceId);
  collectPlaybackSync(store, facts([youtube, local]), 1700000001000, hash);
  store.library.records.push({ id: "i-cover", kind: "image", updatedAt: 1, value: { targetId: store.bindings[youtube.id].mediaId, role: "cover", dataUrl: cover } }, { id: "n-1", kind: "note", updatedAt: 1700000000000, value: { targetId: store.bindings[local.id].mediaId, text: "A note", time: 12 } });
  return store;
}
function device() {
  const database = new Database(":memory:"), { saved, files } = memoryFiles(), sql = connection(database);
  return { database, sql, saved, files, tables: new AndroidTables(sql, files, hash) };
}
const kinds = (store: StoredRecords, kind: LibraryRecord["kind"]) => store.library.records.filter(record => record.kind === kind);

test("The old library moves into the tables and opens again with the same data", () => {
  const phone = device(), converted = phone.tables.convert(JSON.stringify(oldLibrary()), { sleeps: { [local.id]: [100] }, tapeRates: { [local.id]: 95 } }, settings), store = JSON.parse(converted.store) as StoredRecords;
  expect(converted.skipped).toBe(0);
  expect(kinds(store, "media").map(record => record.kind === "media" && record.value.title).sort()).toEqual(["Book.mp3", "Video"]);
  expect(kinds(store, "note")).toHaveLength(1);
  expect(phone.saved.has("covers/yt-dQw4w9WgXcQ.png")).toBe(true);
  expect(Object.keys(store.bindings).sort()).toEqual([youtube.id, local.id]);
  const position = store.library.records.find(record => record.id === store.bindings[local.id].progressId);
  expect(position?.kind === "progress" && position.value.position).toBe(30.5);
  const opened = JSON.parse(new AndroidTables(phone.sql, phone.files, hash).open(converted, deviceId, settings)) as StoredRecords;
  expect(opened.library.records).toEqual(store.library.records);
  expect(opened.bindings).toEqual(store.bindings);
});

test("A bookmark of the player is taken one time, also after a restart and after its removal", () => {
  const phone = device(), store = JSON.parse(phone.tables.convert(JSON.stringify(oldLibrary()), { sleeps: {}, tapeRates: {} }, settings).store) as StoredRecords;
  collectPlaybackSync(store, facts([youtube, local]), 1700000002000, hash);
  expect(kinds(store, "bookmark")).toHaveLength(1);
  store.library.records = store.library.records.filter(record => record.kind !== "bookmark");
  const saved = phone.tables.save(JSON.stringify(store)), opened = JSON.parse(new AndroidTables(phone.sql, phone.files, hash).open(saved, deviceId, settings)) as StoredRecords;
  collectPlaybackSync(opened, facts([youtube, local]), 1700000003000, hash);
  expect(kinds(opened, "bookmark")).toHaveLength(0);
});

test("A saved change gives the same tables as the complete text", () => {
  const full = device(), small = device(), old = JSON.stringify(oldLibrary()), before = JSON.parse(full.tables.convert(old, { sleeps: {}, tapeRates: {} }, settings).store) as StoredRecords;
  small.tables.convert(old, { sleeps: {}, tapeRates: {} }, settings); small.tables.rest();
  const mediaId = before.bindings[local.id].mediaId, dump = (phone: ReturnType<typeof device>) => ["bookmark", "note", "media", "listening", "recent", "deleted"].map(table => phone.database.query(`SELECT * FROM ${table}`).all().map(row => JSON.stringify(row)).sort());
  const step = (from: StoredRecords, change: (next: StoredRecords) => void) => {
    const next = structuredClone(from); change(next);
    const difference = libraryChange(from, next)!, state = full.tables.save(JSON.stringify(next)).state;
    expect(small.tables.saveChange(JSON.stringify(difference)).state).toBe(state); expect(dump(small)).toEqual(dump(full));
    return { next, difference };
  };
  const added = step(before, next => next.library.records.push({ id: "r-1", kind: "bookmark", updatedAt: 1700000005000, value: { mediaId, time: 77, label: "Mine" } }));
  expect(added.difference.records.map(record => record.id)).toEqual(["r-1"]); expect(JSON.stringify(added.difference)).not.toContain("base64");
  const renamed = step(added.next, next => { const record = next.library.records.find(item => item.id === "r-1")!; if (record.kind === "bookmark") record.value.label = "Renamed"; const position = kinds(next, "progress")[0]; if (position.kind === "progress") position.value.position += 5; });
  const removed = step(renamed.next, next => { next.library.records = next.library.records.filter(record => record.id !== "r-1"); });
  expect(removed.difference.removed).toEqual(["r-1"]); expect(small.saved.has("covers/yt-dQw4w9WgXcQ.png")).toBe(true);
});

test("The notification gets the same short title and playlist as the Player", () => {
  const phone = device(), store = oldLibrary(), media = kinds(store, "media").find(record => record.id === store.bindings[youtube.id].mediaId)!;
  if (media.kind === "media") media.value.title = "Evening talks - Part 1";
  store.library.records.push({ id: "p-1", kind: "playlist", updatedAt: 1700000000000, value: { title: "Evening talks", mediaIds: [media.id] } });
  phone.tables.convert(JSON.stringify(store), { sleeps: {}, tapeRates: {} }, settings); phone.tables.rest();
  expect(phone.tables.shownTitle(youtube.id)).toEqual({ title: "Part 1", album: "Evening talks" });
  expect(phone.tables.shownTitle("unknown", youtube.url)).toEqual({ title: "Part 1", album: "Evening talks" });
  expect(phone.tables.shownTitle(local.id)).toEqual({ title: "Book.mp3", album: "" }); expect(phone.tables.shownTitle("unknown")).toBeNull();
});

test("A change of a recording is saved with the complete text", () => {
  const before = oldLibrary(), next = structuredClone(before), media = kinds(next, "media")[0];
  if (media.kind === "media") media.value.title = "Renamed";
  expect(libraryChange(before, next)).toBeNull(); expect(libraryChange(before, structuredClone(before))).toMatchObject({ records: [], removed: [] });
  next.library.records = [...before.library.records, before.library.records[0]]; expect(libraryChange(before, next)).toBeNull();
});

test("A recording that the person removed for all time does not return from the list of opened files", () => {
  const phone = device(), store = JSON.parse(phone.tables.convert(JSON.stringify(oldLibrary()), { sleeps: {}, tapeRates: {} }, settings).store) as StoredRecords, { mediaId } = store.bindings[local.id];
  store.library.records = store.library.records.filter(record => record.id !== mediaId && !("mediaId" in record.value && record.value.mediaId === mediaId) && !("targetId" in record.value && record.value.targetId === mediaId));
  const saved = phone.tables.save(JSON.stringify(store)), opened = JSON.parse(new AndroidTables(phone.sql, phone.files, hash).open(saved, deviceId, settings)) as StoredRecords;
  collectPlaybackSync(opened, facts([youtube, local]), 1700000003000, hash);
  expect(kinds(opened, "media")).toHaveLength(1);
});

test("Contents of covers and subtitles stay in their files between the saves, and the complete text is the same", () => {
  const phone = device(), first = oldLibrary(), { mediaId } = first.bindings[youtube.id], srt = "1\n00:00:01,000 --> 00:00:02,000\nHello\n\n", record = (store: StoredRecords, kind: "text" | "image") => kinds(store, kind)[0];
  first.library.records.push({ id: "yt-sub", kind: "text", updatedAt: 1700000000000, value: { targetId: mediaId, role: "subtitle", language: "en", original: srt, edited: srt.replace("Hello", "Hi"), cues: [] } });
  first.previous = { library: { schemaVersion: 1, records: [] }, replacedAt: 5 } as unknown as StoredRecords["previous"];
  let previous = "null";
  const tables = new AndroidTables(phone.sql, phone.files, hash, () => previous), converted = tables.convert(JSON.stringify(first), { sleeps: {}, tapeRates: {} }, settings);
  previous = converted.previous!; tables.rest();
  const held = JSON.stringify((tables as unknown as { library: unknown }).library);
  expect(held).not.toContain("base64"); expect(held).not.toContain("Hello");
  expect(tables.cover(youtube.id)).toBe(cover); expect(tables.cover("unknown", youtube.url)).toBe(cover); expect(tables.cover(local.id)).toBeNull();
  expect(tables.captions(youtube.id).library.records.filter(item => item.kind === "text")).toEqual([record(JSON.parse(converted.store), "text")]);
  expect(tables.playable().sort()).toEqual(Object.values(first.bindings).map(() => expect.any(String)));

  // A save of the same state writes no file. A changed text replaces only its own file.
  const written: string[] = [], write = phone.files.write; phone.files.write = (folder, name, data) => { written.push(name); write(folder, name, data); };
  tables.save(converted.store); tables.rest(); expect(written).toEqual([]);
  const changed = JSON.parse(converted.store) as StoredRecords, text = record(changed, "text"); if (text.kind !== "text") throw new Error("No subtitle");
  // The file of a subtitle keeps no empty lines at the end.
  text.value.edited = text.value.edited!.replace("Hi", "Bye"); text.value.cues[0].text = "Bye";
  tables.save(JSON.stringify(changed)); tables.rest();
  expect(written.some(name => name.endsWith(".edited.srt"))).toBe(true); expect(written.some(name => name.endsWith(".png"))).toBe(false);
  expect(tables.captions(youtube.id).library.records.filter(item => item.kind === "text")).toEqual([text]);
  changed.library.records = changed.library.records.filter(item => item.kind !== "image");
  tables.save(JSON.stringify(changed)); tables.rest();
  expect(phone.saved.has("covers/yt-dQw4w9WgXcQ.png")).toBe(false); expect(tables.cover(youtube.id)).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
});

test("The next opening uses the lines and the check of the last one, and reads a changed text again", () => {
  const phone = device(), first = oldLibrary(), srt = "1\n00:00:01,000 --> 00:00:02,000\nHello\n", name = "subs/yt-dQw4w9WgXcQ.en.yt.srt";
  first.library.records.push({ id: "yt-sub", kind: "text", updatedAt: 1700000000000, value: { targetId: first.bindings[youtube.id].mediaId, role: "subtitle", language: "en", original: srt, edited: null, cues: [] } });
  first.previous = { createdAt: 5, library: { schemaVersion: 1, records: [] } };
  const converted = phone.tables.convert(JSON.stringify(first), { sleeps: {}, tapeRates: {} }, settings), file = [...phone.saved.keys()].find(key => key.startsWith("subs/"))!;
  const open = (facts: OpeningFacts, previous = converted.previous) => JSON.parse(new AndroidTables(phone.sql, phone.files, hash).open({ state: converted.state, previous }, deviceId, settings, facts)) as StoredRecords;
  const complete = new OpeningFacts(null, hash), plain = open(complete), saved = complete.changed()!;
  const again = new OpeningFacts(saved, hash); expect(open(again)).toEqual(plain); expect(again.changed()).toBeNull();
  // Marked lines show that the saved ones are used.
  const marked = new OpeningFacts(saved.replace("Hello", "Saved"), hash), text = (store: StoredRecords) => { const record = kinds(store, "text")[0]; return record.kind === "text" ? record.value.cues[0].text : ""; };
  expect(text(open(marked))).toBe("Saved");
  phone.saved.set(file, srt.replace("Hello", "Changed")); const changed = new OpeningFacts(saved, hash); expect(text(open(changed))).toBe("Changed"); expect(changed.changed()).not.toBeNull();
  const damaged = new OpeningFacts(saved, hash); expect(open(damaged, JSON.stringify({ createdAt: 5, library: { schemaVersion: 1, records: [{}] } })).previous).toBeNull(); expect(JSON.parse(damaged.changed()!).previous).toBe("");
  expect(text(open(new OpeningFacts("damaged", hash)))).toBe("Changed");
});

test("A new position of another device goes to the player, and the files of this device stay", () => {
  const phone = device(), computer = device(), converted = phone.tables.convert(JSON.stringify(oldLibrary()), { sleeps: {}, tapeRates: {} }, settings);
  phone.tables.saveFiles([{ key: "x", url: youtube.url, title: "Video", kind: "downloaded", video: true, quality: 720, status: "ready", path: "downloads/a.mp4", size: 5000, used: 1 }]);
  computer.tables.open(null, deviceId, settings);
  const copy = (from: ReturnType<typeof device>) => { from.sql.exec("ATTACH ':memory:' AS snapshot"); from.tables.snapshot(); const bytes = from.database.serialize("snapshot"); from.sql.exec("DETACH snapshot"); return connection(Database.deserialize(bytes)); };
  const joined = computer.tables.merge([{ device: "phone", open: () => copy(phone), close() {} }], null, settings);
  expect(joined.changed).toBe(true);
  computer.sql.run("UPDATE media SET pos = 1200, changed = changed + 100 WHERE ext = ?", "dQw4w9WgXcQ");
  const result = phone.tables.merge([{ device: "computer", open: () => copy(computer), close() {} }, { device: "damaged", open: () => connection(new Database(":memory:")), close() {} }], youtube.id, settings, "r5");
  expect(result.failed).toEqual([{ device: "damaged", version: false }]);
  const store = JSON.parse(result.store!) as StoredRecords;
  expect(store.pending).toEqual({ positions: { [youtube.id]: { position: 120, duration: 600, completed: false } }, expectedRevision: "r5" });
  expect(phone.tables.mediaFiles().find(item => item.name === "yt-dQw4w9WgXcQ")?.files).toEqual([{ path: "downloads/a.mp4", size: 5000, video: true }]);
  expect(phone.tables.merge([{ device: "computer", open: () => copy(computer), close() {} }], null, settings).changed).toBe(false);
  expect(converted.store.length).toBeGreaterThan(0);
});

test("Covers and subtitles of another device are checked before they are taken", () => {
  const phone = device();
  phone.tables.convert(JSON.stringify(oldLibrary()), { sleeps: {}, tapeRates: {} }, settings);
  phone.saved.set("incoming-subs/yt-dQw4w9WgXcQ.en.yt.srt", "1\n00:00:01,000 --> 00:00:02,000\nHello\n");
  const result = phone.tables.accept([{ folder: "subs", name: "yt-dQw4w9WgXcQ.en.yt.srt" }], [], settings);
  expect(result.accepted).toEqual([{ folder: "subs", name: "yt-dQw4w9WgXcQ.en.yt.srt" }]);
  expect(kinds(JSON.parse(result.store!) as StoredRecords, "text")).toHaveLength(1);
  const moved = phone.tables.accept([], [{ folder: "subs", name: "yt-dQw4w9WgXcQ.en.yt.srt", to: "yt-dQw4w9WgXcQ.de.yt.srt" }], settings);
  expect([...phone.saved.keys()].filter(name => name.startsWith("subs/"))).toEqual(["subs/yt-dQw4w9WgXcQ.de.yt.srt"]);
  expect(kinds(JSON.parse(moved.store!) as StoredRecords, "text")).toHaveLength(1);
  expect(kinds(JSON.parse(phone.tables.accept([], [{ folder: "subs", name: "yt-dQw4w9WgXcQ.de.yt.srt", to: null }], settings).store!) as StoredRecords, "text")).toHaveLength(0);
});

test("A new list stays the same list when an exchange or a check of an archive changes nothing", () => {
  for (const step of ["merge", "check"] as const) {
    const phone = device(), store = JSON.parse(phone.tables.convert(JSON.stringify(oldLibrary()), { sleeps: {}, tapeRates: {} }, settings).store) as StoredRecords;
    store.library.records.push({ id: `r-${"1".repeat(32)}`, kind: "playlist", updatedAt: 1700000004000, value: { title: "Evening", mediaIds: [store.bindings[local.id].mediaId] } });
    phone.tables.save(JSON.stringify(store));
    const lists = () => phone.sql.all("SELECT id, title, changed FROM playlist"), before = lists();
    if (step === "merge") expect(phone.tables.merge([], null, settings).store).toBeNull(); else phone.tables.importLibrary({ schemaVersion: 1, records: [] }, "saved", settings, true);
    store.library.records.push({ id: "n-2", kind: "note", updatedAt: 1700000005000, value: { targetId: store.bindings[local.id].mediaId, text: "Later", time: 20 } });
    phone.tables.save(JSON.stringify(store));
    expect(lists()).toEqual(before);
    expect(phone.sql.all("SELECT * FROM deleted")).toEqual([]);
  }
});
test("An archive of another device does not mix file recordings that have the same number", () => {
  const phone = device(), computer = device(), other: NativeFile = { ...local, id: "3".repeat(64), name: "Other.mp3", file: { name: "Other.mp3", size: 2000, lastModified: 6 }, position: 77 };
  const phoneStore: StoredRecords = newAndroidRecords(deviceId), otherStore: StoredRecords = newAndroidRecords(deviceId);
  collectPlaybackSync(phoneStore, { ...facts([local]), bookmarks: [] }, 1700000001000, hash); collectPlaybackSync(otherStore, { ...facts([other]), bookmarks: [] }, 1700000001000, hash);
  const mine = JSON.parse(phone.tables.convert(JSON.stringify(phoneStore), { sleeps: {}, tapeRates: {} }, settings).store) as StoredRecords, archive = JSON.parse(computer.tables.convert(JSON.stringify(otherStore), { sleeps: {}, tapeRates: {} }, { ...settings, speed: 2 }).store) as StoredRecords;
  expect(archive.bindings[other.id].mediaId).toBe(mine.bindings[local.id].mediaId);
  expect(phone.tables.importLibrary(archive.library, "incoming", settings, true).store).toBeNull();
  expect(phone.sql.all("SELECT id FROM media")).toHaveLength(1);
  const result = phone.tables.importLibrary(archive.library, "incoming", settings, false, "r7"), store = JSON.parse(result.store!) as StoredRecords;
  expect(kinds(store, "media").map(record => record.kind === "media" && record.value.title).sort()).toEqual(["Book.mp3", "Other.mp3"]);
  const position = store.library.records.find(record => record.id === store.bindings[local.id].progressId);
  expect(position?.kind === "progress" && position.value.position).toBe(30.5);
  expect(store.pending).toEqual({ positions: {}, settings: { ...settings, speed: 2 }, expectedRevision: "r7" });
  expect(JSON.parse(result.previous!).library.records).toHaveLength(mine.library.records.length);
  expect(phone.tables.importLibrary(archive.library, "saved", { ...settings, speed: 2 }).store).toBeNull();
});

test("after the move a recording without a real change gets back the time of the moved library, a changed one keeps its time", () => {
  const phone = device(), text = JSON.stringify(oldLibrary());
  phone.tables.convert(text, { sleeps: {}, tapeRates: {} }, settings);
  const times = () => Object.fromEntries(phone.sql.all<{ title: string; changed: number }>("SELECT title, changed FROM media").map(row => [row.title, row.changed]));
  const moved = times();
  // An earlier version gave both recordings the time of the first collect; the person really moved the position of the book only.
  phone.sql.run("UPDATE media SET changed = changed + 500000");
  phone.sql.run("UPDATE media SET pos = pos + 100 WHERE title = 'Book.mp3'");
  expect(phone.tables.restoreMovedTimes(text)).toBe(1);
  expect(times()).toEqual({ Video: moved.Video, "Book.mp3": moved["Book.mp3"] + 500000 });
  expect(phone.sql.all<{ count: number }>("SELECT count(*) AS count FROM media WHERE changed > 0")[0].count).toBe(2);
  expect(phone.tables.restoreMovedTimes(text)).toBe(0);
});
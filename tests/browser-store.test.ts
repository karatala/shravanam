import { afterAll, beforeEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFile } from "node:fs/promises";
import wasmFile from "@sqlite.org/sqlite-wasm/sqlite3.wasm" with { type: "file" };
import { defaultAudioEffects } from "../src/audio-effects";
import { loadBrowserSqlite } from "../src/data/browser-database";
import { connectBrowserLibrary } from "../src/data/browser-store";
import type { FileIdentity, Library, LibraryRecord } from "../src/data/model";
import { trashTargets } from "../src/recording-trash";
import { memoryIndexedDb, memoryLocalStorage } from "./browser-storage";

const names = ["indexedDB", "localStorage"], originals = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name)), sqlite = loadBrowserSqlite(async () => await readFile(wasmFile));
let memory: ReturnType<typeof memoryIndexedDb>, local: Record<string, string>;
beforeEach(() => {
  memory = memoryIndexedDb(); local = {};
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: memory.indexedDB });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: memoryLocalStorage(local) });
});
afterAll(() => { names.forEach((name, idx) => { if (originals[idx]) Object.defineProperty(globalThis, name, originals[idx]!); else delete (globalThis as Record<string, unknown>)[name]; }); });

const tab = () => connectBrowserLibrary(() => sqlite), cover = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
const book: FileIdentity = { name: "Book.mp3", size: 1000, lastModified: 5 }, talk: FileIdentity = { name: "Talk.mp3", size: 2000, lastModified: 6 };
const titles = (library: Library) => library.records.flatMap(record => record.kind === "media" ? [record.value.title] : []).sort();
const kinds = (library: Library, kind: LibraryRecord["kind"]) => library.records.filter(record => record.kind === kind);
const savedFiles = () => memory.rows("shravanam", "files") as Map<string, { data: Uint8Array | string; time: number }>;

/** The IndexedDB library that earlier versions made. */
async function earlierLibrary() {
  const db = await new Promise<any>(resolve => { const request = memory.indexedDB.open("shravanam-library"); request.onupgradeneeded = () => { request.result.createObjectStore("records", { keyPath: "key" }); for (const name of ["meta", "bindings", "recovery"]) request.result.createObjectStore(name); }; request.onsuccess = () => resolve(request.result); });
  const tx = db.transaction(["records", "meta", "bindings", "recovery"], "readwrite"), prefix = "b" + "1".repeat(32);
  const records: LibraryRecord[] = [
    { id: "playback-settings", kind: "settings", updatedAt: 1, value: { speed: 1.5, backward: 10, forward: 20 } },
    { id: `${prefix}-1`, kind: "media", updatedAt: 1700000000000, value: { title: "My book", mediaType: "audio", file: book, sourceId: null } },
    { id: `${prefix}-2`, kind: "progress", updatedAt: 1700000000000, value: { mediaId: `${prefix}-1`, position: 61, duration: 600, completed: false } },
    { id: `${prefix}-3`, kind: "bookmark", updatedAt: 1700000000000, value: { mediaId: `${prefix}-1`, time: 12, label: "Here" } },
    { id: `${prefix}-4`, kind: "note", updatedAt: 1700000000000, value: { targetId: `${prefix}-1`, text: "A note", time: 12 } },
    { id: `${prefix}-5`, kind: "image", updatedAt: 1700000000000, value: { targetId: `${prefix}-1`, role: "cover", dataUrl: cover } },
  ];
  for (const record of records) tx.objectStore("records").add({ record });
  tx.objectStore("bindings").put({ mediaId: `${prefix}-1`, progressId: `${prefix}-2` }, JSON.stringify([book.name, book.size, book.lastModified]));
  tx.objectStore("meta").put({ prefix, counter: 5, generation: 3, skippedLegacy: 1 }, "identity");
  tx.objectStore("meta").put([{ id: `${prefix}-1`, file: book, kind: "audio", handle: { marker: "handle" } }], "recent");
  tx.objectStore("meta").put(95, `tape-rate.${prefix}-1`);
  await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); });
}

test("the database module is the file that the application gives, not another copy", async () => {
  await expect(loadBrowserSqlite(async () => new Uint8Array([1, 2, 3]))).rejects.toThrow();
  const { compile, instantiate } = WebAssembly, used: unknown[] = [], started: unknown[] = [];
  try {
    WebAssembly.compile = async bytes => { const module = await compile(bytes); used.push(module); return module; };
    WebAssembly.instantiate = (async (source: WebAssembly.Module, imports: WebAssembly.Imports) => { started.push(source); return instantiate(source, imports); }) as typeof instantiate;
    (await loadBrowserSqlite(async () => await readFile(wasmFile))).open(null).close();
  } finally { WebAssembly.compile = compile; WebAssembly.instantiate = instantiate; }
  expect(started.some(module => used.includes(module))).toBe(true);
});

test("the earlier library moves one time with its positions, texts, cover, tape speed and file access", async () => {
  await earlierLibrary();
  const before = structuredClone([...memory.rows("shravanam-library", "records")]), library = await tab(), snapshot = await library.snapshot();
  expect(titles(snapshot)).toEqual(["My book"]);
  expect(kinds(snapshot, "bookmark").map(record => record.value)).toMatchObject([{ time: 12, label: "Here" }]);
  // Since 2026-12-28 a recording has one note; a note with a time gets its time as the first line (memo.ts).
  expect(kinds(snapshot, "note").map(record => (record.value as { text: string }).text.split("\n").at(-1))).toEqual(["A note"]);
  expect(kinds(snapshot, "image").map(record => record.value)).toMatchObject([{ dataUrl: cover }]);
  const { settings, generation } = await library.playbackDefaults();
  expect(settings).toEqual({ speed: 1.5, backward: 10, forward: 20 });
  const binding = await library.openMedia(book, "audio", generation);
  expect(await library.position(binding)).toBe(61);
  expect(await library.tapeRate(binding)).toBe(95);
  expect(await library.audioEffects(binding)).toBeUndefined();
  expect(await library.recentFiles()).toEqual([{ id: binding.mediaId, file: book, kind: "audio", handle: { marker: "handle" } as never }]);
  expect(await library.migrationWarnings()).toBe(1);
  // The files have the same names and form as on the other devices, and the old data stays.
  expect([...savedFiles().keys()].filter(name => !name.startsWith("state/")).sort()).toEqual(["config.ini", expect.stringMatching(/^covers\/.+\.png$/), "shravanam.db"]);
  expect(String(savedFiles().get("config.ini")!.data)).toContain("Speed=1.5");
  expect(Database.deserialize(savedFiles().get("shravanam.db")!.data as Uint8Array).query("SELECT title FROM media").all()).toEqual([{ title: "My book" }]);
  expect([...memory.rows("shravanam-library", "records")]).toEqual(before);
  await library.setRecordingTrashed(binding.mediaId, true);
  await library.purgeRecordings(trashTargets(await library.snapshot()));
  expect(titles(await (await tab()).snapshot())).toEqual([]);
});

test("the first browser version kept positions in localStorage", async () => {
  Object.assign(local, { "shravanam.playback.settings": JSON.stringify({ speed: 2, backward: 5, forward: 60 }), [`shravanam.position.${JSON.stringify([book.name, book.size, book.lastModified])}`]: "42", "shravanam.position.damaged": "1" });
  const kept = { ...local }, library = await tab(), { settings, generation } = await library.playbackDefaults();
  expect(settings).toEqual({ speed: 2, backward: 5, forward: 60 });
  expect(await library.position(await library.openMedia(book, "audio", generation))).toBe(42);
  expect(await library.migrationWarnings()).toBe(1);
  expect(local).toEqual(kept);
  expect(memory.names()).toEqual(["shravanam"]);
});

test("a position is saved without the whole database, and it survives a restart and the next change", async () => {
  const library = await tab(), binding = await library.openMedia(book, "audio", 0);
  memory.log.length = 0;
  await library.saveProgress(binding, 30, 600, false);
  await library.saveProgress(binding, 30, 600, false);
  expect(memory.log.map(({ store, key }) => `${store}/${key}`)).toEqual(["meta/positions"]);
  const restarted = await tab();
  expect(await restarted.position(binding)).toBe(30);
  await restarted.setRecordingState(binding.mediaId, { listened: true });
  expect(Object.keys(memory.rows("shravanam", "meta").get("positions") as object)).toEqual([]);
  expect(await (await tab()).position(binding)).toBe(30);
  await library.saveProgress(binding, 600, 600, true);
  expect([await library.position(binding), await library.position(binding, true)]).toEqual([0, 600]);
});

test("two tabs work with one library, and a failed write changes nothing", async () => {
  const first = await tab(), second = await tab(), mine = await first.openMedia(book, "audio", 0), other = await second.openMedia(talk, "audio", 0);
  expect(other.mediaId).not.toBe(mine.mediaId);
  await first.saveProgress(mine, 10, 100, false); await second.saveProgress(other, 20, 200, false);
  await Promise.all([first.setRecordingTrashed(mine.mediaId, true), second.saveSettings({ speed: 1.25, backward: 15, forward: 30 }, 0)]);
  for (const library of [first, second, await tab()]) {
    expect(titles(await library.snapshot())).toEqual(["Book.mp3", "Talk.mp3"]);
    expect([await library.position(mine), await library.position(other), (await library.playbackDefaults()).settings.speed]).toEqual([10, 20, 1.25]);
    expect(kinds(await library.snapshot(), "recording-state")).toHaveLength(1);
  }
  const before = structuredClone([...savedFiles()]);
  memory.state.failNextWrite = true;
  await expect(first.setRecordingTrashed(other.mediaId, true)).rejects.toThrow("QuotaExceededError");
  expect([...savedFiles()]).toEqual(before);
  expect(kinds(await first.snapshot(), "recording-state")).toHaveLength(1);
});

test("a removed recording does not give its number to another file, and an old binding is refused", async () => {
  const library = await tab(), binding = await library.openMedia(book, "audio", 0);
  await library.setRecordingTrashed(binding.mediaId, true);
  await library.purgeRecordings(trashTargets(await library.snapshot()));
  expect((await library.openMedia(talk, "audio", 0)).mediaId).not.toBe(binding.mediaId);
  await expect(library.saveProgress(binding, 5, 10, false)).rejects.toMatchObject({ code: "changed" });
  expect(titles(await library.snapshot())).toEqual(["Talk.mp3"]);
});

test("an archive of another device adds its recordings under new numbers and can be taken back", async () => {
  const library = await tab(), mine = await library.openMedia(book, "audio", 0);
  await library.saveProgress(mine, 10, 100, false);
  // The other device has the same number for another file.
  const incoming: Library = { schemaVersion: 1, records: [
    { id: "playback-settings", kind: "settings", updatedAt: 5, value: { speed: 2, backward: 15, forward: 30 } },
    { id: mine.mediaId, kind: "media", updatedAt: 1700000000000, value: { title: "Talk", mediaType: "audio", file: talk, sourceId: null } },
    { id: "n-9", kind: "note", updatedAt: 1700000000000, value: { targetId: mine.mediaId, text: "From the phone", time: 3 } },
  ] };
  expect(await library.previewImport(incoming)).toMatchObject({ added: 2, conflicts: 0 });
  expect(titles(await library.snapshot())).toEqual(["Book.mp3"]);
  expect(await library.importLibrary(incoming, true)).toBe(true);
  expect(titles(await library.snapshot())).toEqual(["Book.mp3", "Talk"]);
  const next = await library.playbackDefaults();
  expect(next).toEqual({ settings: { speed: 2, backward: 15, forward: 30 }, trashDays: 0, generation: 1 });
  expect(await library.position(await library.openMedia(book, "audio", 1))).toBe(10);
  expect(await library.importLibrary(incoming, false)).toBe(false);
  const { canonical } = await import("../src/data/model");
  await library.restorePrevious(canonical(await library.recovery()));
  expect(titles(await (await tab()).snapshot())).toEqual(["Book.mp3"]);
  expect((await library.playbackDefaults()).settings.speed).toBe(1);
});

test("effects, tape speed and a file with another date stay with the recording", async () => {
  const library = await tab(), binding = await library.openMedia(book, "audio", 0), effects = { ...structuredClone(defaultAudioEffects), equalizer: { enabled: true, low: 2, mid: 0, high: 0 } };
  await library.saveAudioEffects(binding, effects);
  await library.saveTapeRate(binding, 97);
  const restarted = await tab();
  expect(await restarted.audioEffects(binding)).toEqual({ ...effects, tapeRate: 97 });
  expect((await restarted.openMedia({ ...book, lastModified: 99 }, "audio", 0)).mediaId).toBe(binding.mediaId);
  expect(titles(await restarted.snapshot())).toEqual(["Book.mp3"]);
});

test("a bad record of the earlier browser library is counted and does not stop the others", async () => {
  await earlierLibrary();
  const rows = memory.rows("shravanam-library", "records"), media = "b" + "1".repeat(32) + "-1";
  rows.set("bad-1", { record: { id: "x-1", kind: "bookmark", updatedAt: 1, value: { mediaId: media, time: "late", label: "" } } });
  rows.set("bad-2", {});
  rows.set("bad-3", { record: { id: "x-3", kind: "bookmark", updatedAt: 1, value: { mediaId: "m-absent", time: 5, label: "" } } });
  memory.rows("shravanam-library", "meta").set("recent", [null, { id: media, file: book, kind: "audio" }]);
  memory.rows("shravanam-library", "recovery").set("previous", { createdAt: 1, library: null });
  const before = structuredClone([...rows]), library = await tab(), snapshot = await library.snapshot();
  expect(titles(snapshot)).toEqual(["My book"]);
  expect(kinds(snapshot, "bookmark")).toHaveLength(1);
  // One old position was already counted by the earlier version.
  expect(await library.migrationWarnings()).toBe(4);
  expect(await library.recentFiles()).toHaveLength(1);
  expect((await library.playbackDefaults()).settings.speed).toBe(1.5);
  expect([...memory.rows("shravanam-library", "records")]).toEqual(before);
  expect(await (await tab()).migrationWarnings()).toBe(4);
});

test("an earlier browser library without a good record is an error, and the move works after a failed one", async () => {
  await earlierLibrary();
  const rows = () => memory.rows("shravanam-library", "records"), good = [...rows()];
  rows().clear(); rows().set("bad", { record: { id: "x", kind: "unknown" } });
  await expect(tab()).rejects.toMatchObject({ code: "format" });
  expect(savedFiles().size).toBe(0);
  expect([...rows().keys()]).toEqual(["bad"]);
  rows().clear(); for (const [key, value] of good) rows().set(key, value);
  memory.state.failNextWrite = true;
  await expect(tab()).rejects.toThrow("QuotaExceededError");
  expect(savedFiles().size).toBe(0);
  const library = await tab();
  expect(titles(await library.snapshot())).toEqual(["My book"]);
  expect(await library.migrationWarnings()).toBe(1);
});

test("other variants of the settings, a recording and its position are not announced, and the first ones are used", async () => {
  await earlierLibrary();
  const rows = memory.rows("shravanam-library", "records") as Map<string, { record: LibraryRecord }>;
  for (const { record } of [...rows.values()]) if (["settings", "media", "progress"].includes(record.kind)) rows.set(`second-${record.id}`, { record: { ...record, updatedAt: record.updatedAt + 5000, value: { ...record.value, ...(record.kind === "settings" ? { speed: 3 } : record.kind === "media" ? { title: "Other", file: { ...book, lastModified: 9 } } : { position: 5 }) } } as LibraryRecord });
  const library = await tab(), { settings, generation } = await library.playbackDefaults();
  expect(titles(await library.snapshot())).toEqual(["My book"]);
  expect(settings.speed).toBe(1.5);
  expect(await library.position(await library.openMedia(book, "audio", generation))).toBe(61);
  expect(await library.migrationWarnings()).toBe(1);
});

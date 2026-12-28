import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import wasmFile from "@sqlite.org/sqlite-wasm/sqlite3.wasm" with { type: "file" };
// @ts-expect-error The desktop host is checked by its own configuration.
import { createLibraryExchange } from "../desktop/library-exchange.js";
// @ts-expect-error The desktop host is checked by its own configuration.
import { createLibraryStore } from "../desktop/library-store.js";
// @ts-expect-error The desktop host is checked by its own configuration.
import { linkSource, openLibraryTables } from "../desktop/library-tables.js";
import { createBrowserExchange, type ExchangePlayer } from "../src/browser-exchange";
import { loadBrowserSqlite } from "../src/data/browser-database";
import { AndroidTables } from "../src/data/android-tables";
import { connectBrowserLibrary } from "../src/data/browser-store";
import type { FileIdentity, Library, LibraryRecord } from "../src/data/model";
import { trashTargets } from "../src/recording-trash";
import { isLimitProblem } from "../src/exchange-limits";
import { encryptChunkedBytes } from "@karatala/karatala-ts/encryption";
import { openKeyFileForDevice } from "../src/library-key";
import { memoryIndexedDb, memoryLocalStorage } from "./browser-storage";

const names = ["indexedDB", "localStorage"], originals = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name)), sqlite = loadBrowserSqlite(async () => await readFile(wasmFile));
const password = "four words for tests", url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", folders: string[] = [], stops: (() => Promise<unknown>)[] = [];
let local: Record<string, string>;
beforeEach(() => { local = {}; Object.defineProperty(globalThis, "localStorage", { configurable: true, value: memoryLocalStorage(local) }); });
afterEach(async () => { for (const stop of stops.splice(0)) await stop(); });
afterAll(async () => { names.forEach((name, idx) => { if (originals[idx]) Object.defineProperty(globalThis, name, originals[idx]!); else delete (globalThis as Record<string, unknown>)[name]; }); for (const path of folders) await rm(path, { recursive: true, force: true }); });
async function folder() { await mkdir(resolve("tmp"), { recursive: true }); const path = await mkdtemp(join(resolve("tmp"), "browser-exchange-")); folders.push(path); return path; }

/** The file access of a browser over a real folder, so that the desktop works with the same files. A writer changes the file only when it closes. */
const notFound = (error: unknown) => { throw (error as { code?: string }).code === "ENOENT" ? new DOMException("Not found", "NotFoundError") : error; };
function fileAccess(path: string): FileSystemFileHandle {
  return { kind: "file", name: basename(path), queryPermission: async () => "granted", requestPermission: async () => "granted",
    async getFile() { const info = await stat(path).catch(notFound); return new File([await readFile(path)], basename(path), { lastModified: Math.trunc(info!.mtimeMs) }); },
    async createWritable() { const parts: Uint8Array[] = []; return { async write(bytes: Uint8Array) { parts.push(bytes.slice()); }, async close() { await writeFile(`${path}.crswap`, Buffer.concat(parts)); await rename(`${path}.crswap`, path); }, async abort() {} }; },
  } as unknown as FileSystemFileHandle;
}
function directoryAccess(path: string): FileSystemDirectoryHandle {
  return { kind: "directory", name: basename(path),
    async getDirectoryHandle(name: string, { create = false } = {}) { const next = join(path, name); if (create) { await stat(path).catch(notFound); await mkdir(next, { recursive: true }); } else await stat(next).catch(notFound); return directoryAccess(next); },
    async getFileHandle(name: string, { create = false } = {}) { const next = join(path, name); if (create) await writeFile(next, "", { flag: "a" }); else await stat(next).catch(notFound); return fileAccess(next); },
    async removeEntry(name: string) { await stat(join(path, name)).catch(notFound); await rm(join(path, name)); },
    async *entries() { for (const entry of await readdir(path, { withFileTypes: true }).catch(notFound) ?? []) yield [entry.name, entry.isFile() ? fileAccess(join(path, entry.name)) : directoryAccess(join(path, entry.name))]; },
  } as unknown as FileSystemDirectoryHandle;
}

async function browser(shared: string, name = "browser", memory = memoryIndexedDb()) {
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: memory.indexedDB });
  const library = await connectBrowserLibrary(() => sqlite), own = await folder();
  const state = { allowed: true, busy: false, open: undefined as string | undefined };
  const player: ExchangePlayer = { flush: async () => {}, refreshRecent: async () => {}, joinDevices: async action => state.busy ? null : action(state.open) };
  const exchange = await createBrowserExchange({ library, openFolder: async () => state.allowed ? { id: "shared", root: directoryAccess(shared) } : null, privateRoot: async () => directoryAccess(own), player: () => player, usualName: name, iterations: 100_000 });
  await exchange.setFolder("shared");
  stops.push(() => exchange.close());
  return { library, exchange, state, own, memory, sync: () => exchange.request({ type: "sync" }) };
}
async function desktop(shared: string) {
  const profile = await folder(), tables = await openLibraryTables(profile), library = await createLibraryStore(tables);
  const media = { saveLibrary: async () => {}, joinDevices: async (action: (saved: unknown) => unknown) => library.exchangeTables((saved: unknown) => action(saved)), attachCopy: async () => {} };
  await tables.config.save({ Sync: { Folder: shared, DeviceName: "desktop" } });
  const exchange = await createLibraryExchange(profile, { tables, media, iterations: 100_000 });
  stops.push(async () => { await exchange.close(); tables.close(); });
  return { library, tables, exchange, sync: () => exchange.request({ type: "sync" }) };
}
const values = <Kind extends LibraryRecord["kind"]>(library: Library, kind: Kind) => library.records.filter(record => record.kind === kind).map(record => record.value) as Extract<LibraryRecord, { kind: Kind }>["value"][];
const cover = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("cover".repeat(20))]).toString("base64")}`;
const book: FileIdentity = { name: "Book.mp3", size: 5000, lastModified: 5 };

test("the browser and the desktop exchange recordings, covers, subtitles, positions, settings and removals", async () => {
  const shared = await folder(), page = await browser(shared), computer = await desktop(shared);
  const online = await computer.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
  await computer.library.put("image", { targetId: online.mediaId, role: "cover", dataUrl: cover });
  await computer.library.put("text", { targetId: online.mediaId, role: "subtitle", language: "en", original: "1\n00:00:01,000 --> 00:00:02,000\nPrivate words\n", edited: null, cues: [{ start: 1, end: 2, text: "Private words" }] });
  const mine = await page.library.openMedia(book, "audio", 0);
  await page.library.saveProgress(mine, 42, 100, false);
  expect(await page.sync()).toMatchObject({ status: "open", encrypt: false, key: "new", problems: [], rememberSupported: false });
  expect((await readFile(join(shared, "sync", "browser.db"))).subarray(0, 6).toString()).toBe("SQLite");
  const { recoveryKey } = await page.exchange.request({ type: "set-password", password, remember: true });
  expect(recoveryKey).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){10}$/);
  expect(await page.sync()).toMatchObject({ status: "open", encrypt: true, key: "open", problems: [], device: "browser" });
  await computer.sync();
  await computer.exchange.request({ type: "unlock", password, remember: false });
  await computer.sync();
  await page.library.saveSettings({ speed: 1.5, backward: 10, forward: 20 }, 0);
  expect(await page.sync()).toMatchObject({ problems: [], waitingForPause: false });
  expect(await computer.sync()).toMatchObject({ problems: [] });

  const saved = await page.library.snapshot(), other: Library = computer.library.snapshot();
  for (const library of [saved, other]) {
    expect(values(library, "media").map(media => media.title).sort()).toEqual(["Book.mp3", "Lecture"]);
    expect(values(library, "image").map(image => image.dataUrl)).toEqual([cover]);
    expect(values(library, "text").map(text => text.cues[0].text)).toEqual(["Private words"]);
    expect(values(library, "progress").map(progress => progress.position)).toContain(42);
  }
  expect(computer.tables.config.read().Shared).toMatchObject({ Speed: 1.5, SeekBack: 10, SeekForward: 20 });
  // The settings have nothing except the common values. The page encrypts its library, and all other files are usual ones.
  expect((await readFile(join(shared, "covers", (await readdir(join(shared, "covers")))[0]))).includes("PNG")).toBe(true);
  expect(await readFile(join(shared, "sync", "browser.ini"), "utf8")).toMatch(/^\[Shared\]\nSpeed=1.5\nSeekBack=10\nSeekForward=20\n\n\[Copy\]\nChanged=\d+\n$/);
  expect((await readFile(join(shared, "sync", "browser.db"))).includes("SQLite")).toBe(false);
  for (const { data } of (page.memory.rows("shravanam", "files") as Map<string, { data: Uint8Array | string }>).values()) { const text = Buffer.from(data as Uint8Array).toString("latin1"); expect(text.includes(password)).toBe(false); expect(text.includes(recoveryKey!)).toBe(false); }
  // Nothing changed, so nothing is written again.
  const times = async () => Promise.all((await readdir(join(shared, "sync"))).map(async name => (await stat(join(shared, "sync", name))).mtimeMs)), before = await times();
  expect(await page.sync()).toMatchObject({ merged: page.exchange.state().merged, problems: [] });
  expect(await times()).toEqual(before);

  const lecture = saved.records.find(record => record.kind === "media" && record.value.title === "Lecture")!;
  await page.library.setRecordingState(lecture.id, { trashed: true });
  await page.library.purgeRecordings(trashTargets(await page.library.snapshot()));
  await page.sync(); await computer.sync();
  expect(values(computer.library.snapshot(), "media").map(media => media.title)).toEqual(["Book.mp3"]);
  expect(await readdir(join(shared, "covers"))).toEqual([]);
}, 60_000);

test("a subtitle file above the limit of one file is left out, and the problem names its recording and the reason", async () => {
  const shared = await folder(), page = await browser(shared), computer = await desktop(shared);
  const online = await computer.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
  await computer.library.put("text", { targetId: online.mediaId, role: "subtitle", language: "en", original: "1\n00:00:01,000 --> 00:00:02,000\nWords\n", edited: null, cues: [{ start: 1, end: 2, text: "Words" }] });
  await computer.sync(); await page.sync();
  const [name] = await readdir(join(shared, "subs"));
  await writeFile(join(shared, "subs", name), "1\n00:00:01,000 --> 00:00:02,000\n" + "x".repeat(9 * 1024 * 1024) + "\n");
  const { problems } = await page.sync();
  expect(problems).toHaveLength(1);
  expect(isLimitProblem(problems[0])).toBe(true);
  expect(problems[0]).toContain("\"Lecture\"");
  expect(problems[0]).toContain(`subs/${name}`);
  expect(problems[0]).toContain("8 MiB");
  // The text of the page stays as it was.
  expect(values(await page.library.snapshot(), "text").map(text => text.cues[0].text)).toEqual(["Words"]);
}, 60_000);

test("a device with a smaller limit of subtitles leaves a track out and never removes it from the folder or the other device", async () => {
  const shared = await folder(), page = await browser(shared), computer = await desktop(shared), words = "1\n00:00:01,000 --> 00:00:02,000\n" + "Long words ".repeat(40) + "\n";
  const limit = AndroidTables.timedTextLimit;
  AndroidTables.timedTextLimit = 200;
  try {
    const online = await computer.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await computer.library.put("text", { targetId: online.mediaId, role: "subtitle", language: "en", original: words, edited: null, cues: [{ start: 1, end: 2, text: words.split("\n")[2] }] });
    await computer.sync();
    for (let run = 0; run < 2; run++) {
      const { problems } = await page.sync();
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain("\"Lecture\"");
    }
    expect(values(await page.library.snapshot(), "text")).toEqual([]);
    expect(values(await page.library.snapshot(), "media").map(media => media.title)).toEqual(["Lecture"]);
    await computer.sync(); await page.sync(); await computer.sync();
    const [name] = await readdir(join(shared, "subs"));
    expect(await readFile(join(shared, "subs", name), "utf8")).toContain("Long words");
    expect(values(computer.library.snapshot(), "text").map(text => text.original)).toEqual([words]);
  } finally { AndroidTables.timedTextLimit = limit; }
}, 60_000);

test("changes wait while a recording plays, and the last state is written when the page is left", async () => {
  const shared = await folder(), first = await browser(shared, "first");
  await first.exchange.request({ type: "set-password", password, remember: false });
  const mine = await first.library.openMedia(book, "audio", 0);
  await first.sync();
  const second = await browser(shared, "second");
  await second.sync();
  expect(second.exchange.state().key).toBe("locked");
  await expect(second.exchange.request({ type: "unlock", password: "other words", remember: false })).rejects.toThrow("The password is wrong");
  second.state.busy = true;
  await second.exchange.request({ type: "unlock", password, remember: false });
  expect(await second.sync()).toMatchObject({ status: "open", waitingForPause: true, merged: 0 });
  expect(values(await second.library.snapshot(), "media")).toEqual([]);
  second.state.busy = false;
  expect(await second.sync()).toMatchObject({ waitingForPause: false, merged: 1 });
  expect(values(await second.library.snapshot(), "media").map(media => media.title)).toEqual(["Book.mp3"]);
  await first.library.saveProgress(mine, 77, 100, false);
  await first.exchange.publishLast();
  await second.sync();
  expect(values(await second.library.snapshot(), "progress")).toMatchObject([{ position: 77 }]);
  // The open recording is not removed under the player.
  const same = await second.library.openMedia(book, "audio", 0);
  await first.library.setRecordingState(mine.mediaId, { trashed: true });
  await first.library.purgeRecordings(trashTargets(await first.library.snapshot()));
  await first.sync();
  second.state.open = same.mediaId; await second.sync();
  expect(values(await second.library.snapshot(), "media")).toHaveLength(1);
}, 60_000);

test("a page without folder access changes nothing, and a new page asks for the password again", async () => {
  const shared = await folder(), page = await browser(shared);
  await page.exchange.request({ type: "set-password", password, remember: true });
  await page.library.openMedia(book, "audio", 0);
  await page.sync();
  page.state.allowed = false;
  const before = await readFile(join(shared, "sync", "browser.db"));
  await page.library.setRecordingState((await page.library.snapshot()).records.find(record => record.kind === "media")!.id, { listened: true });
  expect(await page.sync()).toMatchObject({ status: "unavailable" });
  expect(await readFile(join(shared, "sync", "browser.db"))).toEqual(before);
  await page.exchange.close();
  const next = await browser(shared, "browser", page.memory);
  expect(await next.sync()).toMatchObject({ encrypt: true, key: "locked", remembered: false });
  await next.exchange.request({ type: "unlock", password, remember: true });
  expect(await next.sync()).toMatchObject({ status: "open", problems: [] });
  expect(await readFile(join(shared, "sync", "browser.db"))).not.toEqual(before);
  expect(values(await next.library.snapshot(), "progress")).toMatchObject([{ completed: true }]);
}, 60_000);

test("an audio file goes to the folder as a usual file and opens in another browser", async () => {
  const shared = await folder(), files = await folder(), first = await browser(shared, "first"), sound = Buffer.from("private sound ".repeat(9000));
  await writeFile(join(files, "Book.mp3"), sound);
  const handle = fileAccess(join(files, "Book.mp3")), file = await handle.getFile(), identity = { name: file.name, size: file.size, lastModified: file.lastModified };
  const mine = await first.library.openMedia(identity, "audio", 0);
  await first.library.rememberRecent([{ id: mine.mediaId, file: identity, kind: "audio", handle: handle as never }], 0);
  await first.sync();
  const settled = async (device: typeof first) => { for (let idx = 0; idx < 200; idx++) { const { media } = await device.exchange.request({ type: "state" }); if (!media.job) return (await device.exchange.request({ type: "media" })).media; await Bun.sleep(20); } throw new Error("The copy did not end"); };
  expect(first.exchange.state().media).toMatchObject({ auto: false, copies: [], available: [{ mediaId: mine.mediaId }] });
  await first.exchange.request({ type: "copy-media", mediaId: mine.mediaId });
  const { copies: [copy], problem } = await settled(first);
  expect(problem).toBe(""); expect(copy).toMatchObject({ here: true });
  expect((await readFile(join(shared, "media", copy.name))).equals(sound)).toBe(true);

  const second = await browser(shared, "second");
  await second.sync();
  expect(second.exchange.state().media.copies).toMatchObject([{ name: copy.name, here: false }]);
  await second.exchange.request({ type: "restore-media", name: copy.name });
  expect(await settled(second)).toMatchObject({ problem: "", copies: [{ here: true }] });
  const [recent] = await second.library.recentFiles();
  expect(Buffer.from(await (await recent.handle!.getFile()).arrayBuffer()).equals(sound)).toBe(true);
  // The person gives the same file: it is the same recording.
  expect((await second.library.openMedia(identity, "audio", 0)).mediaId).toBe(recent.id);
  expect(await second.sync()).toMatchObject({ problems: [] });
  expect(await first.sync()).toMatchObject({ problems: [] });
  for (const { library } of [first, second]) expect(values(await library.snapshot(), "media")).toHaveLength(1);
}, 60_000);

test("a browser makes usual files from encrypted ones of an earlier version", async () => {
  const shared = await folder(), page = await browser(shared), online = await page.library.openMedia(book, "audio", 0);
  await page.exchange.request({ type: "set-password", password, remember: false });
  await page.sync();
  const { dataKey } = await openKeyFileForDevice(new Uint8Array(await readFile(join(shared, "sync", "library.key"))), password), image = Buffer.from(cover.split(",")[1], "base64"), code = "file-book-5000";
  await mkdir(join(shared, "covers"), { recursive: true });
  await writeFile(join(shared, "covers", `${code}.png`), await encryptChunkedBytes(dataKey as any, new Uint8Array([...new Uint8Array(8), ...image]), `covers/${code}.png`));
  expect(await page.sync()).toMatchObject({ problems: [], locked: { files: 0 } });
  expect((await readFile(join(shared, "covers", `${code}.png`))).equals(image)).toBe(true);
  expect(await readdir(join(shared, "covers"))).toEqual([`${code}.png`]);
  expect(values(await page.library.snapshot(), "image")).toMatchObject([{ targetId: online.mediaId, dataUrl: cover }]);
}, 60_000);

test("a restore from a file only on this device puts the exchange on pause, and on all devices the others take it", async () => {
  const source = await browser(await folder(), "source");
  await source.library.openMedia({ name: "Other.mp3", size: 7000, lastModified: 7 }, "audio", 0);
  const file = await source.library.deviceSnapshot(), shared = await folder(), first = await browser(shared, "first"), titles = async (device: typeof first) => values(await device.library.snapshot(), "media").map(media => media.title).sort();
  await first.library.openMedia(book, "audio", 0);
  await first.sync();
  const second = await browser(shared, "second");
  await second.sync();
  expect(await titles(second)).toEqual(["Book.mp3"]);
  // Only on this device: the settings of the file come too, and nothing goes to the folder until the person resumes the exchange.
  await second.library.joinLibraryFile(file, { revive: false, check: false, replace: { everywhere: false, settings: { speed: 1.25, backward: 5, forward: 45 } } });
  expect(await titles(second)).toEqual(["Other.mp3"]);
  expect((await second.library.config()).Shared).toMatchObject({ Speed: 1.25, SeekBack: 5, SeekForward: 45 });
  expect(await second.sync()).toMatchObject({ held: true });
  await first.sync();
  expect(await titles(first)).toEqual(["Book.mp3"]);
  // After the resume the other devices add their records again with the usual rules.
  expect(await second.exchange.request({ type: "resume" })).toMatchObject({ held: false, problems: [] });
  expect(await titles(second)).toEqual(["Book.mp3", "Other.mp3"]);
  // On all devices: the other device removes what the file does not have.
  await second.library.joinLibraryFile(file, { revive: false, check: false, replace: { everywhere: true, settings: null } });
  expect(await second.sync()).toMatchObject({ held: false, problems: [] });
  await first.sync();
  expect(await titles(first)).toEqual(["Other.mp3"]);
}, 60_000);
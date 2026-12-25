import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { openLibraryDatabase } from "../desktop/library-database.js";
import { openLibrary } from "../desktop/library-open.js";
import { createDataFolder } from "../desktop/data-folder.js";
import { migrateStorage } from "../desktop/storage-migration.js";
import { oldLibrary } from "./old-library.ts";

const first = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", second = "https://www.youtube.com/watch?v=aBcDeFgHiJk";
const key = letter => letter.repeat(64);
const downloadId = (videoId, audioOnly, quality) => createHash("sha256").update(`${videoId}\0${audioOnly}\0${quality}`).digest("hex");
async function folder() { await mkdir(resolve("tmp"), { recursive: true }); return mkdtemp(join(resolve("tmp"), "storage-migration-")); }

/** A profile that an earlier version wrote: two recordings, positions, a queue, a download and a sleep place. */
async function oldProfile({ title = "Lecture", position = 100 } = {}) {
  const profile = await folder(), book = join(profile, "book.mp3");
  await writeFile(book, "audio");
  const library = oldLibrary();
  const local = library.bindLocal({ key: key("a"), name: "book", path: book, file: { name: "book.mp3", size: 5, lastModified: 1 } });
  const online = library.bindSource({ key: key("b"), url: first, title });
  library.saveProgress(local, 12.5, 600);
  library.saveProgress(online, position, 5400);
  library.put("bookmark", { mediaId: online.mediaId, time: 30, label: title });
  await library.save(profile);
  const audio = downloadId("dQw4w9WgXcQ", true, 720);
  await mkdir(join(profile, "downloads", audio), { recursive: true });
  await writeFile(join(profile, "downloads", audio, "track.m4a"), "123456789");
  await writeFile(join(profile, "downloads.json"), JSON.stringify([
    { id: audio, url: first, name: title, audioOnly: true, quality: 720, filename: `${audio}/track.m4a`, status: "ready", bytes: 9, audioBitrateKbps: 128.4 },
    { id: downloadId("aBcDeFgHiJk", false, 720), url: second, name: "Stopped", audioOnly: false, quality: 720, status: "paused" },
  ]));
  await writeFile(join(profile, "playback.json"), JSON.stringify({ speed: 1.25, backward: 10, forward: 20, audioOnly: false, lastId: key("b"), queue: { id: "playback-queue", mediaIds: [local.mediaId, online.mediaId, local.mediaId], idx: 1 }, tapeRates: { [key("a")]: 96 }, recent: [{ id: key("a"), path: book, name: "book.mp3", kind: "audio" }], links: [{ id: key("b"), url: first, name: title }] }));
  await writeFile(join(profile, "sleep.json"), JSON.stringify({ timelineMarkers: { [online.mediaId]: [{ id: "e-1", kind: "sleep", time: 900, from: 800, createdAt: 2 }, { id: "e-2", kind: "pause", time: 5, createdAt: 3 }] } }));
  return { profile, book };
}
async function contents(directory) {
  const names = (await readdir(directory, { recursive: true })).sort(), files = {};
  for (const name of names) if ((await stat(join(directory, name))).isFile()) files[name] = await readFile(join(directory, name), "utf8");
  return files;
}

test("an old profile becomes shravanam.db one time, and its files stay unchanged", async () => {
  const { profile, book } = await oldProfile(), before = await contents(profile);
  const result = await migrateStorage(profile);
  expect(result).toMatchObject({ created: true, skipped: [], counts: { media: 3, bookmark: 1, media_file: 3, queue: 3, recent: 2 } });
  const sql = openLibraryDatabase(join(profile, "shravanam.db"));
  try {
    expect(sql.all("SELECT ext, title, duration, pos FROM media ORDER BY ext")).toEqual([{ ext: "aBcDeFgHiJk", title: "Stopped", duration: 0, pos: 0 }, { ext: "book-5", title: "book", duration: 600, pos: 125 }, { ext: "dQw4w9WgXcQ", title: "Lecture", duration: 5400, pos: 1000 }]);
    const id = ext => sql.all("SELECT id FROM media WHERE ext = ?", ext)[0].id, local = id("book-5"), online = id("dQw4w9WgXcQ");
    expect(sql.all("SELECT pos, media FROM queue ORDER BY pos")).toEqual([{ pos: -1, media: local }, { pos: 0, media: online }, { pos: 1, media: local }]);
    expect(sql.all("SELECT media FROM recent ORDER BY opened DESC")).toEqual([{ media: online }, { media: local }]);
    expect(sql.all("SELECT media, kind, flags, quality, status, path, size FROM media_file ORDER BY kind, flags")).toEqual([{ media: local, kind: 0, flags: 0, quality: null, status: 1, path: book, size: 5 }, { media: online, kind: 1, flags: 0, quality: 128, status: 1, path: `downloads/${downloadId("dQw4w9WgXcQ", true, 720)}/track.m4a`, size: 9 }, { media: id("aBcDeFgHiJk"), kind: 1, flags: 2, quality: 720, status: 4, path: `downloads/${downloadId("aBcDeFgHiJk", false, 720)}`, size: 0 }]);
    expect(Buffer.from(sql.all("SELECT sleeps FROM listening WHERE media = ?", online)[0].sleeps).readUInt16BE()).toBe(80);
    expect(sql.all("SELECT params FROM effect")).toEqual([{ params: "rate=96" }]);
  } finally { sql.close(); }
  const after = await contents(profile);
  for (const [name, text] of Object.entries(before)) expect(after[name]).toBe(text);
  expect(after["config.ini"]).toBe("[Sleep]\nFirstDelayMin=15\nVoice=\n\n[Shared]\nSpeed=1.25\nSeekBack=10\nSeekForward=20\n\n[Player]\nMode=watch\nShuffle=0\n");
  expect(await migrateStorage(profile)).toEqual({ created: false, counts: {}, skipped: [] });
});

test("the packaged and the development profile become one library", async () => {
  const packaged = await oldProfile({ title: "Old title", position: 50 });
  await Bun.sleep(1100);
  const development = await oldProfile({ title: "New title", position: 70 }), target = await folder();
  const result = await migrateStorage(target, [packaged.profile, development.profile]);
  expect(result.counts).toMatchObject({ media: 3, bookmark: 1, queue: 3, recent: 2 });
  const sql = openLibraryDatabase(join(target, "shravanam.db"));
  try {
    expect(sql.all("SELECT title, pos FROM media WHERE ext = 'dQw4w9WgXcQ'")).toEqual([{ title: "New title", pos: 700 }]);
    expect(sql.all("SELECT label FROM bookmark")).toEqual([{ label: "Old title / New title" }]);
    const paths = sql.all("SELECT path FROM media_file WHERE status = 1").map(row => row.path);
    expect(paths).toHaveLength(3);
    for (const path of paths) expect((await stat(path)).isFile()).toBe(true);
  } finally { sql.close(); }
});

test("a damaged library makes no new file", async () => {
  const damaged = await folder();
  await writeFile(join(damaged, "library.json"), "{}");
  await expect(migrateStorage(damaged)).rejects.toThrow();
  expect((await readdir(damaged)).filter(name => name.startsWith("shravanam.db"))).toEqual([]);
});

test("a position that a crash left in progress.json is used, and an interrupted run starts again", async () => {
  const { profile } = await oldProfile(), store = JSON.parse(await readFile(join(profile, "library.json"), "utf8"));
  await writeFile(join(profile, "progress.json"), JSON.stringify({ savedAt: Date.now() + 1000, progress: { binding: { ...store.bindings[key("b")], generation: 0 }, position: 333, duration: 5400, completed: false } }));
  await writeFile(join(profile, "shravanam.db.pending"), "half of a file");
  expect((await migrateStorage(profile)).created).toBe(true);
  const sql = openLibraryDatabase(join(profile, "shravanam.db"));
  try { expect(sql.all("SELECT pos FROM media WHERE ext = 'dQw4w9WgXcQ'")).toEqual([{ pos: 3330 }]); } finally { sql.close(); }
  expect(await readdir(profile)).not.toContain("shravanam.db.pending");
});

/** Changes the old library of a profile. */
async function changeStore(profile, change) { const path = join(profile, "library.json"), store = JSON.parse(await readFile(path, "utf8")); change(store); await writeFile(path, JSON.stringify(store)); }
const titlesOf = profile => { const sql = openLibraryDatabase(join(profile, "shravanam.db")); try { return sql.all("SELECT title FROM media ORDER BY title").map(row => row.title); } finally { sql.close(); } };

test("bad records, links, downloads and files stay in the old files, are counted, and the others move", async () => {
  const { profile } = await oldProfile(), downloads = JSON.parse(await readFile(join(profile, "downloads.json"), "utf8"));
  await changeStore(profile, store => {
    const media = store.library.records.find(record => record.kind === "media" && record.value.title === "Lecture").id;
    store.library.records.push({ id: "x-bookmark", kind: "bookmark", updatedAt: 1, value: { mediaId: media, time: "late", label: "" } }, null, { id: "x-lost", kind: "bookmark", updatedAt: 1, value: { mediaId: "m-absent", time: 5, label: "" } });
    store.bindings["bad key"] = { mediaId: media, progressId: "p" };
    store.previous = { createdAt: 1, library: {} };
  });
  await writeFile(join(profile, "downloads.json"), JSON.stringify([...downloads, null, { id: "x", name: "X", url: "not an address", status: "queued" }, { id: "y", name: "Y", url: second, status: "queued", filename: 5 }]));
  await writeFile(join(profile, "playback.json"), "{ half");
  await writeFile(join(profile, "progress.json"), JSON.stringify({ savedAt: Date.now() + 1000, progress: { binding: { progressId: JSON.parse(await readFile(join(profile, "library.json"), "utf8")).bindings[key("b")].progressId }, position: "far" } }));
  const before = await contents(profile), result = await migrateStorage(profile);
  expect(titlesOf(profile)).toEqual(["Lecture", "Stopped", "book"]);
  expect(result.counts).toMatchObject({ bookmark: 1, media_file: 3 });
  const reasons = { "bookmark:damaged": 1, "undefined:damaged": 1, "bookmark:no-place": 1, "binding:damaged": 1, "previous:damaged": 1, "download:damaged": 2, "download:failed": 1, "playback.json:damaged": 1, "progress.json:damaged": 1 };
  const owner = await createDataFolder(profile);
  expect(await owner.request({ type: "not-moved" })).toEqual({ count: 10, reasons });
  expect(result.skipped).toHaveLength(10);
  const sql = openLibraryDatabase(join(profile, "shravanam.db"));
  try { expect(sql.all("SELECT pos FROM media WHERE title = 'Lecture'")).toEqual([{ pos: 1000 }]); } finally { sql.close(); }
  const after = await contents(profile);
  for (const [name, text] of Object.entries(before)) expect(after[name]).toBe(text);
});

test("other variants of a record are not announced, and the first one is used", async () => {
  const { profile } = await oldProfile();
  await changeStore(profile, store => {
    const { records } = store.library, variant = (kind, value) => { const first = records.find(record => record.kind === kind && (kind !== "progress" || record.value.position === 100)); records.push({ ...first, revision: undefined, updatedAt: first.updatedAt + 5000, value: { ...first.value, ...value } }); };
    variant("settings", { speed: 3 }); variant("media", { title: "Other title" }); variant("progress", { position: 5 }); variant("bookmark", { label: "Other" });
  });
  const result = await migrateStorage(profile), sql = openLibraryDatabase(join(profile, "shravanam.db"));
  expect(result.skipped).toEqual([]);
  expect(result.reasons).toEqual({ "settings:variant": 1, "media:variant": 1, "progress:variant": 1, "bookmark:variant": 1 });
  expect(await (await createDataFolder(profile)).request({ type: "not-moved" })).toEqual({ count: 0, reasons: result.reasons });
  try {
    expect(sql.all("SELECT title, pos FROM media ORDER BY title")).toEqual([{ title: "Lecture", pos: 1000 }, { title: "Stopped", pos: 0 }, { title: "book", pos: 125 }]);
    expect(sql.all("SELECT label FROM bookmark")).toEqual([{ label: "Lecture" }]);
  } finally { sql.close(); }
});

test("a library without a good record is an error, and the move works after the file is good again", async () => {
  const { profile } = await oldProfile(), path = join(profile, "library.json"), good = await readFile(path, "utf8");
  for (const bad of [JSON.stringify({ ...JSON.parse(good), library: { schemaVersion: 1, records: [{ id: "x", kind: "unknown" }] } }), good.slice(0, 200)]) {
    await writeFile(path, bad);
    await expect(openLibrary(profile, { sources: [profile] })).rejects.toThrow("Старые файлы не изменены");
    expect(await readFile(path, "utf8")).toBe(bad);
    expect((await readdir(profile)).filter(name => name === "shravanam.db")).toEqual([]);
  }
  await writeFile(path, good);
  expect((await migrateStorage(profile)).skipped).toEqual([]);
  expect(titlesOf(profile)).toEqual(["Lecture", "Stopped", "book"]);
});

test("a move that stops after the database was made starts again", async () => {
  const { profile } = await oldProfile(), blocked = join(profile, "config.ini");
  await mkdir(blocked);
  await expect(migrateStorage(profile)).rejects.toThrow();
  expect(await readdir(profile)).toContain("shravanam.db.pending");
  expect(await readdir(profile)).not.toContain("shravanam.db");
  await rename(blocked, join(profile, "moved-away"));
  expect((await migrateStorage(profile)).created).toBe(true);
  expect(titlesOf(profile)).toEqual(["Lecture", "Stopped", "book"]);
});

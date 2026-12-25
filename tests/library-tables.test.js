import { afterAll, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createDownloads } from "../desktop/downloads.js";
import { downloadId, linkSource, openLibraryTables } from "../desktop/library-tables.js";
import { lockProfile, openLibrary } from "../desktop/library-open.js";
import { createLibraryStore } from "../desktop/library-store.js";
import { createMediaPlayer } from "../desktop/media.js";
import { recordingStateId, trashTargets } from "../src/recording-trash.ts";

const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", other = "https://www.youtube.com/watch?v=aBcDeFgHiJk";
const folders = [];
async function folder() { await mkdir(resolve("tmp"), { recursive: true }); const path = await mkdtemp(join(resolve("tmp"), "library-tables-")); folders.push(path); return path; }
afterAll(async () => { for (const path of folders) await rm(path, { recursive: true, force: true }); });
async function openStore(profile) { const tables = await openLibraryTables(profile); return { tables, library: await createLibraryStore(profile, undefined, tables) }; }
const values = (library, kind) => library.snapshot().records.filter(record => record.kind === kind).map(record => record.value);

class Player {
  constructor() { this.state = { time: 0, duration: 600, paused: true, speed: 1, loading: false, volume: 100 }; this.loaded = false; this.audioOnly = true; }
  async load(path, speed, position, autoplay) { this.loaded = true; Object.assign(this.state, { time: position, paused: !autoplay }); }
  async setAudioRate() {}
  async setAudioOnly() {}
  async request(command) { if (command[0] === "set_property" && command[1] === "pause") this.state.paused = command[2]; if (command[0] === "seek") this.state.time = command[1]; }
  async close() {}
}
async function openPlayer(profile) {
  let engine;
  const tables = await openLibraryTables(profile);
  const media = await createMediaPlayer(profile, { tables, autosave: { interval: 60000, libraryInterval: 600000 }, Player: class extends Player { constructor() { super(); engine = this; } } });
  return { media, engine, tables };
}

test("the library is the same after it is closed and opened again", async () => {
  const profile = await folder(), first = await openStore(profile);
  const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
  await first.library.saveProgress(online, 100, 5400, false);
  await first.library.put("bookmark", { mediaId: online.mediaId, time: 30, label: "Start" });
  await first.library.put("chapter", { mediaId: online.mediaId, start: 0, end: null, title: "One" });
  const before = first.library.snapshot();
  first.tables.close();
  const second = await openStore(profile);
  try {
    // Marks and chapters get the IDs of their rows; a recording, its source and its position keep theirs.
    const saved = { snapshot: () => before };
    for (const kind of ["media", "source", "progress"]) expect(second.library.snapshot().records.filter(record => record.kind === kind).map(record => record.id)).toEqual(before.records.filter(record => record.kind === kind).map(record => record.id));
    expect(values(second.library, "chapter")).toMatchObject([{ mediaId: online.mediaId, start: 0, title: "One" }]);
    expect(second.library.position(second.library.binding(linkSource(url).id))).toBe(100);
    expect(values(second.library, "bookmark")).toEqual(values(saved, "bookmark"));
    expect(existsSync(join(profile, "library.json"))).toBe(false);
  } finally { second.tables.close(); }
});

test("an import shows its counts first, and the last change can be undone", async () => {
  const source = await openStore(await folder()), profile = await folder(), target = await openStore(profile);
  try {
    const online = await source.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await source.library.put("bookmark", { mediaId: online.mediaId, time: 30, label: "Start" });
    const local = await target.library.bindSource({ key: linkSource(other).id, url: other, title: "Mine" });
    const before = target.library.snapshot(), archive = await source.library.exportArchive();
    const counts = await target.library.previewImport(source.library.snapshot());
    expect(counts.added).toBeGreaterThan(0);
    expect(target.library.snapshot()).toEqual(before);
    expect(await target.library.importArchive(archive)).toMatchObject({ changed: true, ...counts });
    expect(values(target.library, "media").map(media => media.title).sort()).toEqual(["Lecture", "Mine"]);
    expect(await target.library.importArchive(archive)).toMatchObject({ changed: false, added: 0, conflicts: 0 });
    await target.library.restorePrevious();
    expect(values(target.library, "media").map(media => media.title)).toEqual(["Mine"]);
    expect((await target.library.bindSource({ key: linkSource(other).id, url: other, title: "Mine" })).mediaId).toBe(local.mediaId);
  } finally { source.tables.close(); target.tables.close(); }
});

test("a recording that is deleted for ever does not come back", async () => {
  const profile = await folder(), first = await openStore(profile);
  const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
  await first.library.put("recording-state", { mediaId: online.mediaId, trashed: true }, recordingStateId(online.mediaId));
  await first.library.purgeRecordings(trashTargets(first.library.snapshot()), undefined);
  expect(first.library.purgedBindingKeys().has(linkSource(url).id)).toBe(true);
  first.tables.close();
  const second = await openStore(profile);
  try {
    expect(values(second.library, "media")).toEqual([]);
    expect((second.library.snapshot().tombstones ?? []).map(item => item.id)).toContain(online.mediaId);
  } finally { second.tables.close(); }
});

test("the player keeps position, recent files, settings and sleep in the new files", async () => {
  const profile = await folder(), book = join(profile, "talk.mp3"), next = join(profile, "next.mp3");
  await writeFile(book, "fixture");
  await writeFile(next, "another");
  const first = await openPlayer(profile);
  await first.media.openPaths([book, next]);
  first.engine.state.time = 42;
  await first.media.command({ type: "speed", value: 1.5 });
  await first.media.command({ type: "intervals", backward: 15, forward: 45 });
  await first.media.command({ type: "pause", value: true });
  const state = first.media.snapshot(), sleep = state.sleep;
  await first.media.sleepCommand({ type: "configure", settings: { ...sleep.settings, firstMinutes: 25 }, speech: sleep.speech });
  await first.media.close();
  const config = await readFile(join(profile, "config.ini"), "utf8");
  expect(config).toContain("Speed=1.5\n");
  expect(config).toContain("SeekBack=15\n");
  for (const name of ["library.json", "playback.json", "sleep.json", "progress.json"]) expect(existsSync(join(profile, name))).toBe(false);
  // A value that the person typed in config.ini is used at the next start.
  await writeFile(join(profile, "config.ini"), config.replace("Speed=1.5", "Speed=1.25").replace(/FirstDelayMin=\d+/, "FirstDelayMin=33"));
  const second = await openPlayer(profile);
  try {
    await second.media.restoreLast();
    const restored = second.media.snapshot();
    expect(restored).toMatchObject({ speed: 1.25, backward: 15, forward: 45, paused: true, time: 42, libraryMediaId: state.libraryMediaId });
    expect(restored.recent.map(item => item.name)).toEqual(state.recent.map(item => item.name));
    // The tables round the position, so the same place after a restart is not a new listening.
    const played = values => values.records.find(record => record.kind === "progress" && record.value.mediaId === state.libraryMediaId).updatedAt;
    const before = played((await second.media.libraryRequest({ type: "state" })).library);
    second.engine.state.time = 42.003;
    await second.media.command({ type: "pause", value: true });
    expect(played((await second.media.libraryRequest({ type: "state" })).library)).toBe(before);
    expect(restored.sleep.settings.firstMinutes).toBe(33);
    const library = await second.media.libraryRequest({ type: "state" });
    expect(library.sync.disabled).toBe(true);
    await expect(second.media.libraryRequest({ type: "sync-configure", url: "https://example.com/", username: "name", password: "word" })).rejects.toThrow("Exchange with other devices is off");
    await second.media.libraryRequest({ type: "maintenance", command: { type: "state" } });
  } finally { await second.media.close(); }
});

test("downloads keep their order, state and files in the database", async () => {
  const profile = await folder(), tables = await openLibraryTables(profile), id = downloadId(linkSource(url).id, true, 720);
  try {
    await tables.load();
    await mkdir(join(profile, "downloads", id), { recursive: true });
    await writeFile(join(profile, "downloads", id, "track.m4a"), "123456789");
    tables.downloadIndex.write([{ id: downloadId(linkSource(other).id, false, 1080), url: other, name: "Failed", audioOnly: false, quality: 1080, status: "failed", error: "No space" }, { id, url, name: "Lecture", audioOnly: true, quality: 720, status: "ready", filename: `${id}/track.m4a`, bytes: 9 }]);
    expect(tables.downloadIndex.read()).toMatchObject([{ url: other, status: "failed", quality: 1080 }, { id, url, status: "ready", filename: `${id}/track.m4a`, bytes: 9 }]);
    const downloads = await createDownloads(profile, { downloadIndex: tables.downloadIndex }, () => []);
    try {
      expect(downloads.snapshot().map(entry => entry.status)).toEqual(["failed", "ready"]);
      for (const entry of downloads.snapshot()) for (const field of ["filename", "folder"]) expect(entry).not.toHaveProperty(field);
    } finally { await downloads.close(); }
    expect(existsSync(join(profile, "downloads.json"))).toBe(false);
  } finally { tables.close(); }
});

test("the first start makes the database, and an encrypted or undecided library stays as it is", async () => {
  const profile = await folder(), old = await createLibraryStore(profile);
  await old.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
  const text = await readFile(join(profile, "library.json"), "utf8");
  expect(await openLibrary(profile, { undecided: true })).toBeNull();
  await writeFile(join(profile, "library.key"), "key");
  expect(await openLibrary(profile)).toBeNull();
  await rm(join(profile, "library.key"));
  expect((await readdir(profile)).filter(name => name.startsWith("shravanam.db"))).toEqual([]);
  const tables = await openLibrary(profile);
  try { expect(values(await createLibraryStore(profile, undefined, tables), "media")).toMatchObject([{ title: "Lecture" }]); }
  finally { tables.close(); }
  expect(await readFile(join(profile, "library.json"), "utf8")).toBe(text);
});

test("only one running application uses a profile", async () => {
  const profile = await folder(), unlock = lockProfile(profile);
  expect(() => lockProfile(profile)).toThrow("Another Shravanam already uses this library");
  unlock();
  lockProfile(profile)();
});

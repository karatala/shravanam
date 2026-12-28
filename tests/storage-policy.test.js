import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createDownloads } from "../desktop/downloads.js";
import { linkSource, openLibraryTables } from "../desktop/library-tables.js";
import { createMediaCache } from "../desktop/media-cache.js";
import { createMediaPlayer } from "../desktop/media.js";
import { validPlaybackCommand } from "../src/playback.ts";
import { expiredTrash, trashRecordingCommand, trashTargets } from "../src/recording-trash.ts";
import { validSourceCommand } from "../src/sources.ts";
import { expiredCache } from "../src/storage-policy.ts";

const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", other = "https://www.youtube.com/watch?v=aBcDeFgHiJk", day = 86_400_000;
const folders = [];
async function folder() { await mkdir(resolve("tmp"), { recursive: true }); const path = await realpath(await mkdtemp(join(resolve("tmp"), "storage-policy-"))); folders.push(path); return path; }
afterAll(async () => { for (const path of folders) await rm(path, { recursive: true, force: true }); });

test("the cache loses old files, then the least recently used ones, and never the open one", () => {
  const now = 100 * day, files = [{ id: "old", bytes: 1, used: 80 * day, busy: false }, { id: "open", bytes: 5, used: 1, busy: true }, { id: "first", bytes: 4, used: 90 * day, busy: false }, { id: "last", bytes: 4, used: 99 * day, busy: false }];
  const gone = options => expiredCache(files, { now, ...options }).map(file => file.id);
  expect(gone({ keepDays: 14, limitBytes: 100 })).toEqual(["old"]);
  expect(gone({ keepDays: 0, limitBytes: 100 })).toEqual([]);
  expect(gone({ keepDays: 14, limitBytes: 9 })).toEqual(["old", "first"]);
  expect(gone({ keepDays: 0, limitBytes: 0 })).toEqual(["old", "first", "last"]);
});

test("Trash is emptied only after the chosen number of days, without the open recording", () => {
  const media = id => ({ id, kind: "media", updatedAt: 1, value: { title: id, mediaType: "audio", file: null, sourceId: null } }), state = (id, updatedAt, trashed = true) => ({ id: `rs-${id}`, kind: "recording-state", updatedAt, value: { mediaId: id, trashed } });
  const library = { schemaVersion: 1, records: [media("a"), media("b"), media("c"), media("d"), state("a", day), state("b", 9 * day), state("c", day, false), state("d", day)] };
  expect(expiredTrash(library, 0, 100 * day)).toEqual([]);
  expect(expiredTrash(library, 5, 10 * day, "d").map(target => target.mediaId)).toEqual(["a"]);
});

test("only complete storage commands are accepted", () => {
  const id = "a".repeat(64);
  for (const command of [{ type: "cache-days", value: 0 }, { type: "trash-days", value: 3650 }, { type: "clear-cache" }]) expect(validPlaybackCommand(command)).toBe(true);
  for (const command of [{ type: "cache-days", value: -1 }, { type: "trash-days", value: 3651 }, { type: "trash-days", value: 1.5 }]) expect(validPlaybackCommand(command)).toBe(false);
  expect(validSourceCommand({ type: "download-files", action: "trash", ids: [id] })).toBe(true);
  for (const command of [{ type: "download-files", action: "delete", ids: [id] }, { type: "download-files", action: "purge", ids: [] }, { type: "download-files", action: "purge", ids: ["../x"] }]) expect(validSourceCommand(command)).toBe(false);
});

test("the stored cache removes entries by age at the start and by the button, but keeps the open recording", async () => {
  const profile = await folder(), bytes = new Uint8Array(1000), server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(bytes, { status: 206, headers: { "content-range": "bytes 0-999/1000" } }) });
  const play = async (cache, videoId) => { const stream = await cache.playable(videoId, { url: `http://127.0.0.1:${server.port}/`, headers: [], formatId: "251", size: 1000, extension: "webm" }, async () => ({ url: "", headers: [] })); await (await fetch(stream.url)).arrayBuffer(); await Bun.sleep(30); };
  let cache = await createMediaCache(profile, { limitBytes: 10_000 });
  try {
    await play(cache, "dQw4w9WgXcQ"); await play(cache, "aBcDeFgHiJk");
    await cache.close();
    const index = join(profile, "media-cache", "index.json"), saved = JSON.parse(await readFile(index, "utf8"));
    saved[0].lastUsed = Date.now() - 20 * day;
    await writeFile(index, JSON.stringify(saved));
    let open = "aBcDeFgHiJk";
    cache = await createMediaCache(profile, { limitBytes: 10_000, keepDays: 14, inUse: videoId => videoId === open });
    await Bun.sleep(50);
    expect(cache.state()).toEqual({ limitBytes: 10_000, usedBytes: 1000, keepDays: 14 });
    await cache.clear();
    expect(cache.state().usedBytes).toBe(1000);
    open = "";
    await cache.clear();
    expect(cache.state().usedBytes).toBe(0);
    expect((await readdir(join(profile, "media-cache"), { withFileTypes: true })).filter(entry => entry.isDirectory())).toEqual([]);
  } finally { await cache.close(); server.stop(true); }
});

class Player {
  constructor() { this.state = { time: 0, duration: 600, paused: true, speed: 1, loading: false, volume: 100 }; this.loaded = false; this.audioOnly = true; }
  async load(path, speed, position, autoplay) { this.loaded = true; Object.assign(this.state, { time: position, paused: !autoplay }); }
  async setAudioRate() {}
  async setAudioOnly() {}
  async setAudioEffects() {}
  async request(command) { if (command[0] === "set_property" && command[1] === "pause") this.state.paused = command[2]; }
  async close() {}
}
/** A profile with a ready audio download of each address. */
async function host(profile, addresses = []) {
  const tables = await openLibraryTables(profile), entries = [];
  for (const address of addresses) {
    const id = createHash("sha256").update(`${linkSource(address).id}\0true\0${720}`).digest("hex");
    await mkdir(join(profile, "downloads", id), { recursive: true });
    await writeFile(join(profile, "downloads", id, "media.m4a"), `sound of ${address}`);
    entries.push({ id, url: address, name: `Talk ${address.slice(-3)}`, audioOnly: true, quality: 720, status: "ready", filename: `${id}/media.m4a` });
  }
  if (entries.length) tables.downloadIndex.write(entries);
  const media = await createMediaPlayer(profile, { tables, mediaCache: null, autosave: { interval: 60000, libraryInterval: 600000 }, Player });
  const downloads = await createDownloads(profile, media);
  media.attachOwnedDownloads(urls => downloads.removeRecordings(urls));
  const library = async () => (await media.libraryRequest({ type: "state" })).library, record = async address => { const { records } = await library(), source = records.find(item => item.kind === "source" && item.value.url === address); return records.find(item => item.kind === "media" && item.value.sourceId === source?.id); };
  return { tables, media, downloads, library, record, folders: () => readdir(join(profile, "downloads")), async stop() { await downloads.close(); await media.close(); } };
}

/**
 * Windows can hold a just written file for a short time (search indexer, antivirus), and then the purge keeps the file in Trash with its usual error.
 * The test waits for that lock to end, at most 2 seconds, and checks every other error and the end result as before.
 */
async function purgeWithRetry(app, id) {
  for (let attempt = 1; ; attempt++) {
    try { await app.downloads.files("purge", [id]); return; }
    catch (error) { if (attempt >= 10 || !String(error.message).includes("Cannot delete the file")) throw error; await Bun.sleep(200); }
  }
}

test("a downloaded file goes to Trash, comes back, and is deleted only from Trash", async () => {
  const profile = await folder();
  let app = await host(profile, [url, other]);
  try {
    const [first, second] = app.downloads.snapshot();
    // A file that is not in Trash is not deleted.
    await app.downloads.files("purge", [first.id]);
    expect(await app.folders()).toHaveLength(2);
    await app.downloads.files("trash", [first.id]);
    expect(app.downloads.snapshot().map(item => Boolean(item.trashedAt))).toEqual([true, false]);
    expect(await app.folders()).toHaveLength(2);
    // The recording stays, but neither playback nor the copies for other devices use its file.
    const recording = await app.record(url);
    expect(recording.value.title).toBe("Talk XcQ");
    expect(app.tables.mediaFiles().items.map(item => item.files.length).sort()).toEqual([0, 1]);
    await expect(app.downloads.open(first.id)).rejects.toThrow("not ready");
    await app.stop();

    app = await host(profile);
    const trashed = app.downloads.snapshot().find(item => item.id === first.id);
    expect(Date.now() - trashed.trashedAt).toBeLessThan(10_000);
    expect(app.tables.mediaFiles().items.map(item => item.files.length).sort()).toEqual([0, 1]);
    await app.downloads.files("restore", [first.id]);
    expect(app.downloads.snapshot().some(item => item.trashedAt)).toBe(false);
    await app.downloads.open(first.id);
    expect(app.media.snapshot().libraryMediaId).toBe((await app.record(url)).id);
    await expect(app.downloads.files("trash", [first.id])).rejects.toThrow("Open another recording");
    expect(app.downloads.snapshot().some(item => item.trashedAt)).toBe(false);

    await app.downloads.files("trash", [second.id]);
    await purgeWithRetry(app, second.id);
    expect(await app.folders()).toEqual([first.id]);
    expect(app.downloads.snapshot().map(item => item.id)).toEqual([first.id]);
    expect(await app.record(other)).toBeDefined();
  } finally { await app.stop(); }
}, 20_000);

test("files leave Trash by themselves only after the chosen number of days", async () => {
  const profile = await folder();
  let app = await host(profile, [url, other]);
  const [first, second] = app.downloads.snapshot();
  await app.downloads.files("trash", [first.id, second.id]);
  app.tables.downloadIndex.write(app.tables.downloadIndex.read().map(entry => entry.id === first.id ? { ...entry, trashedAt: Date.now() - 8 * day } : entry));
  await app.downloads.close(); await app.media.close();
  app = await host(profile);
  await Bun.sleep(50);
  expect(await app.folders()).toHaveLength(2);
  await app.media.command({ type: "trash-days", value: 7 });
  expect(app.media.snapshot().trashDays).toBe(7);
  await app.stop();
  app = await host(profile);
  try { for (let idx = 0; idx < 50 && app.downloads.snapshot().length > 1; idx++) await Bun.sleep(20); expect(app.downloads.snapshot().map(item => item.id)).toEqual([second.id]); expect(await app.folders()).toEqual([second.id]); }
  finally { await app.stop(); }
}, 20_000);

test("a recording that is deleted for ever takes its downloads and copies, but not a file of the person", async () => {
  const profile = await folder(), elsewhere = await folder(), app = await host(profile, [url, other]);
  try {
    const own = join(elsewhere, "own.mp3"), copy = join(profile, "media", "yt-dQw4w9WgXcQ", "yt-dQw4w9WgXcQ.mp3");
    await writeFile(own, "own sound");
    await mkdir(join(profile, "media", "yt-dQw4w9WgXcQ"), { recursive: true });
    await writeFile(copy, "copy of sound");
    const recording = await app.record(url);
    await app.media.attachCopy(recording.id, copy);
    await app.media.openPaths([own]);
    const mine = (await app.library()).records.find(record => record.kind === "media" && record.value.title === "own.mp3");
    await app.downloads.open(app.downloads.snapshot()[1].id);
    for (const id of [recording.id, mine.id]) await app.media.libraryRequest({ type: "command", command: trashRecordingCommand(id, true) });
    await app.media.libraryRequest({ type: "command", command: { type: "purge-recordings", targets: trashTargets(await app.library()) } });
    expect(app.downloads.snapshot()).toMatchObject([{ url: other }]);
    expect(await app.folders()).toHaveLength(1);
    expect(await readdir(join(profile, "media"))).toEqual([]);
    expect(await readFile(own, "utf8")).toBe("own sound");
    expect(await app.record(url)).toBeUndefined();
  } finally { await app.stop(); }
}, 20_000);

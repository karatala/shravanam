import { constants, existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { convertLibrary } from "../src/data/db/convert.ts";
import { readConfig } from "../src/data/db/config.ts";
import { IniDocument } from "../src/data/db/ini.ts";
import { homelessRecords, LibraryTables } from "../src/data/db/records.ts";
import { fileStatus, mediaFileFlags, mediaFileKinds, transaction } from "../src/data/db/schema.ts";
import { defaultSettings } from "../src/data/model.ts";
import { defaultSpeechSettings, savedSleepPreferences } from "../src/sleep.ts";
import { savedPlaybackQueue } from "../src/playback-queue.ts";
import { savedSleepMarkers, savedTimelineMarkers } from "../src/sleep-engine.ts";
import { validTapeRate } from "../src/playback.ts";
import { validRepeatMode } from "../src/playback-modes.ts";
import { createConfigFile } from "./config-file.js";
import { databaseName, openLibraryDatabase, profileFolders } from "./library-database.js";
import { createLibraryFiles } from "./library-files.js";
import { saveDownload, stateFolder, writeState } from "./library-tables.js";
import { validateStore } from "./library-store.js";

/** @typedef {import("../src/data/db/schema.ts").Sql} Sql */
/** @typedef {import("../src/data/db/convert.ts").SkippedRecord & { profile: string }} Skipped */
/** @typedef {{ created: boolean, counts: Record<string, number>, skipped: Skipped[] }} MigrationResult */

const recentLimit = 20;
const plain = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};

export class EncryptedLibraryError extends Error {
  constructor() {
    super("The library is encrypted, and the new library file shravanam.db has no encryption. Turn encryption off in Settings, Data, or keep the present format. Nothing was changed. / Библиотека зашифрована, а новый файл библиотеки shravanam.db не шифруется. Отключите шифрование в Настройках, раздел «Данные», или оставьте прежний формат. Ничего не изменено.");
    this.code = "encrypted";
  }
}

/** @param {string} path */
async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

/** All old library data of one profile. The files are only read. @param {string} profile */
async function readOldProfile(profile) {
  const files = createLibraryFiles(profile);
  if (existsSync(join(profile, "library.key")) || (await files.encryptedNames()).length) throw new EncryptedLibraryError();
  const read = async name => { try { return JSON.parse(await files.read(name)); } catch (error) { if (error.code === "ENOENT") return null; throw error; } };
  const saved = await read("library.json");
  if (!saved) return null;
  const store = validateStore(saved), records = store.library.records;
  // After a crash progress.json can be newer than the library.
  const journal = plain(await read("progress.json"));
  if (Number.isSafeInteger(journal.savedAt)) {
    const progress = records.find(record => record.kind === "progress" && record.id === journal.progress?.binding?.progressId);
    if (progress && progress.updatedAt <= journal.savedAt) Object.assign(progress, { updatedAt: journal.savedAt, value: { mediaId: progress.value.mediaId, position: journal.progress.position, duration: journal.progress.duration, completed: journal.progress.completed } });
    const span = journal.history;
    if (typeof span?.id === "string" && records.some(record => record.kind === "media" && record.id === span.value?.mediaId)) {
      const previous = records.find(record => record.id === span.id);
      if (!previous) records.push({ id: span.id, kind: "history", updatedAt: journal.savedAt, value: span.value });
      else if (previous.kind === "history" && previous.value.endedAt < span.value.endedAt) previous.value = span.value;
    }
  }
  const downloads = await readJson(join(profile, "downloads.json"));
  return { store, playback: plain(await read("playback.json")), sleep: plain(await read("sleep.json")), downloads: Array.isArray(downloads) ? downloads : [] };
}

/**
 * Builds `shravanam.db`, `covers` and `subs` in `profile` from the old JSON files of one or more profiles, for example the packaged and the development one.
 * The private files of this device go to `state`. The old files are only read. The database gets its final name in the last step, so an existing `shravanam.db` means that this work is complete and it is not done again.
 * @param {string} profile
 * @param {string[]} [sources]
 * @returns {Promise<MigrationResult>}
 */
export async function migrateStorage(profile, sources = [profile]) {
  const path = join(profile, databaseName), pending = `${path}.pending`;
  if (existsSync(path)) return { created: false, counts: {}, skipped: [] };
  const old = [];
  for (const source of sources) { const data = await readOldProfile(source); if (data) old.push({ source, ...data }); }
  await mkdir(profile, { recursive: true, mode: 0o700 });
  for (const folder of profileFolders) if (folder !== "scripts") await mkdir(join(profile, folder), { recursive: true, mode: 0o700 });
  await mkdir(join(profile, stateFolder), { recursive: true, mode: 0o700 });
  // An interrupted run leaves only these files, and nothing else uses them.
  for (const suffix of ["", "-journal"]) await rm(pending + suffix, { force: true });

  const sql = openLibraryDatabase(pending);
  /** @type {Skipped[]} */
  const skipped = [];
  /** @type {Map<string, Uint8Array | string>} */
  const files = new Map();
  /** @type {Record<string, number>} */
  const counts = {};
  /** The profile that was used last supplies the settings and the queue. */
  const lastUsed = profile => Math.max(0, ...profile.store.library.records.map(record => record.updatedAt));
  const newest = [...old].sort((first, second) => lastUsed(second) - lastUsed(first))[0];
  /** Old recording IDs and rows of each profile. @type {Map<string, Map<string, number>>} */
  const converted = new Map();
  /** @type {import("./library-tables.js").DeviceState} */
  const device = { items: {}, other: [] };
  /** @type {Record<string, any>} */
  const sleepState = {};
  try {
    /** @type {{ media: number, path: string, flags: number, size: number }[]} */
    const ownFiles = [];
    /** @type {{ entry: any, path: string, size: number }[]} */
    const readyDownloads = [];
    for (const { source, downloads } of old) for (const entry of downloads) {
      if (entry?.status !== "ready" || typeof entry.filename !== "string" || isAbsolute(entry.filename) || entry.filename.includes("..")) continue;
      const file = resolve(source, "downloads", entry.filename), size = await stat(file).then(item => item.isFile() ? item.size : 0, () => 0);
      if (size) readyDownloads.push({ entry, path: file, size });
    }
    const downloaded = new Set(readyDownloads.map(item => item.path));
    transaction(sql, () => {
      /** @type {Map<number, number>} */
      const opened = new Map();
      /** @type {number | undefined} */
      let last;
      for (const { source, store, playback, sleep } of old) {
        const bindings = store.bindings, records = store.library.records;
        const mediaIdOf = key => typeof key === "string" && Object.hasOwn(bindings, key) ? bindings[key].mediaId : undefined;
        const sleeps = Object.fromEntries(Object.entries(savedTimelineMarkers(sleep.timelineMarkers)).map(([mediaId, markers]) => [mediaId, markers.filter(marker => marker.kind === "sleep").sort((first, second) => first.createdAt - second.createdAt).map(marker => marker.from ?? marker.time)]));
        const tapeRates = Object.fromEntries(Object.entries(plain(playback.tapeRates)).flatMap(([key, rate]) => { const mediaId = mediaIdOf(key); return mediaId && validTapeRate(rate) ? [[mediaId, rate]] : []; }));
        const result = convertLibrary(sql, store.library, { previous: store.previous?.library ?? null, progressIds: new Set(Object.values(bindings).map(binding => binding.progressId)), sleeps, tapeRates });
        converted.set(source, result.media);
        // Notes of lists have no table; they go to the private files.
        const homeless = homelessRecords(store.library, target => result.media.has(target)).filter(record => !device.other.some(item => item.id === record.id));
        device.other.push(...homeless);
        const kept = new Set(homeless.map(record => record.id));
        skipped.push(...result.skipped.filter(item => !kept.has(item.id)).map(item => ({ ...item, profile: source })));
        for (const file of result.files) if (!files.has(join(file.folder, file.name)) || source === newest.source) files.set(join(file.folder, file.name), file.data);

        for (const binding of Object.values(bindings)) {
          const media = result.media.get(binding.mediaId), record = records.find(item => item.id === binding.mediaId);
          if (media === undefined || record?.kind !== "media" || !binding.path || downloaded.has(resolve(binding.path))) continue;
          ownFiles.push({ media, path: binding.path, flags: record.value.mediaType === "video" ? mediaFileFlags.video : 0, size: record.value.file?.size ?? 0 });
        }
        const playedAt = mediaId => Math.floor(Math.max(0, ...records.filter(item => item.kind === "progress" && item.value.mediaId === mediaId).map(item => item.updatedAt)) / 1000);
        const lists = [...(Array.isArray(playback.recent) ? playback.recent : []), ...(Array.isArray(playback.links) ? playback.links : [])];
        for (const key of [...lists.map(entry => entry?.id), playback.lastId]) {
          const mediaId = mediaIdOf(key), media = mediaId && result.media.get(mediaId);
          if (media) opened.set(media, Math.max(opened.get(media) ?? 0, playedAt(mediaId)));
        }
        if (source !== newest.source) continue;
        last = result.media.get(mediaIdOf(playback.lastId) ?? "");
        // Position 0 is the current recording, 1 is the next one, and earlier ones are below 0.
        const queue = savedPlaybackQueue(playback.queue);
        queue?.mediaIds.forEach((mediaId, idx) => { const media = result.media.get(mediaId); if (media !== undefined) sql.run("INSERT INTO queue VALUES (?, ?)", idx - queue.idx, media); });
      }
      // Startup restores the last opened recording, so it is first in the list.
      if (last !== undefined) opened.set(last, Math.max(...opened.values()) + 1);
      for (const [media, at] of [...opened].sort((first, second) => second[1] - first[1]).slice(0, recentLimit)) sql.run("INSERT INTO recent VALUES (?, ?)", media, at);
      for (const file of ownFiles) sql.run("INSERT OR IGNORE INTO media_file VALUES (?, ?, ?, NULL, ?, ?, ?, ?)", file.media, mediaFileKinds.own, file.flags, fileStatus.ready, file.path, file.size, opened.get(file.media) ?? 0);
      let order = 0;
      const readyIds = new Set(readyDownloads.map(item => item.entry.id)), savedIds = new Set();
      for (const { source, downloads } of old) for (const entry of downloads) {
        const ready = readyDownloads.find(item => item.entry === entry);
        // A ready entry without its file is not a download any more. Only a queued download may start again without the person.
        if (!ready && !["queued", "failed", "paused", "interrupted", "downloading"].includes(entry?.status)) continue;
        // The same download of two profiles is one entry, and a ready file wins.
        if (savedIds.has(entry.id) || !ready && readyIds.has(entry.id)) continue;
        savedIds.add(entry.id);
        saveDownload(sql, profile, ready ? { ...entry, filename: ready.path, bytes: ready.size } : entry, order++, ready || source === profile ? undefined : join(profile, "downloads"));
      }
    });
    if (sql.all("PRAGMA foreign_key_check").length) throw new Error("The new library file has broken links.");
    for (const table of ["media", "listening", "source", "bookmark", "note", "description", "comment", "chapter", "playlist", "playlist_item", "effect_chain", "effect", "deleted", "recent", "queue", "media_file"]) counts[table] = sql.all(`SELECT count(*) AS count FROM ${table}`)[0].count;
    const tables = new LibraryTables(sql);
    tables.load({ settings: defaultSettings, covers: [], subs: [] });
    const timelineMarkers = {}, markers = {};
    for (const { source, store, sleep } of old) {
      const media = converted.get(source) ?? new Map(), present = mediaId => { const row = media.get(mediaId); return row === undefined ? undefined : tables.mediaId(row); };
      for (const [mediaId, list] of Object.entries(savedTimelineMarkers(sleep.timelineMarkers))) { const id = present(mediaId); if (id) timelineMarkers[id] = [...(timelineMarkers[id] ?? []), ...list]; }
      for (const marker of Object.values(savedSleepMarkers(sleep.markers))) { const id = present(marker.mediaId); if (id) markers[id] = { ...marker, mediaId: id }; }
      Object.assign(device.items, tables.feedItems(store.library, media));
    }
    if (newest) {
      Object.assign(sleepState, { ...savedSleepPreferences(newest.sleep), markers, timelineMarkers });
      if (newest.store.sourceFeeds) device.operations = newest.store.sourceFeeds;
    }
  } finally { sql.close(); }
  for (const [name, data] of files) await writeFileAtomic(join(profile, name), data);
  counts.covers = [...files.keys()].filter(name => name.startsWith("covers")).length;
  counts.subs = files.size - counts.covers;
  await writeState(profile, device);
  if (newest) {
    await createLibraryFiles(join(profile, stateFolder)).write("sleep.json", JSON.stringify(sleepState));
    await writeFileAtomic(join(profile, stateFolder, "previous.json"), JSON.stringify(newest.store.previous));
    await copyFile(join(newest.source, "backup.json"), join(profile, stateFolder, "backup.json")).catch(error => { if (error.code !== "ENOENT") throw error; });
    await saveOldSettings(profile, newest.source, newest.playback, sleepState);
  }
  await rename(pending, path);
  return { created: true, counts, skipped };
}

/** Settings of the profile that was used last. A value that config.ini of this profile already has stays when that profile has only the usual value. */
async function saveOldSettings(profile, source, playback, sleep) {
  const config = createConfigFile(profile), { speed, backward, forward, audioOnly, repeat, shuffle, preloadNext } = playback;
  /** @type {import("../src/data/db/config.ts").ConfigChanges} */
  const changes = { Sleep: { FirstDelayMin: sleep.settings.firstMinutes, Voice: sleep.speech.voice === defaultSpeechSettings.voice ? "" : sleep.speech.voice } };
  if (source !== profile) {
    const theirs = createConfigFile(source).read(), usual = readConfig(new IniDocument("config.ini", "")).config;
    for (const section of ["Player", "Hotkeys", "Transcription", "Browser"]) for (const [key, value] of Object.entries(theirs[section])) if (JSON.stringify(value) !== JSON.stringify(usual[section][key])) changes[section] = { ...changes[section], [key]: value };
    // Rules of file names, browser history and reading mode. An existing file of this profile stays.
    await copyFile(join(source, "source-preferences.json"), join(profile, "source-preferences.json"), constants.COPYFILE_EXCL).catch(error => { if (!["ENOENT", "EEXIST"].includes(error.code)) throw error; });
  }
  if ([speed, backward, forward].every(Number.isFinite)) changes.Shared = { Speed: speed, SeekBack: backward, SeekForward: forward };
  changes.Player = { ...changes.Player, Mode: audioOnly === false ? "watch" : "listen", ...(validRepeatMode(repeat) ? { Repeat: repeat } : {}), Shuffle: shuffle === true, ...(typeof preloadNext === "boolean" ? { PreloadNext: preloadNext } : {}) };
  const schedule = plain(plain(await readJson(join(source, "schedule.json"))).value);
  if ([schedule.backup, schedule.count, schedule.days].every(Number.isSafeInteger)) changes.Backup = { EveryMin: schedule.backup, Keep: schedule.count, MaxAgeDays: schedule.days };
  const cache = plain(await readJson(join(source, "media-cache", "settings.json")));
  if (Number.isSafeInteger(cache.limitBytes) && cache.limitBytes >= 0) changes.Cache = { MaxMb: Math.round(cache.limitBytes / 1024 ** 2) };
  const folder = plain(await readJson(join(source, "data-folder.json")));
  if (typeof folder.path === "string" && !/[\0\r\n]/.test(folder.path)) changes.Sync = { Folder: folder.path };
  await config.save(changes);
}

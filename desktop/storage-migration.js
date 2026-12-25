import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { identityKey } from "../src/data/db/codes.ts";
import { convertLibrary } from "../src/data/db/convert.ts";
import { recordingIdentity } from "../src/data/db/identity.ts";
import { fileStatus, mediaFileFlags, mediaFileKinds, mediaFlags, transaction, transferKinds } from "../src/data/db/schema.ts";
import { checkedDownloadFacts } from "../src/download-facts.ts";
import { savedPlaybackQueue } from "../src/playback-queue.ts";
import { savedTimelineMarkers } from "../src/sleep-engine.ts";
import { validTapeRate } from "../src/playback.ts";
import { createConfigFile } from "./config-file.js";
import { databaseName, openLibraryDatabase, profileFolders } from "./library-database.js";
import { createLibraryFiles } from "./library-files.js";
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

/** The row of the recording at an address. A download can exist without a library record, so the row is added when it is missing. @param {Sql} sql */
function mediaAt(sql, url, title, video) {
  const key = identityKey(sql, recordingIdentity(url));
  sql.run("INSERT OR IGNORE INTO media (provider, ext, title, flags) VALUES (?, ?, ?, ?)", key.provider, key.ext, title, video ? mediaFlags.video : 0);
  return sql.all("SELECT id FROM media WHERE provider = ? AND ext = ?", key.provider, key.ext)[0].id;
}

/**
 * Builds `shravanam.db`, `covers` and `subs` in `profile` from the old JSON files of one or more profiles, for example the packaged and the development one.
 * The old files are only read. The database gets its final name in the last step, so an existing `shravanam.db` means that this work is complete and it is not done again.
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
        skipped.push(...result.skipped.map(item => ({ ...item, profile: source })));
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
      for (const { entry, path: file, size } of readyDownloads) {
        const facts = checkedDownloadFacts(entry), media = mediaAt(sql, entry.url, entry.name, !entry.audioOnly), inside = relative(profile, file);
        sql.run("UPDATE media SET duration = ? WHERE id = ? AND duration = 0", Math.round(facts.duration ?? 0), media);
        // A file of the other profile stays in its place, so it has a complete path.
        const saved = inside.startsWith("..") || isAbsolute(inside) ? file : inside.replaceAll("\\", "/");
        sql.run("INSERT OR IGNORE INTO media_file VALUES (?, ?, ?, ?, ?, ?, ?, ?)", media, mediaFileKinds.downloaded, entry.audioOnly ? 0 : mediaFileFlags.video, Math.round((entry.audioOnly ? facts.audioBitrateKbps : facts.height) ?? 0) || null, fileStatus.ready, saved, size, opened.get(media) ?? 0);
      }
      for (const { downloads } of old) for (const entry of downloads) {
        if (!["queued", "failed", "paused", "interrupted"].includes(entry?.status)) continue;
        // Only a queued download may start again without the person.
        sql.run("INSERT OR IGNORE INTO transfer VALUES (?, ?, ?)", transferKinds.download, mediaAt(sql, entry.url, entry.name, !entry.audioOnly), entry.status === "queued" ? fileStatus.waiting : fileStatus.error);
      }
    });
    if (sql.all("PRAGMA foreign_key_check").length) throw new Error("The new library file has broken links.");
    for (const table of ["media", "listening", "source", "bookmark", "note", "description", "comment", "chapter", "playlist", "playlist_item", "effect_chain", "effect", "deleted", "recent", "queue", "media_file", "transfer"]) counts[table] = sql.all(`SELECT count(*) AS count FROM ${table}`)[0].count;
  } finally { sql.close(); }
  for (const [name, data] of files) await writeFileAtomic(join(profile, name), data);
  counts.covers = [...files.keys()].filter(name => name.startsWith("covers")).length;
  counts.subs = files.size - counts.covers;
  if (newest) {
    const { speed, backward, forward, audioOnly } = newest.playback;
    if ([speed, backward, forward].every(Number.isFinite)) await createConfigFile(profile).save({ Shared: { Speed: speed, SeekBack: backward, SeekForward: forward }, Player: { Mode: audioOnly === false ? "watch" : "listen" } });
  }
  await rename(pending, path);
  return { created: true, counts, skipped };
}

import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { mkdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { identityKey } from "../src/data/db/codes.ts";
import { convertLibrary } from "../src/data/db/convert.ts";
import { recordingIdentity } from "../src/data/db/identity.ts";
import { importCounts, joinedFiles } from "../src/data/db/import.ts";
import { fileCodes, mergeSnapshot } from "../src/data/db/exchange.ts";
import { addSleep } from "../src/data/db/listening.ts";
import { clearLibrary, fileMediaId, homelessRecords, LibraryTables, tableProgressId, touchLibrary } from "../src/data/db/records.ts";
import { joinFile as joinFileRows, replaceWithFile } from "../src/data/db/join-file.ts";
import { databaseVersion, DatabaseVersionError, fileStatus, mediaFileFlags, mediaFileKinds, mediaFlags, transaction } from "../src/data/db/schema.ts";
import { keepFileVersions } from "../src/data/db/versions.ts";
import { newSyncState } from "../src/data/causal.ts";
import { canonical, DataError, validateLibrary } from "../src/data/model.ts";
import { checkedDownloadFacts } from "../src/download-facts.ts";
import { mediaKind } from "../src/playback.ts";
import { validRepeatMode } from "../src/playback-modes.ts";
import { manualPlaybackQueueId } from "../src/playback-queue.ts";
import { createConfigFile } from "./config-file.js";
import { databaseName, openLibraryDatabase, openSnapshot } from "./library-database.js";
import { isSiteSource, siteSource } from "./site-media.js";
import { youtubeSource } from "./youtube.js";
import { errorFacts } from "./error-facts.js";

/** @typedef {import("../src/data/model.ts").Library} Library */
/** @typedef {import("../src/data/model.ts").LibraryRecord} LibraryRecord */
/** @typedef {import("../src/data/db/convert.ts").ConvertedFile} ConvertedFile */
/** @typedef {import("../src/data/db/schema.ts").Sql} Sql */
/** @import { LibraryState, SavedCopy } from "./types.d.ts" */
/** @typedef {Awaited<ReturnType<typeof openLibraryTables>>} OpenTables */
/** What this device keeps outside the tables: subscription tasks, lists that the person changed and notes of lists. @typedef {{ operations?: any, items: Record<string, any>, other: LibraryRecord[] }} DeviceState */
/** @typedef {{ media: number, kind: number, flags: number, quality: number | null, status: number, path: string, size: number, used: number }} FileRow */

/** Private files of this device that are not a part of the library. */
export const stateFolder = "state";
const stateName = "feeds.json", previousName = "previous.json";
const recentLimit = 20;
const hash = (/** @type {string} */ text) => createHash("sha256").update(text).digest("hex");
const downloadFailed = "The download is not complete. Check the connection and free space, then retry. / Загрузка не завершена. Проверьте подключение и свободное место, затем повторите.";

/** The device key of an address: the same one that playback and downloads use. @param {string} url */
export function linkSource(url) { try { return youtubeSource(url); } catch (error) { if (isSiteSource(url)) return siteSource(url); throw error; } }
const linkKey = (/** @type {string} */ url) => { try { return linkSource(url).id; } catch { return null; } };
export const downloadId = (/** @type {string} */ sourceId, /** @type {boolean} */ audioOnly, /** @type {string | number} */ quality) => hash(`${sourceId}\0${audioOnly}\0${quality}`);

/** The row of the recording at an address. A download can exist without a library record: its new row has \`changed\` 0. @param {Sql} sql @param {string} url @param {string} title @param {boolean} video @returns {number} */
export function mediaAt(sql, url, title, video) {
  const key = identityKey(sql, recordingIdentity(url));
  sql.run("INSERT OR IGNORE INTO media (provider, ext, title, flags) VALUES (?, ?, ?, ?)", key.provider, key.ext, title, video ? mediaFlags.video : 0);
  return sql.all("SELECT id FROM media WHERE provider = ? AND ext = ?", key.provider, key.ext)[0].id;
}
/**
 * One row for each download. `file` is its complete path, `root` the folder of its profile. `used` is the place in the list, and for a file in Trash the time of its removal.
 * @param {Sql} sql @param {string} profile @param {any} entry @param {number} order @param {string} [folder]
 */
export function saveDownload(sql, profile, entry, order, folder = join(profile, "downloads")) {
  const ready = entry.status === "ready" && typeof entry.filename === "string", file = isAbsolute(entry.filename ?? "") ? entry.filename : join(folder, ready ? entry.filename : entry.id), inside = relative(profile, file);
  const path = inside.startsWith("..") || isAbsolute(inside) ? file : inside.replaceAll("\\", "/"), facts = checkedDownloadFacts(entry);
  const media = mediaAt(sql, entry.url, entry.name, !entry.audioOnly);
  if (facts.duration) sql.run("UPDATE media SET duration = ? WHERE id = ? AND duration = 0", Math.round(facts.duration), media);
  const status = ready ? fileStatus.ready : entry.status === "queued" ? fileStatus.waiting : entry.status === "failed" ? fileStatus.error : entry.status === "paused" ? fileStatus.paused : fileStatus.running;
  const quality = Math.round((ready ? entry.audioOnly ? facts.audioBitrateKbps : facts.height : entry.audioOnly ? 0 : entry.quality) ?? 0) || null;
  sql.run("INSERT OR REPLACE INTO media_file (media, kind, flags, quality, status, path, size, used, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", media, mediaFileKinds.downloaded, (entry.audioOnly ? 0 : mediaFileFlags.video) | (entry.explicit === true ? mediaFileFlags.explicit : 0) | (entry.trashedAt ? mediaFileFlags.trashed : 0), quality, status, path, facts.bytes ?? 0, entry.trashedAt ? Math.floor(entry.trashedAt / 1000) : order, status === fileStatus.error ? entry.error ?? null : null);
  return { media, path };
}

/** @param {string} profile @returns {DeviceState} */
function readState(profile) {
  try { const saved = JSON.parse(readFileSync(join(profile, stateFolder, stateName), "utf8")); return { operations: saved.operations ?? undefined, items: saved.items ?? {}, other: Array.isArray(saved.other) ? saved.other : [] }; }
  catch (error) { if (errorFacts(error).code !== "ENOENT") console.warn("Cannot read the saved subscription tasks; they start again", errorFacts(error).name); return { items: {}, other: [] }; }
}
/** @param {string} profile @param {DeviceState} state */
export const writeState = (profile, state) => writeFileAtomic(join(profile, stateFolder, stateName), JSON.stringify(state));

/**
 * The library of a desktop profile in `shravanam.db`, `covers`, `subs` and `config.ini`.
 * library-store.js keeps the records in memory and owns their rules; this module only loads and saves them.
 * @param {string} profile
 */
export async function openLibraryTables(profile) {
  await mkdir(join(profile, stateFolder), { recursive: true, mode: 0o700 });
  for (const folder of ["covers", "subs"]) mkdirSync(join(profile, folder), { recursive: true, mode: 0o700 });
  const config = createConfigFile(profile), sql = openLibraryDatabase(join(profile, databaseName)), tables = new LibraryTables(sql);
  const downloads = join(profile, "downloads");
  let device = readState(profile), savedState = JSON.stringify(device), savedPrevious = "null", lastRow = 0, savedSettings = "";
  /** Files of this device with the key that playback gives to the same file. @type {{ row: FileRow, path: string, key: string, name: string, size: number, lastModified: number }[]} */
  let present = [];
  const absolute = (/** @type {string} */ path) => isAbsolute(path) ? path : join(profile, path);

  async function findFiles() {
    const rows = /** @type {FileRow[]} */ (sql.all("SELECT * FROM media_file WHERE status = ? AND kind IN (?, ?) AND flags & ? = 0 ORDER BY media", fileStatus.ready, mediaFileKinds.own, mediaFileKinds.downloaded, mediaFileFlags.trashed));
    present = await Promise.all(rows.map(async row => {
      const saved = absolute(row.path);
      try {
        const path = await realpath(saved), info = await stat(path);
        if (!info.isFile() || row.size && info.size !== row.size) throw new Error("changed");
        return { row, path, key: hash(`${path}\0${info.size}\0${info.mtimeMs}`), name: basename(path), size: info.size, lastModified: Math.trunc(info.mtimeMs) };
      } catch { return { row, path: saved, key: hash(`missing\0${saved}`), name: basename(saved), size: row.size, lastModified: 0 }; }
    }));
  }
  /** Texts and covers from the folders. `added` are files that are not written yet. @param {ConvertedFile[]} [added] */
  function parts(added = []) {
    const read = (/** @type {string} */ folder) => readdirSync(join(profile, folder), { withFileTypes: true }).filter(entry => entry.isFile() && !added.some(file => file.folder === folder && file.name === entry.name)).map(entry => entry.name);
    const covers = [...read("covers").map(name => ({ name, data: new Uint8Array(readFileSync(join(profile, "covers", name))) })), ...added.filter(file => file.folder === "covers").map(({ name, data }) => ({ name, data: /** @type {Uint8Array} */ (data) }))];
    const subs = [...read("subs").map(name => ({ name, text: readFileSync(join(profile, "subs", name), "utf8") })), ...added.filter(file => file.folder === "subs").map(({ name, data }) => ({ name, text: String(data) }))];
    const { Speed, SeekBack, SeekForward } = config.read().Shared;
    return { settings: { speed: Speed, backward: SeekBack, forward: SeekForward }, covers, subs, files: new Map(present.filter(file => file.size > 0).map(file => [file.row.media, { name: file.name, size: file.size, lastModified: file.lastModified }])), feedItems: device.items, other: device.other };
  }
  /** Marks of recordings and lists that the person removed. Followed lists read them. Each mark has its own change ID, because an archive with marks can go to another device. @param {Library} library */
  function withMarks(library) {
    const ids = new Set(library.records.map(record => record.id));
    const tombstones = tables.removedIds().filter(item => !ids.has(item.id)).map(item => { const change = `d${hash(canonical(item)).slice(0, 32)}`; return { ...item, revision: { changeId: `${change}-1`, clock: { [change]: 1 } } }; });
    return { schemaVersion: /** @type {1} */ (1), records: library.records, ...(tombstones.length ? { tombstones } : {}) };
  }
  /** A new file replaces the old one as a whole, before the database keeps its record. @param {ConvertedFile[]} files */
  function writeFiles(files) {
    for (const { folder, name, data } of files) { const path = join(profile, folder, name); writeFileSync(`${path}.pending`, data, { mode: 0o600 }); renameSync(`${path}.pending`, path); }
  }
  const removeFiles = (/** @type {{ folder: string, name: string }[]} */ files) => { for (const { folder, name } of files) rmSync(join(profile, folder, name), { force: true }); };
  async function saveState() {
    const text = JSON.stringify(device);
    if (text !== savedState) { await writeState(profile, device); savedState = text; }
  }
  /** @param {SavedCopy | null} previous */
  async function savePrevious(previous) {
    const text = JSON.stringify(previous);
    if (text !== savedPrevious) { await writeFileAtomic(join(profile, stateFolder, previousName), text); savedPrevious = text; }
  }
  async function readPrevious() {
    try {
      const text = await readFile(join(profile, stateFolder, previousName), "utf8"), saved = JSON.parse(text);
      savedPrevious = text;
      if (saved === null) return null;
      validateLibrary(saved.library);
      if (!Number.isSafeInteger(saved.createdAt)) throw new DataError("format");
      return { createdAt: saved.createdAt, library: saved.library };
    } catch (error) { if (errorFacts(error).code !== "ENOENT") console.warn("Cannot read the copy of the library before the last change", errorFacts(error).name); return null; }
  }

  /** The paths of own files follow the device links of the library. @param {LibraryState} draft @param {(mediaId: string) => number | undefined} mediaRow */
  function saveFiles(draft, mediaRow) {
    const known = new Set(sql.all("SELECT path FROM media_file WHERE kind = ?", mediaFileKinds.downloaded).map(row => absolute(row.path))), wanted = new Map();
    for (const binding of Object.values(draft.bindings)) {
      const media = binding.path && mediaRow(binding.mediaId);
      if (media === undefined || !binding.path || known.has(binding.path) || binding.path.startsWith(downloads + sep)) continue;
      wanted.set(`${media}\0${binding.path}`, { media, path: binding.path });
    }
    for (const row of sql.all("SELECT media, path FROM media_file WHERE kind = ?", mediaFileKinds.own)) {
      if (!wanted.delete(`${row.media}\0${row.path}`)) sql.run("DELETE FROM media_file WHERE media = ? AND path = ?", row.media, row.path);
    }
    for (const { media, path } of wanted.values()) {
      let size = 0;
      try { size = statSync(path).size; } catch { /* The file can be on a drive that is not connected now. */ }
      sql.run("INSERT OR REPLACE INTO media_file (media, kind, flags, status, path, size) VALUES (?, ?, ?, ?, ?, ?)", media, mediaFileKinds.own, mediaKind(path) === "video" ? mediaFileFlags.video : 0, fileStatus.ready, path, size);
    }
  }

  /** The complete state for library-store.js. @returns {Promise<LibraryState>} */
  async function load() {
    await findFiles();
    const library = withMarks(tables.load(parts()));
    validateLibrary(library);
    const urls = new Map(library.records.flatMap(record => record.kind === "source" ? [[record.id, record.value.url]] : [])), used = new Set(library.records.flatMap(record => record.kind === "progress" ? [record.value.mediaId] : []));
    /** @type {Record<string, { mediaId: string, progressId: string, path?: string, source?: string }>} */
    const bindings = {};
    for (const record of library.records) {
      const url = record.kind === "media" && used.has(record.id) && record.value.sourceId ? urls.get(record.value.sourceId) : undefined, key = url && linkKey(url);
      if (key) bindings[key] = { mediaId: record.id, progressId: tableProgressId(record.id), source: url };
    }
    for (const file of present) { const mediaId = tables.mediaId(file.row.media); if (mediaId && used.has(mediaId)) bindings[file.key] = { mediaId, progressId: tableProgressId(mediaId), path: file.path }; }
    return { version: 1, identity: { prefix: `d${randomBytes(16).toString("hex")}`, counter: 0, generation: 0, revision: 0 }, library, bindings, previous: await readPrevious(), migrated: true, sync: newSyncState(), ...(device.operations ? { sourceFeeds: device.operations } : {}) };
  }
  /** Saves the difference of two states. The draft gets the marks of removed recordings. @param {LibraryState} before @param {LibraryState} draft */
  async function save(before, draft) {
    await savePrevious(draft.previous);
    const changes = tables.save(before.library, draft.library, (result, mediaRow) => { writeFiles(result.write); saveFiles(draft, mediaRow); });
    removeFiles(changes.remove);
    device = { ...(draft.sourceFeeds ? { operations: draft.sourceFeeds } : {}), items: changes.feedItems, other: changes.other };
    await saveState();
    draft.library = withMarks(draft.library);
  }

  /** Files that the converted library adds. A recording keeps one cover. @param {ConvertedFile[]} files @param {boolean} replace */
  function newFiles(files, replace) {
    const saved = /** @type {const} */ (["covers", "subs"]).flatMap(folder => readdirSync(join(profile, folder)).map(name => ({ folder, name })));
    return joinedFiles(files, saved, replace);
  }
  /** Converts a library of other IDs into the tables. The caller owns the transaction. @param {Library} incoming @param {"saved" | "incoming"} prefer */
  function convert(incoming, prefer) {
    const result = convertLibrary(sql, incoming, { prefer }), { write, remove } = newFiles(result.files, prefer === "incoming");
    const known = new Set(device.other.map(record => record.id)), other = [...device.other, ...homelessRecords(incoming, target => result.media.has(target)).filter(record => !known.has(record.id))];
    return { result, write, remove, other };
  }
  /** What an import adds. Nothing is saved. @param {Library} incoming @param {Library} current */
  function preview(incoming, current) {
    sql.exec("BEGIN IMMEDIATE");
    try {
      const { write } = convert(incoming, "incoming");
      return importCounts(current, new LibraryTables(sql).load(parts(write)));
    } finally { sql.exec("ROLLBACK"); }
  }
  /** Adds another library. The settings of the preferred side stay. @param {Library} incoming @param {boolean} preferIncoming @param {{ createdAt: number, library: Library }} previous */
  async function merge(incoming, preferIncoming, previous) {
    await savePrevious(previous);
    const changes = transaction(sql, () => { const next = convert(incoming, preferIncoming ? "incoming" : "saved"); writeFiles(next.write); return next; });
    removeFiles(changes.remove);
    device = { ...device, other: changes.other };
    await saveState();
    if (preferIncoming) await saveSettings(changes.result.settings);
    return load();
  }
  /** Makes the library equal to a copy of it. Recordings of other downloads stay. @param {Library} snapshot @param {{ createdAt: number, library: Library }} previous */
  async function replace(snapshot, previous) {
    await savePrevious(previous);
    device = { ...device, items: {}, other: [] };
    const changes = transaction(sql, () => {
      const latest = sql.all("SELECT max(changed) AS latest FROM (SELECT changed FROM media UNION ALL SELECT changed FROM playlist UNION ALL SELECT changed FROM source UNION ALL SELECT changed FROM note UNION ALL SELECT changed FROM bookmark UNION ALL SELECT changed FROM segment UNION ALL SELECT changed FROM chapter UNION ALL SELECT changed FROM comment UNION ALL SELECT changed FROM description)")[0].latest ?? 0;
      clearLibrary(sql);
      const next = convert(snapshot, "incoming"), kept = new Set(next.result.media.values());
      for (const { id } of sql.all("SELECT id FROM media WHERE id NOT IN (SELECT media FROM media_file WHERE kind = ?)", mediaFileKinds.downloaded)) if (!kept.has(id)) sql.run("DELETE FROM media WHERE id = ?", id);
      // Later than each change that is replaced now, also when that change came from a device whose clock is ahead.
      touchLibrary(sql, Math.max(Date.now(), (latest + 1) * 1000));
      writeFiles(next.write);
      return next;
    });
    const written = new Set(changes.write.map(file => `${file.folder}/${file.name}`));
    for (const folder of ["covers", "subs"]) removeFiles(readdirSync(join(profile, folder)).filter(name => !written.has(`${folder}/${name}`)).map(name => ({ folder, name })));
    device.other = changes.other;
    await load();
    device.items = tables.feedItems(snapshot, changes.result.media);
    await saveState();
    await saveSettings(changes.result.settings);
    return load();
  }
  /** @param {import("../src/data/model.ts").PlaybackSettings | null} settings */
  async function saveSettings(settings) { if (settings) await config.save({ Shared: { Speed: settings.speed, SeekBack: settings.backward, SeekForward: settings.forward } }); }

  /**
   * Joins the libraries of other devices. Each one is a complete step: when the result is not a valid library, its changes are taken back.
   * @param {{ device: string, bytes: Uint8Array }[]} snapshots @param {string} [openId] The recording that is open in the player.
   */
  function mergeSnapshots(snapshots, openId) {
    let changed = false;
    /** @type {{ device: string, error: unknown }[]} */
    const failed = [];
    for (const { device: name, bytes } of snapshots) {
      /** @type {ReturnType<typeof openSnapshot> | undefined} */
      let other;
      try {
        const opened = other = openSnapshot(bytes);
        const joined = transaction(sql, () => { const result = mergeSnapshot(sql, opened, openId === undefined ? undefined : tables.mediaRow(openId)); if (result) validateLibrary(withMarks(new LibraryTables(sql).load(parts()))); return result; });
        changed ||= joined;
      } catch (error) { failed.push({ device: name, error }); }
      finally { other?.close(); }
    }
    return { changed, failed };
  }
  /**
   * Joins a library file that the person opened, in the form of a database that the page made from it. With `check` nothing changes: `changed` stays false and `differs` says whether the join would change the library.
   * With `replace` the library becomes equal to the file; its settings replace the current ones when the person chose this, and without `everywhere` the exchange goes on pause while a folder is chosen.
   * Before an applied join `previous` becomes the recovery copy. @param {Uint8Array} bytes @param {import("../src/data/db/join-file.ts").JoinFileOptions} options @param {string | undefined} openId
   * @param {{ createdAt: number, library: import("../src/data/model.ts").Library } | null} previous
   */
  async function joinFile(bytes, options, openId, previous) {
    const other = openSnapshot(bytes), revive = options.revive ? Math.floor(Date.now() / 1000) : undefined;
    try {
      const version = other.all("PRAGMA user_version")[0].user_version;
      if (version > databaseVersion) throw new DatabaseVersionError(version);
      if (version !== databaseVersion || other.all("PRAGMA quick_check(1)")[0].quick_check !== "ok") throw new DataError("format");
      /** @param {boolean} keep */
      const run = keep => {
        sql.exec("BEGIN IMMEDIATE");
        try {
          const keepRow = openId === undefined ? undefined : tables.mediaRow(openId);
          const result = options.replace ? replaceWithFile(sql, other, { everywhere: options.replace.everywhere, now: Date.now(), keep: keepRow }) : joinFileRows(sql, other, { keep: keepRow, revive });
          if (result.changed) validateLibrary(withMarks(new LibraryTables(sql).load(parts())));
          sql.exec(keep && result.changed ? "COMMIT" : "ROLLBACK");
          return result;
        } catch (error) { sql.exec("ROLLBACK"); throw error; }
      };
      const checked = run(false);
      if (options.check || !checked.changed) return { changed: false, differs: checked.changed, counts: checked.counts };
      // The recovery copy is written first: a join without it does not start.
      if (previous) await savePrevious(previous);
      const applied = run(true);
      if (applied.changed && options.replace) {
        const { Sync } = config.read();
        await saveSettings(options.replace.settings);
        if (!options.replace.everywhere && (Sync.Folder || Sync.WebdavUrl)) await config.save({ Sync: { Hold: true } });
      }
      return { changed: applied.changed, differs: applied.changed, counts: applied.counts };
    } finally { other.close(); }
  }
  /** Writes covers and subtitles of other devices and gives the written ones. A file that would break the library is left out. @param {ConvertedFile[]} files @returns {ConvertedFile[]} */
  function acceptFiles(files) {
    if (!files.length) return [];
    try { validateLibrary(withMarks(new LibraryTables(sql).load(parts(files)))); }
    catch { const middle = files.length >> 1; return middle ? [...acceptFiles(files.slice(0, middle)), ...acceptFiles(files.slice(middle))] : []; }
    writeFiles(files);
    return files;
  }
  /** Keeps subtitle files that lost a conflict of the exchange as other versions. @param {import("../src/data/db/versions.ts").FileVersion[]} items */
  function keepVersions(items) { transaction(sql, () => keepFileVersions(sql, items)); }
  /** Queue, recent recordings and player settings in the form that media.js uses. */
  const playback = {
    read() {
      const { Shared, Player } = config.read(), opened = sql.all("SELECT media.id, media.title, recent.opened FROM recent JOIN media ON media.id = recent.media ORDER BY recent.opened DESC");
      /** @type {Record<string, string>} */
      const sourceBindings = {};
      const recent = [], links = [], urls = new Map();
      let lastId = null;
      for (const row of sql.all("SELECT media.id, provider.url_template, media.ext, media.title FROM media JOIN provider ON provider.id = media.provider WHERE provider.url_template IS NOT NULL")) urls.set(row.id, row.url_template.replace("{ext}", () => row.ext));
      for (const file of present) { const url = urls.get(file.row.media), key = url && linkKey(url); if (key) sourceBindings[file.key] = key; }
      for (const row of opened) {
        const file = present.find(item => item.row.media === row.id && mediaKind(item.name)), url = urls.get(row.id), key = url && linkKey(url);
        if (file) recent.push({ id: file.key, path: file.path, name: file.name, kind: mediaKind(file.name), ...(file.row.kind === mediaFileKinds.downloaded ? { title: row.title.slice(0, 300) } : {}) });
        else if (key) links.unshift({ id: key, url: linkSource(url).url, name: row.title });
        lastId ??= file?.key ?? key ?? null;
      }
      const queue = sql.all("SELECT pos, media FROM queue ORDER BY pos").map(row => ({ pos: row.pos, mediaId: tables.mediaId(row.media) })).filter(row => row.mediaId);
      const value = { speed: Shared.Speed, backward: Shared.SeekBack, forward: Shared.SeekForward, audioOnly: Player.Mode !== "watch", lastId, repeat: validRepeatMode(Player.Repeat) ? Player.Repeat : "off", shuffle: Player.Shuffle, preloadNext: Player.PreloadNext, queue: queue.length ? { id: manualPlaybackQueueId, mediaIds: queue.map(row => row.mediaId), idx: queue.filter(row => row.pos <= 0).length - 1 } : null, positions: {}, tapeRates: {}, sourceBindings, recent, links };
      savedSettings = settingsText(value);
      return value;
    },
    /** @param {any} value @param {(key: string) => string | undefined} mediaIdOf */
    async write(value, mediaIdOf) {
      const row = (/** @type {string | undefined} */ mediaId) => mediaId === undefined ? undefined : tables.mediaRow(mediaId), last = row(mediaIdOf(value.lastId ?? ""));
      const newest = [...value.recent.map((/** @type {{ id: string }} */ entry) => entry.id), ...value.links.map((/** @type {{ id: string }} */ entry) => entry.id).reverse()].flatMap(key => row(mediaIdOf(key)) ?? []), wanted = new Set([...(last === undefined ? [] : [last]), ...newest]);
      const queue = value.queue ? value.queue.mediaIds.flatMap((/** @type {string} */ mediaId, /** @type {number} */ idx) => { const media = row(mediaId); return media === undefined ? [] : [{ pos: idx - value.queue.idx, media }]; }) : [];
      transaction(sql, () => {
        const saved = sql.all("SELECT media, opened FROM recent ORDER BY opened DESC"), known = new Set(saved.map(item => item.media));
        for (const { media } of saved) if (!wanted.has(media)) sql.run("DELETE FROM recent WHERE media = ?", media);
        // The recording that plays now is always the newest one, also when the clock of the computer was set back.
        const now = Math.max(Math.floor(Date.now() / 1000), (saved[0]?.opened ?? 0) + 1);
        [...wanted].forEach((media, idx) => { if (media !== last && !known.has(media)) sql.run("INSERT INTO recent VALUES (?, ?)", media, now - 1 - idx); });
        if (last !== undefined && sql.all("SELECT media FROM recent ORDER BY opened DESC LIMIT 1")[0]?.media !== last) sql.run("INSERT OR REPLACE INTO recent VALUES (?, ?)", last, now);
        sql.run("DELETE FROM recent WHERE media NOT IN (SELECT media FROM recent ORDER BY opened DESC LIMIT ?)", recentLimit * 2);
        if (canonical(sql.all("SELECT pos, media FROM queue ORDER BY pos")) !== canonical(queue)) { sql.run("DELETE FROM queue"); for (const item of queue) sql.run("INSERT INTO queue VALUES (?, ?)", item.pos, item.media); }
      });
      const text = settingsText(value);
      if (text === savedSettings) return;
      await config.save({ Shared: { Speed: value.speed, SeekBack: value.backward, SeekForward: value.forward }, Player: { Mode: value.audioOnly ? "listen" : "watch", Repeat: value.repeat, Shuffle: value.shuffle, PreloadNext: value.preloadNext } });
      savedSettings = text;
    },
  };
  /** @param {any} value */
  const settingsText = value => JSON.stringify([value.speed, value.backward, value.forward, value.audioOnly, value.repeat, value.shuffle, value.preloadNext]);

  /** The list of downloads in the form that downloads.js uses. The requested quality is a part of the folder name of a download. */
  const downloadIndex = {
    read() {
      const rows = sql.all("SELECT media_file.*, media.title, media.duration, media.ext, provider.url_template FROM media_file JOIN media ON media.id = media_file.media JOIN provider ON provider.id = media.provider WHERE media_file.kind = ? ORDER BY media_file.used", mediaFileKinds.downloaded);
      return rows.flatMap(row => {
        const parts = absolute(row.path).split(/[\\/]/), at = parts.findLastIndex((/** @type {string} */ part) => /^[a-f0-9]{64}$/.test(part)), id = parts[at], audioOnly = (row.flags & mediaFileFlags.video) === 0;
        let source;
        try { source = linkSource(row.url_template.replace("{ext}", () => row.ext)); } catch { return []; }
        const quality = [480, 720, 1080].find(value => downloadId(source.id, audioOnly, value) === id);
        if (quality === undefined) { console.warn("A saved download has an unknown folder and is not shown"); return []; }
        const ready = row.status === fileStatus.ready, folder = parts.slice(0, at).join(sep);
        const facts = ready ? checkedDownloadFacts({ bytes: row.size || undefined, duration: row.duration || undefined, ...(audioOnly ? { audioBitrateKbps: row.quality ?? undefined } : { height: row.quality ?? undefined }) }) : {};
        return [{ id, url: source.url, name: row.title.slice(0, 300), audioOnly, quality, ...(ready ? { filename: parts.slice(at).join("/") } : {}), ...(resolve(folder) === resolve(downloads) ? {} : { folder }), status: ready ? "ready" : row.status === fileStatus.waiting ? "queued" : row.status === fileStatus.error ? "failed" : row.status === fileStatus.paused ? "paused" : "interrupted", ...(row.status === fileStatus.error ? { error: row.error ?? downloadFailed } : {}), ...((row.flags & mediaFileFlags.explicit) ? { explicit: true } : {}), ...((row.flags & mediaFileFlags.trashed) ? { trashedAt: row.used * 1000 } : {}), ...facts }];
      });
    },
    /** @param {any[]} entries */
    write(entries) {
      transaction(sql, () => {
        const old = sql.all("SELECT media, path FROM media_file WHERE kind = ?", mediaFileKinds.downloaded), paths = new Set(entries.map((entry, idx) => saveDownload(sql, profile, entry, idx, entry.folder)).map(({ media, path }) => `${media}\0${path}`));
        for (const { media, path } of old) if (!paths.has(`${media}\0${path}`)) sql.run("DELETE FROM media_file WHERE media = ? AND path = ?", media, path);
        // A row that only a removed download used is not needed.
        for (const media of new Set(old.map(item => item.media))) sql.run("DELETE FROM media WHERE id = ? AND changed = 0 AND id NOT IN (SELECT media FROM media_file)", media);
      });
    },
  };

  return {
    config, load, save, preview, merge, replace, playback, downloadIndex, mergeSnapshots, joinFile, acceptFiles, keepVersions, removeFiles,
    /** The library that other devices get. */
    snapshot: () => sql.snapshot(),
    fileCodes: () => fileCodes(sql),
    /** Recordings with their ready files on this device: own files first, then downloads, audio before video. */
    mediaFiles() {
      const files = new Map();
      for (const row of sql.all("SELECT media, path, size FROM media_file WHERE status = ? AND kind IN (?, ?) AND flags & ? = 0 ORDER BY kind, flags & ?", fileStatus.ready, mediaFileKinds.own, mediaFileKinds.downloaded, mediaFileFlags.trashed, mediaFileFlags.video)) files.set(row.media, [...files.get(row.media) ?? [], { path: absolute(row.path), size: row.size }]);
      const rows = /** @type {{ media: number, provider: string, ext: string, title: string }[]} */ (sql.all("SELECT media.id AS media, provider.code AS provider, media.ext, media.title FROM media JOIN provider ON provider.id = media.provider WHERE media.changed > 0 AND media.flags & ? = 0", mediaFlags.trashed));
      return { items: rows.map(row => ({ ...row, files: /** @type {{ path: string, size: number }[]} */ (files.get(row.media) ?? []) })), renamed: fileCodes(sql).renamed };
    },
    /** The record ID of a row. @param {number} row */
    mediaId: row => tables.mediaId(row),
    /** The number of a new file recording. A number is not used again while the application runs. */
    nextMediaId() { lastRow = Math.max(lastRow, tables.lastMediaRow()) + 1; return fileMediaId(lastRow); },
    /** The time of the last change of a recording in its row. @param {string} mediaId @returns {number | undefined} */
    changedAt(mediaId) { const row = tables.mediaRow(mediaId); return row === undefined ? undefined : sql.all("SELECT changed FROM media WHERE id = ?", row)[0]?.changed; },
    /** Keeps the place where the person fell asleep. @param {string} mediaId @param {number} seconds */
    addSleep(mediaId, seconds) {
      const row = tables.mediaRow(mediaId);
      if (row === undefined) return;
      const saved = sql.all("SELECT sleeps FROM listening WHERE media = ?", row)[0]?.sleeps ?? new Uint8Array();
      sql.run("INSERT INTO listening VALUES (?, x'', ?) ON CONFLICT (media) DO UPDATE SET sleeps = excluded.sleeps", row, addSleep(saved, seconds));
    },
    close() { sql.close(); },
  };
}

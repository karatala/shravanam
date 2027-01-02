import { validTapeRate } from "../playback";
import { newSyncState } from "./causal";
import type { LibraryChange } from "./android-change";
import { OpeningFacts } from "./opening-facts";
import { playerChanges, readAndroidRecords, type AndroidRecords, type PlayerValues } from "./android-records";
import { codeFileName, identityKey, itemCode, originalFile, itemUrl } from "./db/codes";
import { convertLibrary, type ConvertedFile } from "./db/convert";
import { leftReasons, recordsLeft, usableLibrary, usableRecords, type LeftRecord } from "./db/earlier";
import { limitProblem } from "../exchange-limits";
import { keepFileVersions, type FileVersion } from "./db/versions";
import { fileCodes, fileOwnerTitle, fillSnapshot, mergeSnapshot } from "./db/exchange";
import { recordingIdentity } from "./db/identity";
import { joinFile, replaceWithFile, type JoinCounts, type JoinFileOptions } from "./db/join-file";
import { importCounts, joinedFiles } from "./db/import";
import { addressMediaId, clearLibrary, fileMediaId, homelessRecords, LibraryTables, tableProgressId } from "./db/records";
import { databaseVersion, DatabaseVersionError, fileStatus, mediaFileFlags, mediaFileKinds, mediaFlags, openSchema, transaction, type Sql } from "./db/schema";
import { recordingCover, recordingMediaId } from "../recording-cover";
import { primaryRecords } from "../library";
import { inferRecordingAlbum, playlistTitlesByMedia, playlistTrackTitle } from "../playlist-view";
import { trashedRecordingIds } from "../recording-trash";
import { canonical, DataError, MAX_TIMED_TEXT_BYTES, validateLibrary, type FileIdentity, type Library, type LibraryRecord, type PlaybackSettings } from "./model";

export type TableFolder = "covers" | "subs" | "incoming-covers" | "incoming-subs";
export type TableFiles = { list(folder: TableFolder): string[]; bytes(folder: TableFolder, name: string): Uint8Array; text(folder: TableFolder, name: string): string; write(folder: TableFolder, name: string, data: Uint8Array | string): void; remove(folder: TableFolder, name: string): void };
/** A file of a recording that the Java owners keep: an opened file, a download or a cached stream. */
export type DeviceFile = { key: string; url?: string; title: string; kind: "own" | "downloaded" | "cache"; video: boolean; quality?: number; status: "waiting" | "ready" | "running" | "error"; path: string; size: number; /** Seconds: the last use of a cached file, or the time when a downloaded file went to Trash. */ used: number; trashed?: boolean };
type SourceFeeds = Record<string, unknown>;
export type StoredRecords = AndroidRecords & { sourceFeeds?: SourceFeeds };
/** Facts that only this device keeps. Recordings are named by their rows, because the IDs of some records change when the library is opened again. */
type DeviceState = {
  deviceId: string; bindings: Record<string, number>; preferred: [number, string][]; purged: string[]; omitted: Record<string, string>; pending: PlayerValues | null; markers: string[];
  files: [number, FileIdentity][]; items: NonNullable<Parameters<LibraryTables["load"]>[0]["feedItems"]>; other: LibraryRecord[]; operations?: SourceFeeds;
};
export type TableState = { state: string; previous: string };
export type OtherSnapshot = { device: string; open(): Sql; close(): void };

/** The old library without the records that break a rule. */
function readEarlierRecords(text: string): { store: StoredRecords; left: LeftRecord[]; superseded: LeftRecord[]; lostCopy: boolean } {
  try { const store = readAndroidRecords(text) as StoredRecords, { library, left, superseded } = usableRecords(store.library, true); return { store: { ...store, library }, left, superseded, lostCopy: false }; }
  catch (error) {
    if (!(error instanceof DataError)) throw error;
    const store = JSON.parse(text) as StoredRecords;
    if (!store?.bindings) throw error;
    const { library, left, superseded } = usableRecords(store.library), lostCopy = Boolean(store.previous) && !usableLibrary(store.previous!.library);
    return { store: readable({ ...store, library, previous: lostCopy ? null : store.previous, omitted: store.omitted ?? {} }), left, superseded, lostCopy };
  }
}
/** The positions that wait for the player are used only with a correct revision. */
const readable = (store: StoredRecords): StoredRecords => store.pending?.expectedRevision === undefined || /^r[0-9]{1,20}$/.test(store.pending.expectedRevision) ? store : { ...store, pending: null };

/**
 * The library of the Android application in `shravanam.db`, `covers` and `subs`. The Java owner saves each new state here.
 * After `rest` the contents of covers and subtitles and the copy before the last replacement are only in their files.
 */
export class AndroidTables {
  private tables: LibraryTables;
  private library: Library = { schemaVersion: 1, records: [] };
  private state: DeviceState = { deviceId: "", bindings: {}, preferred: [], purged: [], omitted: {}, pending: null, markers: [], files: [], items: {}, other: [] };
  /** undefined: only the file of the owner has it. */
  private previous: AndroidRecords["previous"] | undefined = null;
  private bindings: StoredRecords["bindings"] = {};
  private waiting: StoredRecords["pending"] = null;

  /** The limit of all subtitles and transcripts of this library; the Android runtime sets ANDROID_TIMED_TEXT_BYTES (model.ts). */
  static timedTextLimit = MAX_TIMED_TEXT_BYTES;
  constructor(private sql: Sql, private files: TableFiles, private hash: (text: string) => string, private savedPrevious: () => string = () => "null") { openSchema(sql); this.tables = new LibraryTables(sql); }

  /** Opens the saved library. `saved` is null when the device facts are lost: the library itself is then still complete. `facts` has the slow work that the last opening did already. */
  open(saved: TableState | null, deviceId: string, settings: PlaybackSettings, facts = new OpeningFacts(null, this.hash)): string {
    this.state.deviceId = deviceId;
    if (saved) {
      try { const state = JSON.parse(saved.state) as DeviceState; if (/^d[a-f0-9]{32}$/.test(state.deviceId)) this.state = { ...this.state, ...state }; } catch { /* The next change writes a complete state again. */ }
      try { const previous = JSON.parse(saved.previous) as AndroidRecords["previous"]; if (previous) facts.previous(saved.previous, () => { validateLibrary(previous.library); }); this.previous = previous; } catch { this.previous = null; }
    }
    return JSON.stringify(this.load(settings, facts));
  }

  private recovery() { return this.previous === undefined ? this.previous = JSON.parse(this.savedPrevious()) as AndroidRecords["previous"] : this.previous; }
  private keep(store: StoredRecords) { this.library = store.library; this.bindings = store.bindings; this.waiting = store.pending; }

  /** Leaves in memory only what has no file. The owner calls it after its files have the last state. */
  rest() { this.library = { ...this.library, records: this.library.records.map(record => this.tables.light(record)) }; this.previous = undefined; }
  /** Records of one recording with the complete texts or covers. */
  private recording(mediaId: string, kind: "text" | "image"): Library {
    const media = this.library.records.find(record => record.id === mediaId && record.kind === "media"), ids = media?.kind === "media" ? [mediaId, media.value.sourceId] : [];
    return { schemaVersion: 1, records: this.library.records.flatMap(record => ids.includes(record.id) || record.kind === kind && ids.includes(record.value.targetId) ? [this.tables.full(record, this.files)] : []) };
  }
  /** The saved cover of a recording, or the public address of its YouTube picture. `key` is the native key of the recording. */
  cover(key: string, url?: string): string | null {
    const mediaId = recordingMediaId(this.library, { mediaId: this.bindings[key]?.mediaId, url });
    return recordingCover(mediaId ? this.recording(mediaId, "image") : null, { mediaId, url }) ?? null;
  }
  /** The title and the playlist of a recording as the Player shows them (recording-card.ts), for the notification. `queueId` is the playlist that plays. */
  shownTitle(key: string, url?: string, queueId = ""): { title: string; album: string } | null {
    const mediaId = recordingMediaId(this.library, { mediaId: this.bindings[key]?.mediaId, url }), records = primaryRecords(this.library), media = records.find(record => record.id === mediaId);
    if (!mediaId || media?.kind !== "media") return null;
    const queue = records.find(record => record.kind === "playlist" && record.id === queueId && record.value.mediaIds.includes(mediaId));
    const album = media.value.album || inferRecordingAlbum(media.value.title, playlistTitlesByMedia(records).get(mediaId)) || (queue?.kind === "playlist" ? queue.value.title : "");
    return { title: album ? playlistTrackTitle(media.value.title, album) : media.value.title, album };
  }
  captions(key: string) { const mediaId = this.bindings[key]?.mediaId ?? ""; return { mediaId, library: this.recording(mediaId, "text") }; }
  /** Recordings that the queue can play: all without the ones in Trash. */
  playable(): string[] { const trashed = trashedRecordingIds(this.library); return this.library.records.flatMap(record => record.kind === "media" && !trashed.has(record.id) ? [record.id] : []); }
  /** Positions of other devices that wait for the player. */
  pending() { return this.waiting; }

  private parts(settings: PlaybackSettings, added: ConvertedFile[] = []) {
    const { files } = this, read = (folder: "covers" | "subs") => files.list(folder).filter(name => !added.some(file => file.folder === folder && file.name === name));
    return {
      settings, feedItems: this.state.items, other: this.state.other, files: new Map(this.state.files),
      covers: [...read("covers").map(name => ({ name, data: files.bytes("covers", name) })), ...added.filter(file => file.folder === "covers").map(({ name, data }) => ({ name, data: data as Uint8Array }))],
      subs: [...read("subs").map(name => ({ name, text: files.text("subs", name) })), ...added.filter(file => file.folder === "subs").map(({ name, data }) => ({ name, text: String(data) }))],
    };
  }

  /** Marks of removed recordings, so that a followed list or the player does not add them again. */
  private withMarks(library: Library): Library {
    const ids = new Set(library.records.map(record => record.id)), purged = this.state.purged.map(key => ({ id: `m-${this.hash(`${this.state.deviceId}:${key}`)}`, kind: "media" as const, deletedAt: 0 }));
    const tombstones = [...this.tables.removedIds(), ...purged].filter(item => !ids.has(item.id)).map(item => { const change = `d${this.hash(canonical(item)).slice(0, 32)}`; return { ...item, revision: { changeId: `${change}-1`, clock: { [change]: 1 } } }; });
    return { schemaVersion: 1, records: library.records, ...(tombstones.length ? { tombstones } : {}) };
  }

  private load(settings: PlaybackSettings, facts?: OpeningFacts): StoredRecords {
    const { state, tables } = this, bindings: AndroidRecords["bindings"] = {}, preferred: Record<string, string> = {};
    this.library = this.withMarks(tables.load({ ...this.parts(settings), ...(facts ? { cues: text => facts.cues(text) } : {}) }));
    const ids = new Map(this.library.records.flatMap(record => { const row = record.kind === "media" ? tables.mediaRow(record.id) : undefined; return row === undefined ? [] : [[row, record.id] as const]; }));
    for (const [key, row] of Object.entries(state.bindings)) { const mediaId = ids.get(row); if (mediaId) bindings[key] = { mediaId, progressId: tableProgressId(mediaId) }; }
    for (const [row, key] of state.preferred) { const mediaId = ids.get(row); if (mediaId) preferred[mediaId] = key; }
    const store: StoredRecords = { deviceId: state.deviceId, library: this.library, previous: this.recovery(), bindings, preferred, pending: state.pending, omitted: { ...state.omitted }, markers: [...state.markers], sync: newSyncState(), ...(state.operations ? { sourceFeeds: state.operations } : {}) };
    this.keep(store);
    return store;
  }

  /** Work that reads the tables again. The caller keeps its records when the result has no new `store`, so the IDs of these records stay valid for the next save. */
  private reread<Result extends { store: string | null }>(settings: PlaybackSettings, work: (before: StoredRecords) => Result): Result {
    const { tables, library, bindings, waiting } = this; let result: Result | undefined;
    this.tables = new LibraryTables(this.sql);
    try { return result = work(this.load(settings)); }
    finally { if (!result?.store) { this.tables = tables; this.library = library; this.bindings = bindings; this.waiting = waiting; } }
  }

  private write(files: ConvertedFile[]) { for (const { folder, name, data } of files) this.files.write(folder, name, data); }
  private saved(): TableState { return { state: JSON.stringify(this.state), previous: JSON.stringify(this.recovery()) }; }

  /** Device facts of a state of the records. A binding without a row is a recording that the person removed for all time. */
  private remember(store: StoredRecords, rowOf: (mediaId: string) => number | undefined, items: DeviceState["items"], other: LibraryRecord[]) {
    const bindings: DeviceState["bindings"] = {}, purged = new Set(this.state.purged);
    for (const [key, { mediaId }] of Object.entries(store.bindings)) { const row = rowOf(mediaId); if (row === undefined) purged.add(key); else { bindings[key] = row; purged.delete(key); } }
    const files = store.library.records.flatMap(record => { const row = record.kind === "media" && record.value.file ? rowOf(record.id) : undefined; return record.kind === "media" && row !== undefined ? [[row, record.value.file!] as [number, FileIdentity]] : []; });
    const preferred = Object.entries(store.preferred ?? {}).flatMap(([mediaId, key]) => { const row = rowOf(mediaId); return row === undefined ? [] : [[row, key] as [number, string]]; });
    this.state = { deviceId: store.deviceId, bindings, preferred, purged: [...purged], omitted: store.omitted, pending: store.pending, markers: store.markers ?? [], files, items, other, ...(store.sourceFeeds ? { operations: store.sourceFeeds } : {}) };
    this.previous = store.previous;
  }

  /** The time of the last playback of each recording. */
  private savePlayed(records: LibraryRecord[], rowOf: (mediaId: string) => number | undefined) {
    for (const record of records) {
      const row = record.kind === "progress" && record.updatedAt > 0 ? rowOf(record.value.mediaId) : undefined;
      if (row !== undefined) this.sql.run("INSERT INTO recent VALUES (?, ?) ON CONFLICT (media) DO UPDATE SET opened = max(opened, excluded.opened)", row, Math.floor(record.updatedAt / 1000));
    }
  }

  /** Saves the difference to the last saved state. */
  save(text: string): TableState { this.store(JSON.parse(text) as StoredRecords); return this.saved(); }
  /** Saves only the named records, so one new bookmark does not read and compare the complete library. The kept records are the state before the change (libraryChange in android-change.ts). The caller writes a changed recovery copy itself. */
  saveChange(text: string): Pick<TableState, "state"> {
    const { records, removed, ...facts } = JSON.parse(text) as LibraryChange, next = new Map(records.map(record => [record.id, record])), gone = new Set(removed), kept: LibraryRecord[] = [];
    for (const record of this.library.records) { if (gone.has(record.id)) continue; kept.push(next.get(record.id) ?? record); next.delete(record.id); }
    this.store({ ...facts, library: { ...this.library, records: [...kept, ...next.values()] } } as StoredRecords);
    this.previous = undefined;
    return { state: JSON.stringify(this.state) };
  }
  private store(store: StoredRecords) {
    const saved = new Map(this.library.records.map(record => [record.id, record])), rowOf = (mediaId: string) => this.tables.mediaRow(mediaId);
    const played = store.library.records.filter(record => record.kind === "progress" && saved.get(record.id) !== record && canonical(saved.get(record.id)?.value ?? null) !== canonical(record.value));
    const changes = this.tables.save(this.library, store.library, (result, mediaRow) => { this.write(result.write); this.savePlayed(played, mediaRow); });
    for (const { folder, name } of changes.remove) this.files.remove(folder, name);
    this.remember(store, rowOf, changes.feedItems, changes.other);
    this.keep(store);
  }

  /**
   * Moves the library of the earlier JSON form into the empty tables, one time. The keys of `facts` are native keys of recordings.
   * `skipped` is the number of records that did not move. `reasons` counts them, other variants of a record that moved, and records that moved without a part, by kind and reason, for the log.
   */
  convert(text: string, facts: { sleeps: Record<string, number[]>; tapeRates: Record<string, number> }, settings: PlaybackSettings): { store: string; skipped: number; reasons: Record<string, number> } & TableState {
    const { store, left, superseded, lostCopy } = readEarlierRecords(text), byMedia = <Value>(values: Record<string, Value>) => Object.fromEntries(Object.entries(values).flatMap(([key, value]) => { const mediaId = store.bindings[key]?.mediaId; return mediaId ? [[mediaId, value]] : []; }));
    const tapeRates = Object.fromEntries(Object.entries(byMedia(facts.tapeRates)).filter(([, rate]) => validTapeRate(rate)));
    const result = transaction(this.sql, () => {
      const next = convertLibrary(this.sql, store.library, { previous: store.previous?.library ?? null, progressIds: new Set(Object.values(store.bindings).map(binding => binding.progressId)), sleeps: byMedia(facts.sleeps), tapeRates, keepGoing: true });
      this.savePlayed(store.library.records, mediaId => next.media.get(mediaId));
      this.write(next.files);
      return next;
    });
    const other = homelessRecords(store.library, target => result.media.has(target));
    this.remember(store, mediaId => result.media.get(mediaId), {}, other);
    left.push(...recordsLeft(store.library, result.skipped, other));
    const reasons = leftReasons([...left, ...superseded]);
    if (result.withoutCommentId) reasons["text:no-comment-id"] = result.withoutCommentId;
    if (lostCopy) reasons["previous:damaged"] = 1;
    // The person did not remove these recordings, so the player can add them again.
    const leftMedia = new Set(left.filter(item => item.kind === "media").map(item => item.id));
    this.state.purged = this.state.purged.filter(key => !leftMedia.has(store.bindings[key]?.mediaId));
    this.load(settings);
    this.state.items = this.tables.feedItems(store.library, result.media);
    return { store: JSON.stringify(this.load(settings)), skipped: left.length, reasons, ...this.saved() };
  }

  /** The row and the ID of a new file recording. `last` is the largest row that this device used, so a removed recording does not give its ID to another one. */
  nextFile(last: number) { const row = Math.max(last, this.tables.lastMediaRow()) + 1; return { row, id: fileMediaId(row) }; }

  /**
   * Adds the library of an archive. Another device has other IDs for the same recordings, so the tables compare addresses and files. The result has the settings only when the archive is preferred.
   * With `check` nothing is saved and only the counts are correct.
   */
  importLibrary(incoming: Library, prefer: "saved" | "incoming", settings: PlaybackSettings, check = false, revision?: string): { added: number; conflicts: number; duplicates: number; settings: PlaybackSettings | null; store: string | null } & Partial<TableState> {
    return this.reread(settings, before => this.addLibrary(before, incoming, prefer, settings, check, revision));
  }
  private addLibrary(before: StoredRecords, incoming: Library, prefer: "saved" | "incoming", settings: PlaybackSettings, check: boolean, revision?: string): ReturnType<AndroidTables["importLibrary"]> {
    const { sql, files } = this, saved = (["covers", "subs"] as const).flatMap(folder => files.list(folder).map(name => ({ folder, name })));
    let result: ReturnType<typeof convertLibrary>, changes: ReturnType<typeof joinedFiles>, counts: ReturnType<typeof importCounts>;
    sql.exec("BEGIN IMMEDIATE");
    try {
      result = convertLibrary(sql, incoming, { prefer });
      changes = joinedFiles(result.files, saved, prefer === "incoming");
      const next = this.withMarks(new LibraryTables(sql).load(this.parts(settings, changes.write)));
      validateLibrary(next, AndroidTables.timedTextLimit);
      counts = importCounts(before.library, next);
      if (!check && counts.added + counts.conflicts) this.write(changes.write);
    } catch (error) { sql.exec("ROLLBACK"); throw error; }
    if (check || !(counts.added + counts.conflicts)) { sql.exec("ROLLBACK"); return { ...counts, settings: null, store: null }; }
    sql.exec("COMMIT");
    for (const { folder, name } of changes.remove) files.remove(folder, name);
    const known = new Set(this.state.other.map(record => record.id));
    this.state.other = [...this.state.other, ...homelessRecords(incoming, target => result.media.has(target)).filter(record => !known.has(record.id))];
    this.previous = { createdAt: Date.now(), library: before.library };
    return { ...counts, settings: prefer === "incoming" ? result.settings : null, store: this.reload(before, prefer === "incoming" && result.settings || settings, revision), ...this.saved() };
  }

  /** The files of this device. The Java owners of opened files, downloads and the cache keep the working state; the table gives it to the common rules. */
  saveFiles(entries: DeviceFile[]) {
    const { sql } = this, kinds = { own: mediaFileKinds.own, downloaded: mediaFileKinds.downloaded, cache: mediaFileKinds.cache }, states = { waiting: fileStatus.waiting, ready: fileStatus.ready, running: fileStatus.running, error: fileStatus.error };
    const saved = new Map(sql.all<{ media: number; path: string }>("SELECT media, kind, flags, quality, status, path, size, used FROM media_file").map(row => [`${row.media}\0${row.path}`, row]));
    transaction(sql, () => {
      for (const entry of entries) {
        let media: number | undefined = this.state.bindings[entry.key] ?? (entry.url ? this.tables.mediaRow(addressMediaId(entry.url)) : undefined);
        if (media === undefined && entry.url && entry.kind === "downloaded") {
          const key = identityKey(sql, recordingIdentity(entry.url));
          sql.run("INSERT OR IGNORE INTO media (provider, ext, title, flags) VALUES (?, ?, ?, ?)", key.provider, key.ext, entry.title, entry.video ? mediaFlags.video : 0);
          media = sql.all<{ id: number }>("SELECT id FROM media WHERE provider = ? AND ext = ?", key.provider, key.ext)[0].id;
        }
        if (media === undefined) continue;
        const place = `${media}\0${entry.path}`, row = { media, kind: kinds[entry.kind], flags: (entry.video ? mediaFileFlags.video : 0) | (entry.trashed ? mediaFileFlags.trashed : 0), quality: entry.quality ?? null, status: states[entry.status], path: entry.path, size: entry.size, used: entry.used }, old = saved.get(place);
        saved.delete(place);
        if (!old || canonical(old) !== canonical(row)) sql.run("INSERT OR REPLACE INTO media_file (media, kind, flags, quality, status, path, size, used) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", row.media, row.kind, row.flags, row.quality, row.status, row.path, row.size, row.used);
      }
      for (const { media, path } of saved.values()) { sql.run("DELETE FROM media_file WHERE media = ? AND path = ?", media, path); sql.run("DELETE FROM media WHERE id = ? AND changed = 0 AND id NOT IN (SELECT media FROM media_file)", media); }
    });
  }

  /** Fills the empty attached database `snapshot`. */
  snapshot() { fillSnapshot(this.sql); }
  /** Which files of `covers` and `subs` belong to the library now. */
  codes() { const { live, renamed, deleted } = fileCodes(this.sql); return { live: [...live], renamed: Object.fromEntries(renamed), deleted: [...deleted] }; }

  /**
   * Joins snapshots of other devices. Each one is a complete step: when the result is not a valid library, its changes are taken back.
   * `open` is the native key of the recording that is open in the player: its removal waits.
   */
  merge(snapshots: OtherSnapshot[], open: string | null, settings: PlaybackSettings, revision?: string): { changed: boolean; failed: { device: string; version: boolean }[]; store: string | null } & Partial<TableState> {
    return this.reread(settings, before => this.join(before, snapshots, open, settings, revision));
  }
  private join(before: StoredRecords, snapshots: OtherSnapshot[], open: string | null, settings: PlaybackSettings, revision?: string): ReturnType<AndroidTables["merge"]> {
    const failed: { device: string; version: boolean }[] = [], keep = open === null ? undefined : this.state.bindings[open];
    let changed = false;
    for (const snapshot of snapshots) {
      try {
        const other = snapshot.open(), version = other.all<{ user_version: number }>("PRAGMA user_version")[0].user_version;
        if (version > databaseVersion) throw new DatabaseVersionError(version);
        if (version !== databaseVersion || other.all<{ quick_check: string }>("PRAGMA quick_check(1)")[0].quick_check !== "ok") throw new DataError("format");
        const joined = transaction(this.sql, () => { const result = mergeSnapshot(this.sql, other, keep); if (result) validateLibrary(this.withMarks(new LibraryTables(this.sql).load(this.parts(settings))), AndroidTables.timedTextLimit); return result; });
        changed ||= joined;
      } catch (error) { failed.push({ device: snapshot.device, version: error instanceof DatabaseVersionError }); }
      finally { snapshot.close(); }
    }
    return changed ? { changed, failed, store: this.reload(before, settings, revision), ...this.saved() } : { changed, failed, store: null };
  }

  /**
   * Joins a library file that the person opened (`joinFile`). With `check` nothing changes and only the numbers come back.
   * An applied join keeps the library before it as the recovery copy, so "Restore pre-change copy" takes it back. `open` is the native key of the open recording: its removal waits.
   * With `replace` the library becomes equal to the file (`replaceWithFile`) instead of a join.
   */
  joinLibraryFile(snapshot: OtherSnapshot, options: JoinFileOptions, open: string | null, settings: PlaybackSettings, revision?: string): { changed: boolean; counts: JoinCounts; store: string | null } & Partial<TableState> {
    return this.reread(settings, before => {
      const keep = open === null ? undefined : this.state.bindings[open];
      try {
        const other = snapshot.open(), version = other.all<{ user_version: number }>("PRAGMA user_version")[0].user_version;
        if (version > databaseVersion) throw new DatabaseVersionError(version);
        if (version !== databaseVersion || other.all<{ quick_check: string }>("PRAGMA quick_check(1)")[0].quick_check !== "ok") throw new DataError("format");
        this.sql.exec("BEGIN IMMEDIATE");
        let result: ReturnType<typeof joinFile>;
        try { result = options.replace ? replaceWithFile(this.sql, other, { everywhere: options.replace.everywhere, now: Date.now(), keep }) : joinFile(this.sql, other, { keep, revive: options.revive ? Math.floor(Date.now() / 1000) : undefined }); if (result.changed) validateLibrary(this.withMarks(new LibraryTables(this.sql).load(this.parts(settings))), AndroidTables.timedTextLimit); }
        catch (error) { this.sql.exec("ROLLBACK"); throw error; }
        if (options.check || !result.changed) { this.sql.exec("ROLLBACK"); return { changed: result.changed, counts: result.counts, store: null }; }
        this.sql.exec("COMMIT");
        this.previous = { createdAt: Date.now(), library: before.library };
        return { changed: true, counts: result.counts, store: this.reload(before, settings, revision), ...this.saved() };
      } finally { snapshot.close(); }
    });
  }

  /**
   * One time after the move: a recording whose values are still the same as in the moved library gets back the time of that library.
   * An earlier version gave such recordings the time of the first collect after the move, because the duration of the player had a fraction and the tables keep whole seconds. Such a time made the old value later than a real change of another device.
   * The moved library is converted again with the same rules inside a savepoint, which is then taken back. Only the time of a recording with equal title, album, author, flags and position changes. Gives the number of changed recordings.
   */
  restoreMovedTimes(text: string): number {
    const { store } = readEarlierRecords(text);
    type Row = { id: number; code: string; ext: string; title: string; album: string | null; author: string | null; flags: number; pos: number; changed: number };
    const rows = () => new Map(this.sql.all<Row>("SELECT media.id, provider.code, media.ext, media.title, media.album, media.author, media.flags, media.pos, media.changed FROM media JOIN provider ON provider.id = media.provider WHERE media.changed > 0").map(row => [`${row.code}\0${row.ext}`, row]));
    const current = rows();
    let moved: Map<string, Row>;
    this.sql.exec("SAVEPOINT moved");
    try { clearLibrary(this.sql); convertLibrary(this.sql, store.library, { previous: store.previous?.library ?? null, progressIds: new Set(Object.values(store.bindings).map(binding => binding.progressId)), keepGoing: true }); moved = rows(); }
    finally { this.sql.exec("ROLLBACK TO moved"); this.sql.exec("RELEASE moved"); }
    const same = (first: Row, second: Row) => first.title === second.title && first.album === second.album && first.author === second.author && (first.flags & ~mediaFlags.untouched) === (second.flags & ~mediaFlags.untouched) && first.pos === second.pos;
    const restored = [...current].flatMap(([key, row]) => { const before = moved.get(key); return before && before.changed < row.changed && same(row, before) ? [{ id: row.id, changed: before.changed }] : []; });
    if (restored.length) transaction(this.sql, () => { for (const { id, changed } of restored) this.sql.run("UPDATE media SET changed = ? WHERE id = ?", changed, id); });
    return restored.length;
  }

  /** The state after a change that did not come from the records in memory. The player gets the changed positions through `pending`. */
  private reload(before: StoredRecords, settings: PlaybackSettings, revision?: string) {
    let store = this.load(settings);
    const removed = Object.keys(this.state.bindings).filter(key => !store.bindings[key]);
    if (removed.length) { for (const key of removed) delete this.state.bindings[key]; this.state.purged = [...new Set([...this.state.purged, ...removed])]; store = this.load(settings); }
    const next = playerChanges(store, before.library, store.library, revision);
    if (next) { store.pending = this.state.pending = { ...next, positions: { ...store.pending?.positions, ...next.positions } }; this.keep(store); }
    return JSON.stringify(store);
  }

  /** Takes checked covers and subtitles of other devices from the incoming folders. A file that would break the library is left out. `moves` are files that get the new code of their recording, or are removed when `to` is null. */
  accept(names: { folder: "covers" | "subs"; name: string }[], moves: { folder: "covers" | "subs"; name: string; to: string | null }[], settings: PlaybackSettings, versions: FileVersion[] = []): { accepted: { folder: string; name: string }[]; refused: { id: string; message: string }[]; store: string | null } & Partial<TableState> {
    return this.reread(settings, before => this.take(before, names, moves, settings, versions));
  }
  private take(before: StoredRecords, names: { folder: "covers" | "subs"; name: string }[], moves: { folder: "covers" | "subs"; name: string; to: string | null }[], settings: PlaybackSettings, versions: FileVersion[] = []): ReturnType<AndroidTables["accept"]> {
    const files = names.map(({ folder, name }): ConvertedFile => ({ folder, name, data: folder === "covers" ? this.files.bytes("incoming-covers", name) : this.files.text("incoming-subs", name) }));
    const take = (group: ConvertedFile[]): ConvertedFile[] => {
      if (!group.length) return [];
      try { validateLibrary(this.withMarks(new LibraryTables(this.sql).load(this.parts(settings, group))), AndroidTables.timedTextLimit); }
      catch { const middle = group.length >> 1; return middle ? [...take(group.slice(0, middle)), ...take(group.slice(middle))] : []; }
      this.write(group);
      return group;
    };
    for (const { folder, name, to } of moves) {
      const present = this.files.list(folder);
      if (!present.includes(name)) continue;
      if (to && !present.includes(to)) this.files.write(folder, to, this.files.bytes(folder, name));
      this.files.remove(folder, name);
    }
    const accepted = take(files).map(({ folder, name }) => ({ folder, name }));
    // A file that does not fit is named with its recording, so the person sees what stayed out and why.
    const refused = names.filter(file => !accepted.some(item => item.folder === file.folder && item.name === file.name)).map(({ folder, name }) => ({ id: `${folder}/${name}`, message: limitProblem(fileOwnerTitle(this.sql, folder, name), `${folder}/${name}`, AndroidTables.timedTextLimit < MAX_TIMED_TEXT_BYTES ? "device" : "library") }));
    // Android: subtitle files that lost a conflict (LibraryExchange.java finds them) stay as other versions.
    const kept = keepFileVersions(this.sql, versions.filter(item => accepted.some(file => `${file.folder}/${file.name}` === item.id) || !names.some(file => `${file.folder}/${file.name}` === item.id)));
    return accepted.length || moves.length || kept ? { accepted, refused, store: this.reload(before, settings), ...this.saved() } : { accepted, refused, store: null };
  }

  /** Keeps subtitle files that lost a conflict of the exchange as other versions (db/versions.ts); the records show them. */
  keepVersions(items: FileVersion[], settings: PlaybackSettings): { store: string | null } & Partial<TableState> {
    return this.reread(settings, before => keepFileVersions(this.sql, items) ? { store: this.reload(before, settings), ...this.saved() } : { store: null });
  }
  /** The message about a file of the folder that is larger than the limit of one file, with the title of its recording. */
  largeFileProblem(id: string) { const folder = id.slice(0, id.indexOf("/")) as "covers" | "subs", name = id.slice(id.indexOf("/") + 1); return limitProblem(fileOwnerTitle(this.sql, folder, name), id, "file"); }
  /** Recordings of the library with the name of their copies in the shared folder, and their ready files on this device. `trashed`: also the recordings in Trash. */
  mediaFiles(trashed = false) {
    const files = new Map<number, { path: string; size: number; video: boolean }[]>();
    for (const row of this.sql.all<{ media: number; path: string; size: number; flags: number }>("SELECT media, path, size, flags FROM media_file WHERE status = ? AND kind IN (?, ?) AND flags & ? = 0 ORDER BY kind, flags & ?", fileStatus.ready, mediaFileKinds.own, mediaFileKinds.downloaded, mediaFileFlags.trashed, mediaFileFlags.video)) files.set(row.media, [...files.get(row.media) ?? [], { path: row.path, size: row.size, video: (row.flags & mediaFileFlags.video) !== 0 }]);
    return this.sql.all<{ media: number; code: string; template: string | null; ext: string; title: string }>("SELECT media.id AS media, provider.code, provider.url_template AS template, media.ext, media.title FROM media JOIN provider ON provider.id = media.provider WHERE media.changed > 0 AND media.flags & ? = 0 ORDER BY media.id", trashed ? 0 : mediaFlags.trashed).map(row => ({ mediaId: this.tables.mediaId(row.media) ?? null, name: codeFileName(itemCode(row.code, row.ext)), title: row.title, original: originalFile(row.code, row.ext), url: itemUrl(row.template, row.ext), files: files.get(row.media) ?? [] }));
  }
}

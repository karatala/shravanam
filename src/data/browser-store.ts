import { defaultAudioEffects, recordingAudioEffects, validAudioEffects, type AudioEffectsSettings } from "../audio-effects";
import { recordLog } from "../app-log";
import { timedMethods } from "../timing-log";
import type { BrowserFileHandle } from "../browser-files";
import { tapeCorrection } from "../playback";
import { nextRecordingState, purgeRecordingData, recordingStateId, verifyTrashTargets, type RecordingStateChange, type TrashTarget } from "../recording-trash";
import { AndroidTables, type StoredRecords, type TableFiles, type TableState } from "./android-tables";
import { putPrimary } from "./android-records";
import { hashText } from "./archive";
import { loadBrowserSqlite, type BrowserDatabase, type BrowserSqlite } from "./browser-database";
import { fileText, newDeviceId, readEarlierLibrary } from "./browser-migration";
import { textHash } from "./content-identity";
import { fileExt } from "./db/codes";
import { changeConfig, configProblemText, readConfig, type Config, type ConfigChanges } from "./db/config";
import { IniDocument } from "./db/ini";
import { tableProgressId } from "./db/records";
import type { IncomingFile, JoinedLibrary, LibraryFolder } from "../exchange-device";
import { removeBookmarksById, validLibrarySave, type LibraryCommand } from "../library";
import { canonical, DataError, validFile, validSettings, validateLibrary, type FileIdentity, type Library, type LibraryRecord, type PlaybackSettings, type Values } from "./model";
import type { JoinFileOptions } from "./db/join-file";

export type Binding = { mediaId: string; progressId: string; generation: number };
export type BrowserRecent = { id: string; file: FileIdentity; kind: "audio" | "video"; handle?: BrowserFileHandle };
/** One file of the library: `shravanam.db`, `config.ini`, `covers/...`, `subs/...` or a private file in `state/`. */
type SavedFile = { data: Uint8Array | string; time: number };
/** Facts of this browser that are not a part of the library. `revision` changes with each saved file, `generation` when an import or a restore replaces records, `lastFile` is the largest number of a file recording. */
type Device = { revision: number; generation: number; lastFile: number; skipped: number; recent: BrowserRecent[] };
/** Positions that are not in the database yet. Playback saves one every few seconds, so the complete database is not written each time. */
type Positions = Record<string, { position: number; duration: number; completed: boolean; updatedAt: number }>;
type Loaded = { revision: number; sql: BrowserDatabase; tables: AndroidTables; files: Map<string, SavedFile>; store: StoredRecords; saved: TableState };

const databaseFile = "shravanam.db", configFile = "config.ini", stateFile = "state/device.json", previousFile = "state/previous.json";
const recentLimit = 20;
const newRecordId = () => "r-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
/** The tables keep positions to 0.1 seconds. The same rounding here keeps an unchanged position from a new time of change. */
const tenth = (time: number) => Math.round(time * 10) / 10;
const fileKey = (file: FileIdentity) => textHash.digest(fileText(file));
const factOf = ({ data, time }: SavedFile) => { const size = typeof data === "string" ? new TextEncoder().encode(data).length : data.length; return { fact: `${size}:${time}`, size, time }; };
const fileInUse = (title: string) => new Error(`This file is already in the library as "${title}". Open that recording, or move it to Trash and delete it, then link the file again. / Этот файл уже есть в библиотеке как «${title}». Откройте ту запись или удалите её через корзину, затем свяжите файл снова.`);

function openStorage() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("shravanam", 1);
    request.onupgradeneeded = () => { request.result.createObjectStore("files"); request.result.createObjectStore("meta"); };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new DataError("storage"));
    request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
  });
}

/** One step of work with the library inside one IndexedDB transaction. Everything in it is synchronous, so all changes are saved together or not at all, also when several tabs are open. */
class Session {
  /** What the end of the transaction must write. */
  readonly changed = new Map<string, SavedFile | null>();
  deviceChanged = false;
  /** The tables read the records again without a new state for this library, so the next step opens the files again. */
  stale = false;
  positionsChanged = false;
  constructor(readonly loaded: Loaded, readonly device: Device, public positions: Positions) {
    for (const [mediaId, { updatedAt, ...value }] of Object.entries(positions)) if (this.media(mediaId)) this.putProgress(mediaId, value, updatedAt);
  }
  get library() { return this.loaded.store.library; }
  get bindings() { return this.loaded.store.bindings; }
  record(id: string) { return this.library.records.find(record => record.id === id); }
  media(id: string) { const record = this.record(id); return record?.kind === "media" ? record : undefined; }
  put<Kind extends keyof Values>(id: string, kind: Kind, value: Values[Kind], updatedAt = Date.now()) { putPrimary(this.library, { id, kind, updatedAt, value } as LibraryRecord); }
  putProgress(mediaId: string, value: Omit<Values["progress"], "mediaId">, updatedAt = Date.now()) { this.put(tableProgressId(mediaId), "progress", { mediaId, ...value }, updatedAt); }
  check(generation: number | undefined) { if (generation !== undefined && generation !== this.device.generation) throw new DataError("changed"); }

  setFile(name: string, data: SavedFile["data"] | null, time = Date.now()) {
    const file = data === null ? null : { data, time };
    if (file) this.loaded.files.set(name, file); else this.loaded.files.delete(name);
    this.changed.set(name, file);
  }
  config() {
    const { config, problems } = readConfig(this.document());
    for (const problem of problems) console.warn(configProblemText(problem));
    return config;
  }
  saveConfig(changes: ConfigChanges) {
    const document = this.document(), before = document.render();
    changeConfig(document, changes);
    if (document.render() !== before) this.setFile(configFile, document.render());
  }
  private document() { return new IniDocument(configFile, String(this.loaded.files.get(configFile)?.data ?? "")); }
  settings(): PlaybackSettings { const { Speed, SeekBack, SeekForward } = this.config().Shared; return { speed: Speed, backward: SeekBack, forward: SeekForward }; }
  saveSettings(settings: PlaybackSettings) {
    this.saveConfig({ Shared: { Speed: settings.speed, SeekBack: settings.backward, SeekForward: settings.forward } });
    this.put("playback-settings", "settings", { ...settings });
  }

  /** Writes the changed records into the tables. */
  save() { this.accept(this.loaded.tables.save(JSON.stringify(this.loaded.store))); }
  /** Takes the state after a change that the tables made themselves. */
  accept({ state, previous, store }: { state?: string; previous?: string; store?: string | null }) {
    if (state === undefined || previous === undefined) { this.stale = true; return; }
    if (store) this.loaded.store = { ...JSON.parse(store), pending: null };
    this.loaded.saved = { state, previous };
    this.setFile(stateFile, state);
    if (this.loaded.files.get(previousFile)?.data !== previous) this.setFile(previousFile, previous);
    this.setFile(databaseFile, this.loaded.sql.bytes());
    if (Object.keys(this.positions).length) { this.positions = {}; this.positionsChanged = true; }
  }
  /** Puts the last positions into the database. */
  flush() { if (Object.keys(this.positions).length) this.save(); }

  bind(file: FileIdentity, mediaId: string) {
    if (!this.record(tableProgressId(mediaId))) this.putProgress(mediaId, { position: 0, duration: 0, completed: false });
    this.bindings[fileKey(file)] = { mediaId, progressId: tableProgressId(mediaId) };
  }
  binding(mediaId: string): Binding { return { mediaId, progressId: tableProgressId(mediaId), generation: this.device.generation }; }
  /** The recording of a file. A file is known by its name and size, as on the other devices. */
  fileMedia(file: FileIdentity) { const ext = fileExt(file.name, file.size); return this.library.records.find(record => record.kind === "media" && record.value.sourceId === null && record.value.file !== null && fileExt(record.value.file.name, record.value.file.size) === ext) as Extract<LibraryRecord, { kind: "media" }> | undefined; }
  remember(entries: BrowserRecent[]) {
    const saved = this.device.recent, result: BrowserRecent[] = [];
    for (const entry of [...entries, ...saved]) {
      if (result.some(item => item.id === entry.id)) continue;
      const handle = entry.handle ?? saved.find(item => item.id === entry.id)?.handle;
      result.push({ ...entry, ...(handle ? { handle } : {}) });
      if (result.length === recentLimit) break;
    }
    this.device.recent = result; this.deviceChanged = true;
    return result;
  }
}

function openFiles(sqlite: BrowserSqlite, files: Map<string, SavedFile>, revision: number, changed: (name: string, file: SavedFile | null) => void, deviceId = newDeviceId()): Loaded {
  const bytes = files.get(databaseFile)?.data, sql = sqlite.open(bytes instanceof Uint8Array ? bytes : null);
  const place: TableFiles = {
    list: folder => [...files.keys()].flatMap(name => name.startsWith(`${folder}/`) ? [name.slice(folder.length + 1)] : []),
    bytes: (folder, name) => files.get(`${folder}/${name}`)!.data as Uint8Array,
    text: (folder, name) => String(files.get(`${folder}/${name}`)!.data),
    write(folder, name, data) { const file = { data, time: Date.now() }; files.set(`${folder}/${name}`, file); changed(`${folder}/${name}`, file); },
    remove(folder, name) { files.delete(`${folder}/${name}`); changed(`${folder}/${name}`, null); },
  };
  try {
    const tables = new AndroidTables(sql, place, text => textHash.digest(text)), state = files.get(stateFile), saved = { state: String(state?.data ?? "{}"), previous: String(files.get(previousFile)?.data ?? "null") };
    const { Speed, SeekBack, SeekForward } = readConfig(new IniDocument(configFile, String(files.get(configFile)?.data ?? ""))).config.Shared;
    const store = JSON.parse(tables.open(state ? saved : null, deviceId, { speed: Speed, backward: SeekBack, forward: SeekForward })) as StoredRecords;
    validateLibrary(store.library);
    return { revision, sql, tables, files, store: { ...store, pending: null }, saved };
  } catch (error) { sql.close(); throw error; }
}

/** The library of the browser: the same `shravanam.db`, `config.ini`, `covers` and `subs` as on the other devices, as files in IndexedDB. The rules of the records are in the shared table owner. */
export async function connectBrowserLibrary(loadSqlite: () => Promise<BrowserSqlite> = loadBrowserSqlite) {
  const [sqlite, db] = await Promise.all([loadSqlite(), openStorage()]);
  let loaded: Loaded | null = null, serial: Promise<unknown> = Promise.resolve();
  /** The session whose files are written now. The tables write covers and subtitles through it. */
  let session: Session | null = null;
  const fileChanged = (name: string, file: SavedFile | null) => { if (!name.startsWith("incoming-")) session?.changed.set(name, file); };
  function forget() { loaded?.sql.close(); loaded = null; }

  function run<Result>(mode: IDBTransactionMode, task: (session: Session) => Result, create?: () => { device: Device; loaded: Loaded; start: (session: Session) => void }): Promise<Result> {
    const result = serial.then(() => new Promise<Result>((resolve, reject) => {
      const tx = db.transaction(["files", "meta"], mode), files = tx.objectStore("files"), meta = tx.objectStore("meta");
      let value: Result, failure: unknown;
      // After an error the database in memory can differ from the saved one, so the next step reads it again.
      const guarded = (step: () => void) => { try { step(); } catch (error) { failure = error; forget(); tx.abort(); } };
      const read = <Value>(request: IDBRequest<Value>, next: (value: Value) => void) => { request.onsuccess = () => guarded(() => next(request.result)); };
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => { forget(); reject(failure ?? tx.error ?? new DataError("storage")); };
      const perform = (current: Loaded, device: Device, positions: Positions, start?: (session: Session) => void) => {
        const work = session = new Session(current, device, positions);
        try { start?.(work); value = task(work); } finally { session = null; }
        if (mode === "readonly") return;
        if (work.changed.size) { device.revision++; current.revision = device.revision; work.deviceChanged = true; }
        for (const [name, file] of work.changed) if (file) files.put(file, name); else files.delete(name);
        if (work.positionsChanged) meta.put(work.positions, "positions");
        if (work.deviceChanged) meta.put(device, "device");
        if (work.stale) forget();
      };
      read(meta.get("device") as IDBRequest<Device | undefined>, device => read(meta.get("positions") as IDBRequest<Positions | undefined>, positions => {
        if (!device) {
          if (!create) throw new DataError("storage");
          const first = create(); loaded = first.loaded;
          perform(first.loaded, first.device, {}, first.start);
        } else if (loaded?.revision === device.revision) perform(loaded, device, positions ?? {});
        else read(files.getAllKeys(), names => read(files.getAll() as IDBRequest<SavedFile[]>, contents => {
          forget();
          loaded = openFiles(sqlite, new Map(names.map((name, idx) => [String(name), contents[idx]])), device.revision, fileChanged);
          perform(loaded, device, positions ?? {});
        }));
      }));
    }));
    serial = result.catch(() => {});
    return result;
  }
  const look = <Result>(task: (session: Session) => Result) => run("readonly", task), change = <Result>(task: (session: Session) => Result) => run("readwrite", task);

  // The library of an earlier version is read before the transaction, because it is in another database.
  if (!await new Promise<boolean>((resolve, reject) => { const request = db.transaction("meta").objectStore("meta").get("device"); request.onsuccess = () => resolve(Boolean(request.result)); request.onerror = () => reject(request.error); })) {
    const earlier = await readEarlierLibrary();
    await run("readwrite", () => {}, () => ({
      device: { revision: 0, generation: 0, lastFile: 0, skipped: earlier.skipped, recent: [] },
      loaded: openFiles(sqlite, new Map(), 0, fileChanged, earlier.deviceId),
      start(first) {
        const saved = earlier.library.records.find(record => record?.kind === "settings")?.value, settings = validSettings(saved) ? saved : undefined;
        first.saveConfig({ Shared: settings ? { Speed: settings.speed, SeekBack: settings.backward, SeekForward: settings.forward } : {} });
        const bindings = Object.fromEntries(earlier.bindings.map(({ file, mediaId, progressId }) => [textHash.digest(file), { mediaId, progressId }]));
        const tapeRates = Object.fromEntries(Object.entries(earlier.tapeRates).map(([file, rate]) => [textHash.digest(file), rate]));
        const converted = first.loaded.tables.convert(JSON.stringify({ ...first.loaded.store, library: earlier.library, previous: earlier.previous, bindings }), { sleeps: {}, tapeRates }, first.settings());
        first.accept(converted);
        first.device.skipped += converted.skipped;
        const reasons = Object.entries(converted.reasons).map(([reason, count]) => `${reason} ${count}`).join(", ");
        if (reasons) recordLog("warning", "library.not-moved", reasons);
        first.device.recent = earlier.recent.flatMap(entry => { const mediaId = first.bindings[fileKey(entry.file)]?.mediaId; return mediaId ? [{ ...entry, id: mediaId }] : []; });
      },
    }));
  }

  function record(binding: Binding, work: Session) { work.check(binding.generation); if (!work.media(binding.mediaId)) throw new DataError("changed"); }
  const effectsOf = (work: Session, mediaId: string) => recordingAudioEffects(work.library.records, mediaId);
  const saveEffects = async (binding: Binding, next: (current: AudioEffectsSettings) => AudioEffectsSettings) => {
    const id = "fx-" + await hashText(binding.mediaId);
    return change(work => {
      record(binding, work);
      const saved = work.library.records.find(item => item.kind === "audio-effects" && item.value.mediaId === binding.mediaId);
      work.put(saved?.id ?? id, "audio-effects", { mediaId: binding.mediaId, settings: next(effectsOf(work, binding.mediaId) ?? structuredClone(defaultAudioEffects)) });
      work.save();
    });
  };

  return {
    setRecordingTrashed(mediaId: string, trashed: boolean, generation?: number) { return this.setRecordingState(mediaId, { trashed }, generation); },
    /** Saves trash state or the listened mark of one recording and keeps the other part. */
    setRecordingState: (mediaId: string, state: RecordingStateChange, generation?: number) => change(work => {
      work.check(generation);
      if (!work.media(mediaId)) throw new DataError("changed");
      const id = recordingStateId(mediaId), saved = work.record(id), current = saved?.kind === "recording-state" ? saved.value : undefined, next = nextRecordingState(mediaId, current, state);
      if (current && canonical(current) === canonical(next)) return;
      work.put(id, "recording-state", next);
      work.save();
    }),
    purgeRecordings: (targets: TrashTarget[], activeId?: string | null) => change(work => {
      const { store } = work.loaded, ids = verifyTrashTargets(store.library, targets, activeId);
      store.library = purgeRecordingData(store.library, ids);
      if (store.previous) store.previous.library = purgeRecordingData(store.previous.library, ids);
      work.save();
      for (const [key, binding] of Object.entries(store.bindings)) if (ids.has(binding.mediaId)) delete store.bindings[key];
      work.device.recent = work.device.recent.filter(entry => !ids.has(entry.id)); work.deviceChanged = true;
    }),
    /** Connects a file of this browser with a recording. `allowSource`: also with a recording that has an address. */
    relinkFile(mediaId: string, file: FileIdentity, kind: "audio" | "video", generation: number, expected: string, handle?: BrowserFileHandle, allowSource = false) {
      if (!validFile(file) || !file.sha256) return Promise.reject(new DataError("format"));
      return change(work => {
        work.check(generation);
        const media = work.media(mediaId);
        if (!media || media.value.sourceId && !allowSource || !media.value.sourceId && media.value.mediaType !== kind || canonical(media) !== expected) throw new DataError("changed");
        const other = media.value.sourceId ? undefined : work.fileMedia(file);
        if (other && other.id !== mediaId) throw fileInUse(other.value.title);
        work.put(mediaId, "media", { ...media.value, file });
        work.bind(file, mediaId);
        work.save();
        work.remember([{ id: mediaId, file, kind, ...(handle ? { handle } : {}) }]);
      });
    },
    /** Connects a copy from the library folder. It takes the place of the file of this recording. */
    attachCopy: (mediaId: string, file: FileIdentity, kind: "audio" | "video", handle: BrowserFileHandle) => change(work => {
      const media = work.media(mediaId);
      if (!media) throw new DataError("changed");
      work.put(mediaId, "media", { ...media.value, file });
      work.bind(file, mediaId);
      work.save();
      work.device.recent = work.device.recent.filter(entry => entry.id !== mediaId);
      work.remember([{ id: mediaId, file, kind, handle }]);
    }),
    recentFiles: () => look(work => work.device.recent.filter(entry => { const file = work.media(entry.id)?.value.file; return file && fileText(file) === fileText(entry.file); })),
    rememberRecent: (entries: BrowserRecent[], generation: number) => change(work => { work.check(generation); return work.remember(entries); }),
    snapshot: (): Promise<Library> => look(work => structuredClone(work.library)),
    recovery: () => look(work => structuredClone(work.loaded.store.previous) ?? undefined),
    migrationWarnings: () => look(work => work.device.skipped),
    playbackDefaults: () => look(work => ({ settings: work.settings(), trashDays: work.config().Trash.KeepDays, generation: work.device.generation })),
    saveSettings(settings: PlaybackSettings, generation: number) {
      if (!validSettings(settings)) return Promise.reject(new DataError("format"));
      return change(work => { work.check(generation); work.saveSettings(settings); });
    },
    /** Undefined: the recording has no settings except its tape speed. */
    audioEffects: (binding: Binding) => look(work => { const saved = effectsOf(work, binding.mediaId); return saved && canonical({ ...saved, tapeRate: defaultAudioEffects.tapeRate }) !== canonical(defaultAudioEffects) ? structuredClone(saved) : undefined; }),
    saveAudioEffects(binding: Binding, value: AudioEffectsSettings) { return validAudioEffects(value) ? saveEffects(binding, () => value) : Promise.reject(new DataError("format")); },
    tapeRate: (binding: Binding) => look(work => effectsOf(work, binding.mediaId)?.tapeRate ?? tapeCorrection.neutral),
    saveTapeRate: (binding: Binding, value: number) => saveEffects(binding, current => ({ ...current, tapeRate: value })),
    openMedia(file: FileIdentity, mediaType: "audio" | "video", generation: number) {
      if (!validFile(file)) return Promise.reject(new DataError("format"));
      return change((work): Binding => {
        work.check(generation);
        const known = work.bindings[fileKey(file)];
        if (known && work.media(known.mediaId)) return work.binding(known.mediaId);
        const saved = work.fileMedia(file);
        let mediaId = saved?.id;
        if (!mediaId) { const next = work.loaded.tables.nextFile(work.device.lastFile); mediaId = next.id; work.device.lastFile = next.row; work.deviceChanged = true; }
        work.put(mediaId, "media", saved ? { ...saved.value, file } : { title: file.name, mediaType, file, sourceId: null });
        work.bind(file, mediaId);
        work.save();
        return work.binding(mediaId);
      });
    },
    /** Edits of the person: the same record commands and rules as on the computer and the phone. */
    saveRecords: (command: LibraryCommand & { type: "save" | "save-marks" | "remove-bookmarks" }) => change(work => {
      const { store } = work.loaded;
      if (command.type === "remove-bookmarks") {
        const next = removeBookmarksById(store.library, command.ids);
        if (next.records.length === store.library.records.length) return;
        store.previous = { createdAt: Date.now(), library: store.library };
        store.library = next;
      } else if (command.type === "save-marks") for (const mark of command.marks) work.put(newRecordId(), mark.kind, mark.value);
      else {
        if (!validLibrarySave(store.library, command)) throw new DataError("changed");
        work.put(command.id ?? newRecordId(), command.kind, command.value);
      }
      work.save();
      // The tables give a new record its own id. The next step reads the library again, so the page edits the record under the same id as other tabs.
      if (command.type === "save-marks" || command.type === "save" && !command.id) work.stale = true;
    }),
    /** The recording of a direct media link. The ids come from the address, as on the other devices, so the exchange keeps one recording. */
    openLink: (url: string, title: string, mediaType: "audio" | "video", generation: number) => change((work): Binding => {
      work.check(generation);
      const sourceId = work.library.records.find(item => item.kind === "source" && item.value.url === url)?.id ?? "s-" + textHash.digest(url);
      const saved = work.library.records.find(item => item.kind === "media" && item.value.sourceId === sourceId), mediaId = saved?.id ?? "m-" + textHash.digest(url);
      if (!work.record(sourceId)) work.put(sourceId, "source", { title, url, sourceType: "site" });
      if (!saved) work.put(mediaId, "media", { title, mediaType, file: null, sourceId });
      if (!work.record(tableProgressId(mediaId))) work.putProgress(mediaId, { position: 0, duration: 0, completed: false });
      work.save();
      return work.binding(mediaId);
    }),
    rebindPlayback: (binding: Binding, expectedSource: string) => look((work): Binding | undefined => {
      const media = work.media(binding.mediaId);
      return media && canonical({ file: media.value.file, mediaType: media.value.mediaType, sourceId: media.value.sourceId }) === expectedSource ? work.binding(binding.mediaId) : undefined;
    }),
    position: (binding: Binding, pausedStartup = false) => look(work => {
      record(binding, work);
      const saved = work.record(binding.progressId);
      if (saved?.kind !== "progress") return 0;
      return saved.value.completed ? pausedStartup ? saved.value.duration : 0 : saved.value.position;
    }),
    saveProgress(binding: Binding, position: number, duration: number, completed: boolean) {
      if (![position, duration].every(value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER)) return Promise.reject(new DataError("format"));
      return change(work => {
        record(binding, work);
        const value = { position: completed ? 0 : tenth(position), duration: tenth(duration), completed }, saved = work.record(binding.progressId);
        if (saved?.kind === "progress" && canonical(saved.value) === canonical({ mediaId: binding.mediaId, ...value })) return;
        const updatedAt = Math.max(Date.now(), (saved?.updatedAt ?? 0) + 1);
        work.putProgress(binding.mediaId, value, updatedAt);
        work.positions = { ...work.positions, [binding.mediaId]: { ...value, updatedAt } }; work.positionsChanged = true;
      });
    },
    /** What an import of these records adds to this library. Nothing is saved. */
    previewImport: (incoming: Library) => change(work => { work.flush(); const { added, conflicts, duplicates } = work.loaded.tables.importLibrary(validateLibrary(incoming), "incoming", work.settings(), true); work.stale = true; return { added, conflicts, duplicates }; }),
    importLibrary: (incoming: Library, preferIncoming: boolean) => change(work => {
      work.flush();
      const result = work.loaded.tables.importLibrary(validateLibrary(incoming), preferIncoming ? "incoming" : "saved", work.settings());
      work.accept(result);
      if (!result.store) return false;
      if (result.settings) work.saveSettings(result.settings);
      work.device.generation++;
      return true;
    }),
    /**
     * Joins a library file in the form of a database (`joinLibraryFile`), or replaces the library with it (`replace`). With `check` nothing is saved. An applied change changes the generation, as an import does.
     * A replacement takes the settings of the file when the person chose this. Without `everywhere` it puts the exchange on pause while a folder is chosen.
     */
    joinLibraryFile: (bytes: Uint8Array, options: JoinFileOptions) => change(work => {
      work.flush();
      let other: ReturnType<BrowserSqlite["openSnapshot"]> | undefined;
      const result = work.loaded.tables.joinLibraryFile({ device: "file", open: () => other = sqlite.openSnapshot(bytes), close: () => other?.close() }, options, null, work.settings());
      work.accept(result);
      if (result.store && options.replace) {
        if (options.replace.settings) work.saveSettings(options.replace.settings);
        if (!options.replace.everywhere && work.config().Sync.Folder) work.saveConfig({ Sync: { Hold: true } });
      }
      if (result.store) work.device.generation++;
      return { changed: result.changed, counts: result.counts };
    }),
    restorePrevious: (expected: string) => change(work => {
      const { store } = work.loaded, { previous } = store;
      if (!previous) throw new DataError("storage");
      if (canonical(previous) !== expected) throw new DataError("changed");
      validateLibrary(previous.library);
      store.previous = { createdAt: Date.now(), library: structuredClone(store.library) };
      store.library = structuredClone(previous.library);
      const settings = store.library.records.find(item => item.kind === "settings")?.value;
      if (validSettings(settings)) work.saveSettings(settings);
      work.save();
      work.device.generation++;
    }),

    /** What the exchange with the library folder needs. */
    config: () => look(work => work.config()),
    saveConfig: (changes: ConfigChanges) => change(work => { work.saveConfig(changes); if (changes.Shared) work.saveSettings(work.settings()); }),
    deviceSnapshot: () => change(work => { work.flush(); return work.loaded.sql.snapshot(); }),
    fileCodes: () => look(work => work.loaded.tables.codes()),
    mediaFiles: (trashed = false) => look(work => work.loaded.tables.mediaFiles(trashed)),
    files: (folder: LibraryFolder) => look(work => new Map([...work.loaded.files].flatMap(([name, file]) => name.startsWith(`${folder}/`) ? [[name.slice(folder.length + 1), factOf(file)] as const] : []))),
    file: (id: string) => look(work => { const data = work.loaded.files.get(id)?.data; return data === undefined ? null : typeof data === "string" ? new TextEncoder().encode(data) : data; }),
    /** Changes the library for the exchange in one transaction. */
    join: <Result>(action: (library: JoinedLibrary) => Result | Promise<Result>): Promise<Result> => change(work => { work.flush(); return action(joined(work, sqlite)); }).then(result => result),
    /** Private texts of this device, for example the state of the exchange. */
    privateFile: (name: string) => look(work => work.loaded.files.get(`state/${name}`)?.data ?? null),
    savePrivateFile: (name: string, data: Uint8Array | string) => change(work => { work.setFile(`state/${name}`, data); }),
  };
}

function joined(work: Session, sqlite: BrowserSqlite): JoinedLibrary {
  const { tables, files } = work.loaded;
  function take(names: { folder: LibraryFolder; name: string }[], moves: { folder: LibraryFolder; name: string; to: string | null }[]) {
    const result = tables.accept(names, moves, work.settings());
    work.accept(result);
    return result.accepted;
  }
  return {
    mergeSnapshots(snapshots, openId) {
      const open = Object.entries(work.bindings).find(([, binding]) => binding.mediaId === openId)?.[0] ?? null;
      const result = tables.merge(snapshots.map(({ device, bytes }) => { let sql: ReturnType<BrowserSqlite["openSnapshot"]> | undefined; return { device, open: () => sql = sqlite.openSnapshot(bytes), close: () => sql?.close() }; }), open, work.settings());
      work.accept(result);
      return { changed: result.changed, failed: result.failed };
    },
    fact(id) { const file = files.get(id); return file ? factOf(file).fact : null; },
    move(folder, name, to) { take([], [{ folder, name, to }]); },
    acceptFiles(incoming: IncomingFile[]) {
      if (!incoming.length) return [];
      for (const { folder, name, data, time } of incoming) files.set(`incoming-${folder}/${name}`, { data, time });
      try {
        const accepted = take(incoming.map(({ folder, name }) => ({ folder, name })), []).map(({ folder, name }) => `${folder}/${name}`);
        for (const { folder, name, time } of incoming) if (accepted.includes(`${folder}/${name}`)) work.setFile(`${folder}/${name}`, files.get(`${folder}/${name}`)!.data, time);
        return accepted;
      } finally { for (const { folder, name } of incoming) files.delete(`incoming-${folder}/${name}`); }
    },
    keepVersions(items) { work.accept(tables.keepVersions(items, work.settings())); },
    saveShared(shared: Config["Shared"]) { work.saveConfig({ Shared: shared }); work.saveSettings(work.settings()); },
  };
}

let connection: ReturnType<typeof connectBrowserLibrary> | undefined;
export function browserLibrary() {
  if (!connection) connection = connectBrowserLibrary().then(library => timedMethods("browser", library)).catch(error => { connection = undefined; throw error; });
  return connection;
}

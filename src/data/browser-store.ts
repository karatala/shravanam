import { stampLocalChanges, newSyncState, acknowledgeChanges, resolveConflict, conflictChoices, type SyncState } from "./causal";
import { recordingAudioEffects, type AudioEffectsSettings, validAudioEffects } from "../audio-effects";
import { canonical, DataError, defaultSettings, validFile, validSettings, validateLibrary, type FileIdentity, type Library, type LibraryRecord, type Tombstone, type PlaybackSettings, type Values } from "./model";
import { mergeLibraries, hashText } from "./archive";
import type { BrowserFileHandle } from "../browser-files";
import { tapeCorrection, validTapeRate } from "../playback";
import { nextRecordingState, purgeRecordingData, recordingStateId, verifyTrashTargets, type RecordingStateChange, type TrashTarget } from "../recording-trash";

type Row = { key?: number; record: LibraryRecord };
type Identity = { prefix: string; counter: number; generation: number; skippedLegacy: number };
export type Binding = { mediaId: string; progressId: string; generation: number };
export type BrowserRecent = { id: string; file: FileIdentity; kind: "audio" | "video"; handle?: BrowserFileHandle };
type Recovery = { createdAt: number; library: Library };
const fileKey = (file: FileIdentity) => JSON.stringify([file.name, file.size, file.lastModified]);
const documentFrom = (rows: Row[], tombstones?: Tombstone[]): Library => validateLibrary({ schemaVersion: 1, records: rows.map(row => row.record), ...(tombstones?.length ? {tombstones} : {}) });

/** The row writes that turn the saved rows into the next record list in the same order: unchanged rows stay, the rest is put, deleted or added at the end. */
export function recordWrites(rows: Row[], next: LibraryRecord[]) {
  const changed: Row[] = [], removed: number[] = [];
  let position = 0;
  for (const row of rows) {
    const record = next[position];
    if (record && record.id === row.record.id && row.key !== undefined) {
      if (canonical(record) !== canonical(row.record)) changed.push({ key: row.key, record });
      position++;
    } else if (row.key !== undefined) removed.push(row.key);
  }
  return { changed, removed, added: next.slice(position) };
}
/** Saves the next record list inside the running transaction and touches only the rows that differ. */
function writeRecords(store: IDBObjectStore, rows: Row[], next: LibraryRecord[]) {
  const writes = recordWrites(rows, next);
  for (const key of writes.removed) store.delete(key);
  for (const row of writes.changed) store.put(row);
  for (const record of writes.added) store.add({ record });
}

function transaction<Result>(db: IDBDatabase, stores: string[], mode: IDBTransactionMode, body: (tx: IDBTransaction, read: <Value>(request: IDBRequest<Value>, handler: (value: Value) => void) => void, finish: (result: Result) => void) => void, local = true): Promise<Result> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result: Result;
    let failure: unknown;
    const fail = (error: unknown) => { failure = error; tx.abort(); };
    const read = <Value>(request: IDBRequest<Value>, handler: (value: Value) => void) => {
      request.onsuccess = () => { try { handler(request.result); } catch (error) { fail(error); } };
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure ?? tx.error ?? new DataError("storage"));
    let baseline: Row[] = [];
    let baselineMarkers: Tombstone[] | undefined;
    const stamps = mode === "readwrite" && stores.includes("records") && stores.includes("meta");
    if (stamps) {read(tx.objectStore("records").getAll(), rows => { baseline = rows; });read(tx.objectStore("meta").get("tombstones"), markers => {baselineMarkers=markers;});}
    try { body(tx, read, value => {
      result = value;
      if (!stamps || !local) return;
      const meta = tx.objectStore("meta");
      read(tx.objectStore("records").getAll(), (rows: Row[]) => read(meta.get("identity"), (identity: Identity) => read(meta.get("sync"), (saved: SyncState | undefined) => read(meta.get("tombstones"), (tombstones: Tombstone[] | undefined) => {
        const state = saved ?? newSyncState();
        const before = saved ? documentFrom(baseline, baselineMarkers) : {schemaVersion:1 as const,records:[]};
        const next = stampLocalChanges(before, documentFrom(rows, tombstones), identity.prefix, state);
        writeRecords(tx.objectStore("records"), rows, next.records);
        meta.put(state, "sync"); meta.put(next.tombstones ?? [], "tombstones");
      }))));
    }); } catch (error) { fail(error); }
  });
}
function nextId(identity: Identity) {
  if (!Number.isSafeInteger(identity.counter + 1)) throw new DataError("storage");
  return `${identity.prefix}-${(++identity.counter).toString(36)}`;
}
function advanceIdentity(identity: Identity, library: Library): Identity {
  const next = { ...identity, generation: identity.generation + 1 };
  for (const record of library.records) {
    if (!record.id.startsWith(identity.prefix + "-")) continue;
    const counter = Number.parseInt(record.id.slice(identity.prefix.length + 1), 36);
    if (Number.isSafeInteger(counter) && record.id === `${identity.prefix}-${counter.toString(36)}`) next.counter = Math.max(next.counter, counter);
  }
  if (next.counter >= Number.MAX_SAFE_INTEGER - 2) {
    next.prefix = "b" + Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
    next.counter = 0;
  }
  return next;
}
function makeRecord<Kind extends keyof Values>(id: string, kind: Kind, value: Values[Kind]): LibraryRecord {
  return { id, kind, updatedAt: Date.now(), value } as LibraryRecord;
}
function legacyData() {
  const positions: { file: FileIdentity; position: number }[] = [];
  let settings = { ...defaultSettings };
  let skipped = 0;
  const savedSettings = localStorage.getItem("shravanam.playback.settings");
  if (savedSettings !== null) {
    try { const value = JSON.parse(savedSettings); if (!validSettings(value)) throw new Error(); settings = value; }
    catch { skipped++; }
  }
  for (let idx = 0; idx < localStorage.length; idx++) {
    const key = localStorage.key(idx);
    if (!key?.startsWith("shravanam.position.")) continue;
    try {
      const tuple = JSON.parse(key.slice("shravanam.position.".length));
      if (!Array.isArray(tuple) || tuple.length !== 3) throw new Error();
      const file = { name: tuple[0], size: tuple[1], lastModified: tuple[2] };
      const raw = localStorage.getItem(key);
      const position = Number(raw);
      if (!validFile(file) || raw === null || raw.trim() === "" || !Number.isFinite(position) || position < 0 || position > Number.MAX_SAFE_INTEGER) throw new Error();
      positions.push({ file, position });
    } catch { skipped++; }
  }
  return { positions, settings, skipped };
}

async function connect() {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("shravanam-library", 1);
    request.onupgradeneeded = () => {
      const records = request.result.createObjectStore("records", { keyPath: "key", autoIncrement: true });
      records.createIndex("id", "record.id");
      records.createIndex("kind", "record.kind");
      request.result.createObjectStore("meta");
      request.result.createObjectStore("bindings");
      request.result.createObjectStore("recovery");
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new DataError("storage"));
    request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
  });
  await transaction<void>(db, ["meta", "records", "bindings"], "readwrite", (tx, read, finish) => {
    read(tx.objectStore("meta").get("identity"), (existing: Identity | undefined) => {
      if (existing) { finish(); return; }
      const legacy = legacyData();
      const identity: Identity = { prefix: "b" + Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join(""), counter: 0, generation: 0, skippedLegacy: legacy.skipped };
      const records: LibraryRecord[] = [makeRecord("playback-settings", "settings", legacy.settings)];
      for (const entry of legacy.positions) {
        const mediaId = nextId(identity);
        const progressId = nextId(identity);
        const mediaType = /\.(mp4|m4v|webm|mkv|mov)$/i.test(entry.file.name) ? "video" : "audio";
        records.push(makeRecord(mediaId, "media", { title: entry.file.name, mediaType, file: entry.file, sourceId: null }));
        records.push(makeRecord(progressId, "progress", { mediaId, position: entry.position, duration: 0, completed: false }));
        tx.objectStore("bindings").put({ mediaId, progressId }, fileKey(entry.file));
      }
      validateLibrary({ schemaVersion: 1, records });
      for (const record of records) tx.objectStore("records").add({ record });
      tx.objectStore("meta").put(identity, "identity");
      finish();
    });
  });

  function writePrimary(id: string, record: LibraryRecord, generation?: number) {
    return transaction<void>(db, ["records", "meta"], "readwrite", (tx, read, finish) => {
      read(tx.objectStore("meta").get("identity"), (identity: Identity) => {
        if (generation !== undefined && generation !== identity.generation) throw new DataError("changed");
        const records = tx.objectStore("records");
        read(records.index("id").getAll(id), (rows: Row[]) => {
          if (!rows.length && record.kind !== "settings") throw new DataError("changed");
          if (rows.length && canonical(rows[0].record.value) === canonical(record.value)) { finish(); return; }
          record.updatedAt = Math.max(Date.now(), ...rows.map(row => row.record.updatedAt + 1));
          if (!Number.isSafeInteger(record.updatedAt)) throw new DataError("storage");
          records.put(rows.length ? { key: rows[0].key, record } : { record });
          finish();
        });
      });
    });
  }

  return {
    setRecordingTrashed(mediaId: string, trashed: boolean, generation?: number) { return this.setRecordingState(mediaId, { trashed }, generation); },
    /** Saves trash state or the listened mark of one recording and keeps the other part. */
    setRecordingState(mediaId: string, change: RecordingStateChange, generation?: number) {
      const id = recordingStateId(mediaId);
      return transaction<void>(db, ["records", "meta"], "readwrite", (tx, read, finish) => {
        read(tx.objectStore("meta").get("identity"), (identity: Identity) => {
          if (generation !== undefined && generation !== identity.generation) throw new DataError("changed");
          const records = tx.objectStore("records");
          read(records.getAll(), (rows: Row[]) => {
            if (!rows.some(row => row.record.kind === "media" && row.record.id === mediaId)) throw new DataError("changed");
            const existing = rows.find(row => row.record.id === id);
            if (existing && (existing.record.kind !== "recording-state" || existing.record.value.mediaId !== mediaId)) throw new DataError("identity");
            const value = nextRecordingState(mediaId, existing?.record.kind === "recording-state" ? existing.record.value : undefined, change);
            if (existing?.record.kind === "recording-state" && canonical(existing.record.value) === canonical(value)) { finish(); return; }
            const record = makeRecord(id, "recording-state", value);
            record.updatedAt = Math.max(Date.now(), existing ? existing.record.updatedAt + 1 : 0);
            records.put(existing ? { key: existing.key, record } : { record });
            finish();
          });
        });
      });
    },
    purgeRecordings(targets: TrashTarget[], activeId?: string | null) {
      return transaction<void>(db, ["records", "meta", "bindings", "recovery"], "readwrite", (tx, read, finish) => {
        const records = tx.objectStore("records"), meta = tx.objectStore("meta"), bindings = tx.objectStore("bindings"), recovery = tx.objectStore("recovery");
        read(records.getAll(), (rows: Row[]) => read(meta.get("tombstones"), (markers: Tombstone[] | undefined) => {
          const before = documentFrom(rows, markers);
          const ids = verifyTrashTargets(before, targets, activeId);
          const next = purgeRecordingData(before, ids);
          writeRecords(records, rows, next.records);
          read(bindings.getAllKeys(), keys => read(bindings.getAll(), (saved: Binding[]) => {
            for (const [idx, binding] of saved.entries()) if (ids.has(binding.mediaId)) bindings.delete(keys[idx]);
            read(meta.get("recent"), (recent: BrowserRecent[] | undefined) => {
              if (recent) meta.put(recent.filter(entry => !ids.has(entry.id)), "recent");
              read(recovery.get("previous"), (previous: Recovery | undefined) => {
                if (previous) recovery.put({ ...previous, library: purgeRecordingData(previous.library, ids) }, "previous");
                finish();
              });
            });
          }));
        }));
      });
    },
    resolveConflict(id:string,index:number,expected:string) {
      return transaction<void>(db,["records","meta","recovery"],"readwrite",(tx,read,finish)=>read(tx.objectStore("records").getAll(),(rows:Row[])=>read(tx.objectStore("meta").get("tombstones"),(markers:Tombstone[]|undefined)=>{
        const before=documentFrom(rows,markers);
        if(canonical(conflictChoices(before,id))!==expected)throw new DataError("changed");
        const next=resolveConflict(before,id,index);
        read(tx.objectStore("meta").get("identity"),(identity:Identity)=>{
          tx.objectStore("recovery").put({createdAt:Date.now(),library:before},"previous");
          writeRecords(tx.objectStore("records"),rows,next.records);
          tx.objectStore("meta").put(next.tombstones ?? [],"tombstones");tx.objectStore("meta").put(advanceIdentity(identity,next),"identity");finish();
        });
      })));
    },
    relinkFile(mediaId: string, file: FileIdentity, kind:"audio"|"video", generation:number, expected:string, handle?:BrowserFileHandle, allowSource=false) {
      if(!validFile(file) || !file.sha256) return Promise.reject(new DataError("format"));
      return transaction<void>(db,["records","bindings","meta"],"readwrite",(tx,read,finish)=>{
        const records=tx.objectStore("records"), meta=tx.objectStore("meta");
        read(meta.get("identity"),(identity:Identity)=>{
          if(identity.generation !== generation) throw new DataError("changed");
          read(records.index("id").getAll(mediaId),(rows:Row[])=>{
            const row=rows[0], media=row?.record;
            if(media?.kind !== "media" || (media.value.sourceId && !allowSource) || (!media.value.sourceId && media.value.mediaType !== kind) || canonical(media) !== expected) throw new DataError("changed");
            records.put({...row,record:{...media,updatedAt:Date.now(),value:{...media.value,file}}});
            read(tx.objectStore("bindings").getAll(),(bindings:Binding[])=>{
              const existing=bindings.find(binding=>binding.mediaId===mediaId), progressId=existing?.progressId ?? nextId(identity);
              if(!existing) records.add({record:makeRecord(progressId,"progress",{mediaId,position:0,duration:0,completed:false})});
              tx.objectStore("bindings").put({mediaId,progressId},fileKey(file));
              read(meta.get("recent"),(recent:BrowserRecent[]|undefined)=>{
                meta.put([{id:mediaId,file,kind,...(handle?{handle}:{})},...(recent??[]).filter(entry=>entry.id!==mediaId)].slice(0,20),"recent");
                meta.put(identity,"identity");finish();
              });
            });
          });
        });
      });
    },
    deviceId: () => transaction<string>(db, ["meta"], "readonly", (tx, read, finish) => read(tx.objectStore("meta").get("identity"), (identity: Identity) => finish(identity.prefix))),
    pendingChanges: () => transaction<number>(db, ["meta"], "readonly", (tx, read, finish) => read(tx.objectStore("meta").get("sync"), (state: SyncState | undefined) => finish(state?.pending.length ?? 0))),
    acknowledge: (changes: string[]) => transaction<void>(db, ["meta"], "readwrite", (tx, read, finish) => read(tx.objectStore("meta").get("sync"), (state: SyncState | undefined) => { if (state) { acknowledgeChanges(state, changes); tx.objectStore("meta").put(state, "sync"); } finish(); })),
    recentFiles: () => transaction<BrowserRecent[]>(db, ["meta", "records"], "readonly", (tx, read, finish) => {
      read(tx.objectStore("meta").get("recent"), (recent: BrowserRecent[] | undefined) => {
        read(tx.objectStore("records").index("kind").getAll("media"), (rows: Row[]) => {
          const primary = new Map<string, LibraryRecord>();
          for (const row of rows) if (!primary.has(row.record.id)) primary.set(row.record.id, row.record);
          finish((recent ?? []).filter(entry => {
            const record = primary.get(entry.id);
            return record?.kind === "media" && record.value.file && fileKey(record.value.file) === fileKey(entry.file);
          }).slice(0, 20));
        });
      });
    }),
    rememberRecent(entries: BrowserRecent[], generation: number) {
      return transaction<BrowserRecent[]>(db, ["meta"], "readwrite", (tx, read, finish) => {
        const meta = tx.objectStore("meta");
        read(meta.get("identity"), (identity: Identity) => {
          if (identity.generation !== generation) throw new DataError("changed");
          read(meta.get("recent"), (recent: BrowserRecent[] | undefined) => {
            const result: BrowserRecent[] = [];
            for (const entry of [...entries, ...(recent ?? [])]) {
              if (result.some(saved => saved.id === entry.id)) continue;
              const handle = entry.handle ?? recent?.find(saved => saved.id === entry.id)?.handle;
              result.push({ ...entry, ...(handle ? { handle } : {}) });
              if (result.length === 20) break;
            }
            meta.put(result, "recent");
            finish(result);
          });
        });
      });
    },
    snapshot: () => transaction<Library>(db, ["records", "meta"], "readonly", (tx, read, finish) => read(tx.objectStore("records").getAll(), rows => read(tx.objectStore("meta").get("tombstones"), markers => finish(documentFrom(rows, markers))))),
    recovery: () => transaction<Recovery | undefined>(db, ["recovery"], "readonly", (tx, read, finish) => read(tx.objectStore("recovery").get("previous"), finish)),
    migrationWarnings: () => transaction<number>(db, ["meta"], "readonly", (tx, read, finish) => read(tx.objectStore("meta").get("identity"), (identity: Identity) => finish(identity.skippedLegacy))),
    playbackDefaults: () => transaction<{ settings: PlaybackSettings; generation: number }>(db, ["records", "meta"], "readonly", (tx, read, finish) => read(tx.objectStore("records").index("id").get("playback-settings"), (row: Row | undefined) => {
      if (row && (row.record.kind !== "settings" || !validSettings(row.record.value))) throw new DataError("storage");
      const settings = row?.record.value as PlaybackSettings ?? { ...defaultSettings };
      read(tx.objectStore("meta").get("identity"), (identity: Identity) => finish({ settings, generation: identity.generation }));
    })),
    saveSettings(settings: PlaybackSettings, generation: number) {
      if (!validSettings(settings)) return Promise.reject(new DataError("format"));
      return writePrimary("playback-settings", makeRecord("playback-settings", "settings", settings), generation);
    },
    async audioEffects(binding: Binding) {
      return transaction<AudioEffectsSettings | undefined>(db, ["records"], "readonly", (tx, read, finish) => read(tx.objectStore("records").getAll(), (rows: Row[]) => finish(recordingAudioEffects(rows.map(row => row.record), binding.mediaId))));
    },
    async saveAudioEffects(binding: Binding, value: AudioEffectsSettings) {
      if (!validAudioEffects(value)) throw new DataError("format");
      const id = "fx-" + await hashText(binding.mediaId);
      return writePrimary(id, makeRecord(id, "audio-effects", { mediaId: binding.mediaId, settings: value }), binding.generation);
    },
    tapeRate(binding: Binding) {
      return transaction<number>(db, ["meta"], "readonly", (tx, read, finish) => {
        read(tx.objectStore("meta").get(`tape-rate.${binding.mediaId}`), value => finish(validTapeRate(value) ? value : tapeCorrection.neutral));
      });
    },
    saveTapeRate(binding: Binding, value: number) {
      return transaction<void>(db, ["meta"], "readwrite", (tx, read, finish) => {
        const meta = tx.objectStore("meta");
        read(meta.get("identity"), (identity: Identity) => {
          if (identity.generation !== binding.generation) throw new DataError("changed");
          const key = `tape-rate.${binding.mediaId}`;
          if (value === tapeCorrection.neutral) meta.delete(key); else meta.put(value, key);
          finish();
        });
      });
    },
    openMedia(file: FileIdentity, mediaType: "audio" | "video", generation: number) {
      if (!validFile(file)) return Promise.reject(new DataError("format"));
      return transaction<Binding>(db, ["records", "bindings", "meta"], "readwrite", (tx, read, finish) => {
        const records = tx.objectStore("records");
        read(tx.objectStore("meta").get("identity"), (identity: Identity) => {
          if (identity.generation !== generation) throw new DataError("changed");
          const bind = (mediaId: string, progressId: string) => {
            tx.objectStore("bindings").put({ mediaId, progressId }, fileKey(file));
            tx.objectStore("meta").put(identity, "identity");
            finish({ mediaId, progressId, generation: identity.generation });
          };
          const locate = () => read(records.index("kind").getAll("media"), (rows: Row[]) => {
            const primary = new Map<string, LibraryRecord>();
            for (const row of rows) if (!primary.has(row.record.id)) primary.set(row.record.id, row.record);
            const matches = [...primary.values()].filter(record => record.kind === "media" && record.value.file && fileKey(record.value.file) === fileKey(file));
            const mediaId = matches.length === 1 ? matches[0].id : nextId(identity);
            if (matches.length !== 1) records.add({ record: makeRecord(mediaId, "media", { title: file.name, mediaType, file, sourceId: null }) });
            read(records.index("kind").getAll("progress"), (progress: Row[]) => {
              const primaryProgress = new Map<string, Row>();
              for (const row of progress) if (!primaryProgress.has(row.record.id)) primaryProgress.set(row.record.id, row);
              const existing = [...primaryProgress.values()].find(row => row.record.kind === "progress" && row.record.value.mediaId === mediaId);
              const progressId = existing?.record.id ?? nextId(identity);
              if (!existing) records.add({ record: makeRecord(progressId, "progress", { mediaId, position: 0, duration: 0, completed: false }) });
              bind(mediaId, progressId);
            });
          });
          read(tx.objectStore("bindings").get(fileKey(file)), (binding: Binding | undefined) => {
            if (!binding) { locate(); return; }
            read(records.index("id").get(binding.progressId), (row: Row | undefined) => {
              if (row?.record.kind === "progress" && row.record.value.mediaId === binding.mediaId) bind(binding.mediaId, binding.progressId);
              else locate();
            });
          });
        });
      });
    },
    rebindPlayback: (binding: Binding, expectedSource: string) => transaction<Binding | undefined>(db, ["records", "meta"], "readonly", (tx, read, finish) => {
      const records = tx.objectStore("records");
      read(tx.objectStore("meta").get("identity"), (identity: Identity) => {
        read(records.index("id").get(binding.mediaId), (media: Row | undefined) => {
          if (media?.record.kind !== "media" || canonical({ file: media.record.value.file, mediaType: media.record.value.mediaType, sourceId: media.record.value.sourceId }) !== expectedSource) { finish(undefined); return; }
          read(records.index("id").get(binding.progressId), (progress: Row | undefined) => {
            finish(progress?.record.kind === "progress" && progress.record.value.mediaId === binding.mediaId ? { ...binding, generation: identity.generation } : undefined);
          });
        });
      });
    }),
    position: (binding: Binding, pausedStartup = false) => transaction<number>(db, ["records", "meta"], "readonly", (tx, read, finish) => {
      read(tx.objectStore("meta").get("identity"), (identity: Identity) => {
        if (identity.generation !== binding.generation) throw new DataError("changed");
        read(tx.objectStore("records").index("id").get(binding.progressId), (row: Row | undefined) => {
          if (row?.record.kind !== "progress") throw new DataError("changed");
          finish(row.record.value.completed ? pausedStartup ? row.record.value.duration : 0 : row.record.value.position);
        });
      });
    }),
    saveProgress(binding: Binding, position: number, duration: number, completed: boolean) {
      if (![position, duration].every(value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER)) return Promise.reject(new DataError("format"));
      return writePrimary(binding.progressId, makeRecord(binding.progressId, "progress", { mediaId: binding.mediaId, position: completed ? 0 : position, duration, completed }), binding.generation);
    },
    importLibrary(incoming: Library, preferIncoming: boolean) {
      validateLibrary(incoming);
      return transaction<boolean>(db, ["records", "meta", "recovery"], "readwrite", (tx, read, finish) => {
        read(tx.objectStore("records").getAll(), (rows: Row[]) => {
          read(tx.objectStore("meta").get("tombstones"), (markers: Tombstone[] | undefined) => {
          const local = documentFrom(rows, markers);
          const merged = mergeLibraries(local, incoming, preferIncoming);
          if (!merged.changed) { finish(false); return; }
          read(tx.objectStore("meta").get("identity"), (identity: Identity) => {
            tx.objectStore("recovery").put({ createdAt: Date.now(), library: local }, "previous");
            writeRecords(tx.objectStore("records"), rows, merged.library.records);
            tx.objectStore("meta").put(merged.library.tombstones ?? [], "tombstones");
            tx.objectStore("meta").put(advanceIdentity(identity, merged.library), "identity");
            finish(true);
          });
          });
        });
      }, false);
    },
    restorePrevious(expected: string) {
      return transaction<void>(db, ["records", "meta", "recovery"], "readwrite", (tx, read, finish) => {
        read(tx.objectStore("recovery").get("previous"), (recovery: Recovery | undefined) => {
          if (!recovery) throw new DataError("storage");
          if (canonical(recovery) !== expected) throw new DataError("changed");
          validateLibrary(recovery.library);
          read(tx.objectStore("records").getAll(), (rows: Row[]) => {
            read(tx.objectStore("meta").get("tombstones"), (markers: Tombstone[] | undefined) => {
            const local = documentFrom(rows, markers);
            read(tx.objectStore("meta").get("identity"), (identity: Identity) => {
              tx.objectStore("recovery").put({ createdAt: Date.now(), library: local }, "previous");
              writeRecords(tx.objectStore("records"), rows, recovery.library.records);
              tx.objectStore("meta").put([...(markers ?? []), ...(recovery.library.tombstones ?? [])], "tombstones");
              tx.objectStore("meta").put(advanceIdentity(identity, recovery.library), "identity");
              finish();
            });
            });
          });
        });
      });
    },
  };
}
let connection: ReturnType<typeof connect> | undefined;
export function browserLibrary() {
  if (!connection) connection = connect().catch(error => { connection = undefined; throw error; });
  return connection;
}

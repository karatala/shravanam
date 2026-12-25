import { stampLocalChanges, newSyncState, validSyncState, acknowledgeChanges, resolveConflict, conflictChoices } from "../src/data/causal.ts";
import { mkdir, stat } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { isAbsolute, join } from "node:path";
import { canonical, DataError, defaultSettings, MAX_BYTES, validFile, validSettings, validateLibrary } from "../src/data/model.ts";
import { decodeArchive, encodeArchive, mergeLibraries } from "../src/data/archive.ts";
import { importYouTubeRecords } from "../src/youtube-library.ts";
import { removeBookmarksById } from "../src/library.ts";
import { purgeRecordingData, tombstonedRecordings, verifyTrashTargets } from "../src/recording-trash.ts";
import { sourceFeedPolicy } from "../src/source-feed-engine.ts";
import { feedRecordingIds } from "../src/source-feeds.ts";
import { recordingAudioEffects } from "../src/audio-effects.ts";
import { fileExt } from "../src/data/db/codes.ts";
import { tableProgressId, tableRecord } from "../src/data/db/records.ts";
import { createLibraryFiles } from "./library-files.js";

const clone = value => structuredClone(value);
const hash = value => createHash("sha256").update(value).digest("hex");
const primary = library => [...new Map([...library.records].reverse().map(record => [record.id, record])).values()];
const keyValid = key => typeof key === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(key) && !["__proto__", "constructor", "prototype"].includes(key);
const pathValid = path => typeof path === "string" && isAbsolute(path) && !path.includes("\0");

/** Checks the complete contents of library.json and gives them back. */
export function validateStore(value) {
  if (!value || Object.keys(value).filter(key => key !== "sync" && key !== "sourceFeeds").sort().join(",") !== "bindings,identity,library,migrated,previous,version" || value.version !== 1 || typeof value.migrated !== "boolean") throw new DataError("format");
  const identity = value.identity;
  if (!identity || Object.keys(identity).sort().join(",") !== "counter,generation,prefix,revision" || !/^d[a-f0-9]{32}$/.test(identity.prefix) || ![identity.counter, identity.generation, identity.revision].every(number => Number.isSafeInteger(number) && number >= 0)) throw new DataError("format");
  validateLibrary(value.library);
  if (value.sync !== undefined && !validSyncState(value.sync)) throw new DataError("format");
  if (value.previous !== null) {
    if (!value.previous || Object.keys(value.previous).sort().join(",") !== "createdAt,library" || !Number.isSafeInteger(value.previous.createdAt) || value.previous.createdAt < 0) throw new DataError("format");
    validateLibrary(value.previous.library);
  }
  if (!value.bindings || typeof value.bindings !== "object" || Array.isArray(value.bindings) || Object.keys(value.bindings).length > 20000) throw new DataError("format");
  for (const [key, binding] of Object.entries(value.bindings)) {
    if (!keyValid(key) || !binding || Object.keys(binding).some(field => !["mediaId", "progressId", "path", "source"].includes(field)) || typeof binding.mediaId !== "string" || typeof binding.progressId !== "string" || (binding.path !== undefined && !pathValid(binding.path))) throw new DataError("format");
    if (binding.source !== undefined) {
      let source;
      try { source = new URL(binding.source); } catch { throw new DataError("format"); }
      if (typeof binding.source !== "string" || binding.source.length > 8192 || !["http:", "https:"].includes(source.protocol) || source.username || source.password) throw new DataError("format");
    }
  }
  return value;
}

/** The tables of shravanam.db for a library that is not in library.json. @type {WeakMap<object, import("./library-tables.js").OpenTables>} */
const tablesOf = new WeakMap();
function nextId(store, kind) {
  if (kind === "media" && tablesOf.has(store.identity)) return /** @type {import("./library-tables.js").OpenTables} */ (tablesOf.get(store.identity)).nextMediaId();
  if (!Number.isSafeInteger(store.identity.counter + 1)) throw new DataError("storage");
  return `${store.identity.prefix}-${(++store.identity.counter).toString(36)}`;
}

function putRecord(store, kind, value, id = kind === "settings" ? "playback-settings" : nextId(store, kind)) {
  const variants = store.library.records.filter(record => record.id === id);
  if (variants.length && variants[0].kind !== kind) throw new DataError("identity");
  if (variants.length && canonical(variants[0].value) === canonical(value)) return variants[0];
  const updatedAt = Math.max(Date.now(), ...variants.map(record => record.updatedAt + 1));
  if (!Number.isSafeInteger(updatedAt)) throw new DataError("storage");
  const record = { id, kind, updatedAt, value: clone(value) };
  const idx = store.library.records.findIndex(saved => saved.id === id);
  if (idx < 0) store.library.records.push(record);
  else store.library.records[idx] = record;
  return record;
}

function activeBinding(store, key) {
  const binding = Object.hasOwn(store.bindings, key) ? store.bindings[key] : undefined;
  if (!binding) return undefined;
  const media = store.library.records.find(record => record.id === binding.mediaId);
  const progress = store.library.records.find(record => record.id === binding.progressId);
  return media?.kind === "media" && progress?.kind === "progress" && progress.value.mediaId === media.id ? { ...binding, generation: store.identity.generation } : undefined;
}

function bindMedia(store, key, mediaId, access = {}) {
  if (!keyValid(key)) throw new DataError("format");
  const progressId = tablesOf.has(store.identity) ? tableProgressId(mediaId) : `p-${hash(`${store.identity.prefix}:${mediaId}`)}`;
  const progress = primary(store.library).find(record => record.id === progressId && record.kind === "progress" && record.value.mediaId === mediaId);
  if (!progress) putRecord(store, "progress", { mediaId, position: 0, duration: 0, completed: false }, progressId);
  store.bindings[key] = { mediaId, progressId, ...access };
  return { mediaId, progressId, generation: store.identity.generation };
}

function bindLocal(store, entry) {
  if (!keyValid(entry.key) || (entry.file !== null && !validFile(entry.file)) || (entry.path !== undefined && !pathValid(entry.path))) throw new DataError("format");
  const existing = activeBinding(store, entry.key);
  if (existing) {
    if (entry.path) store.bindings[entry.key].path = entry.path;
    const media = store.library.records.find(record => record.id === existing.mediaId);
    if (!media.value.file && entry.file && media.value.sourceId === null) putRecord(store, "media", { ...media.value, file: entry.file }, media.id);
    return { mediaId: existing.mediaId, progressId: existing.progressId, generation: store.identity.generation };
  }
  // The tables know a file by its name and size, so the same file with another date is the same recording.
  const known = tablesOf.has(store.identity) ? file => fileExt(file.name, file.size) : canonical;
  const matches = entry.file ? primary(store.library).filter(record => record.kind === "media" && record.value.file && known(record.value.file) === known(entry.file)) : [];
  const match = tablesOf.has(store.identity) ? matches.find(record => record.value.sourceId === null) : matches.length === 1 ? matches[0] : undefined;
  if (match && canonical(match.value.file) !== canonical(entry.file)) putRecord(store, "media", { ...match.value, file: entry.file }, match.id);
  const mediaId = match ? match.id : putRecord(store, "media", { title: entry.name, mediaType: entry.kind, file: entry.file, sourceId: null }).id;
  return bindMedia(store, entry.key, mediaId, entry.path ? { path: entry.path } : {});
}

function bindSource(store, entry) {
  if (!keyValid(entry.key)) throw new DataError("format");
  const matching = primary(store.library).find(record => record.kind === "source" && record.value.url === entry.url);
  const sourceId = matching?.id ?? `s-${hash(entry.url)}`;
  const matchingMedia = primary(store.library).find(record => record.kind === "media" && record.value.sourceId === sourceId);
  const mediaId = matchingMedia?.id ?? `m-${hash(entry.url)}`;
  const sourceTitle = matching && matching.value.title !== entry.title && matchingMedia && feedRecordingIds(store.library).has(mediaId) ? matching.value.title : entry.title;
  putRecord(store, "source", { title: sourceTitle, url: entry.url, sourceType: entry.sourceType ?? matching?.value.sourceType ?? "video" }, sourceId);
  const previous = matchingMedia?.value;
  const title = previous?.title && previous.title !== matching?.value.title ? previous.title : sourceTitle;
  putRecord(store, "media", { ...previous, title, mediaType: entry.kind ?? "video", file: previous?.file ?? null, sourceId }, mediaId);
  const existing = Object.hasOwn(store.bindings, entry.key) ? store.bindings[entry.key] : {};
  return bindMedia(store, entry.key, mediaId, { ...(existing.path ? { path: existing.path } : {}), source: entry.url });
}

function advanceGeneration(store) {
  store.identity.generation++;
  for (const record of store.library.records) {
    if (!record.id.startsWith(store.identity.prefix + "-")) continue;
    const counter = Number.parseInt(record.id.slice(store.identity.prefix.length + 1), 36);
    if (Number.isSafeInteger(counter) && record.id === `${store.identity.prefix}-${counter.toString(36)}`) store.identity.counter = Math.max(store.identity.counter, counter);
  }
}

/**
 * Records as the tables keep them. One recording can have only one chapter at one place.
 * A record that differs only by the part that the tables round off keeps its date: opening a recording is not listening to it.
 */
function asTables(records, saved) {
  const taken = new Set(), before = new Map(saved.map(record => [record.id, record]));
  return records.map(record => {
    const next = tableRecord(record), previous = before.get(record.id);
    return previous && previous.updatedAt !== next.updatedAt && canonical(previous.value) === canonical(next.value) ? previous : next;
  }).filter(record => {
    if (record.kind !== "chapter") return true;
    const place = `${record.value.mediaId}@${record.value.start}`;
    return !taken.has(place) && taken.add(place);
  });
}
const fileInUse = title => new Error(`This file is already in the library as "${title}". Open that recording, or move it to Trash and delete it, then link the file again. / Этот файл уже есть в библиотеке как «${title}». Откройте ту запись или удалите её через корзину, затем свяжите файл снова.`);

/**
 * `files` reads and writes library.json; with a key it keeps the file encrypted. A file that cannot be read or decrypted stops here and is never replaced by a new library.
 * With `tables` the library is in shravanam.db: this module keeps the same records and rules, and only the loading and saving are different.
 * @param {string} profile
 * @param {ReturnType<typeof createLibraryFiles>} [files]
 * @param {import("./library-tables.js").OpenTables | null} [tables]
 */
export async function createLibraryStore(profile, files = createLibraryFiles(profile), tables = null) {
  await mkdir(profile, { recursive: true, mode: 0o700 });
  const filename = join(profile, "library.json");
  let store;
  let created = false;
  if (tables) { store = validateStore(await tables.load()); tablesOf.set(store.identity, tables); }
  else try {
    if ((await stat(filename)).size > MAX_BYTES * 3) throw new DataError("size");
    store = validateStore(JSON.parse(await files.read("library.json")));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    store = { version: 1, identity: { prefix: `d${randomBytes(16).toString("hex")}`, counter: 0, generation: 0, revision: 0 }, library: { schemaVersion: 1, records: [] }, bindings: {}, previous: null, migrated: false };
    putRecord(store, "settings", defaultSettings);
    created = true;
  }
  if (!store.sync) {
    store.sync = newSyncState();
    store.library = stampLocalChanges({schemaVersion:1,records:[]}, store.library, store.identity.prefix, store.sync);
    created = true;
  }
  if (created && !tables) {
    await files.write("library.json", JSON.stringify(store));
  }
  let serial = Promise.resolve();
  /** With unchanged, a save that would change nothing returns the saved record without a copy of the whole store. */
  function transaction(action, local = true, unchanged) {
    const result = serial.then(async () => {
      const saved = unchanged?.(store);
      if (saved) return clone(saved);
      const draft = clone(store);
      if (tables) tablesOf.set(draft.identity, tables);
      const value = await action(draft);
      if (tables) draft.library.records = asTables(draft.library.records, store.library.records);
      else if (local) draft.library = stampLocalChanges(store.library, draft.library, draft.identity.prefix, draft.sync);
      validateStore(draft);
      if (canonical(draft) !== canonical(store)) {
        draft.identity.revision++;
        validateStore(draft);
        try {
          if (tables) await tables.save(store, draft);
          else await files.write("library.json", JSON.stringify(draft));
        } catch (error) { throw Object.assign(new DataError("storage"), { cause: error }); }
        store = draft;
      }
      return clone(value);
    });
    serial = result.catch(() => {});
    return result;
  }
  /** Runs a change of the complete library in the tables, one after another with the other changes. */
  function exchange(action) {
    const result = serial.then(async () => {
      try { return await action(); }
      catch (error) { throw error instanceof DataError ? error : Object.assign(new DataError("storage"), { cause: error }); }
    });
    serial = result.catch(() => {});
    return result;
  }
  const beforeChange = () => ({ createdAt: Date.now(), library: clone(store.library) });
  const api = {
    /** True when the library is in shravanam.db. */
    database: Boolean(tables),
    /**
     * Changes the tables for the exchange with other devices and then reads the library again.
     * @template {{ changed: boolean }} Result
     * @param {(tables: import("./library-tables.js").OpenTables) => Result | Promise<Result>} action
     * @returns {Promise<Result>}
     */
    exchangeTables(action) {
      return exchange(async () => {
        if (!tables) throw new DataError("storage");
        const result = await action(tables);
        if (result.changed) { store = { ...await tables.load(), identity: store.identity }; advanceGeneration(store); store.identity.revision++; }
        return result;
      });
    },    /** What an import of these records adds to this library. @param {import("../src/data/model.ts").Library} incoming */
    previewImport(incoming) {
      if (tables) return exchange(() => tables.preview(clone(validateLibrary(incoming)), store.library));
      const { added, conflicts, duplicates } = mergeLibraries(store.library, incoming);
      return Promise.resolve({ added, conflicts, duplicates });
    },
    feedAction(action, now = Date.now()) {
      return transaction(draft => { const result = sourceFeedPolicy(draft.library, draft.sourceFeeds, action, now, Intl.DateTimeFormat().resolvedOptions().locale); draft.library = result.library; draft.sourceFeeds = result.local; return { state: result.state, operation: result.operation, pending: result.pending, scheduled: result.scheduled }; });
    },
    snapshot: () => clone(store.library),
    /** Saved audio settings of one recording, read without a copy of the whole library. */
    audioEffects(mediaId) { const settings = recordingAudioEffects(store.library.records, mediaId); return settings ? clone(settings) : undefined; },
    pendingChanges: () => store.sync.pending.length,
    bindMediaAsset(mediaId,entry,expected) {
      return transaction(draft=>{
        const media=draft.library.records.find(record=>record.id===mediaId&&record.kind==="media");
        if(!media||canonical(media)!==expected||!validFile(entry.file)||!entry.file.sha256||!pathValid(entry.path)||(!media.value.sourceId&&media.value.mediaType!==entry.kind)||!keyValid(entry.key))throw new DataError("changed");
        putRecord(draft,"media",{...media.value,file:entry.file},mediaId);
        for(const binding of Object.values(draft.bindings))if(binding.mediaId===mediaId&&binding.path)binding.path=entry.path;
        return bindMedia(draft,entry.key,mediaId,{path:entry.path,...(media.value.sourceId?{source:draft.library.records.find(record=>record.id===media.value.sourceId&&record.kind==="source")?.value.url}:{})});
      });
    },
    relinkFile(mediaId, entry, generation, expected) {
      return transaction(draft => {
        const media = draft.library.records.find(record => record.id === mediaId && record.kind === "media");
        if (!media || media.value.sourceId || draft.identity.generation !== generation || canonical(media) !== expected || !validFile(entry.file) || !entry.file.sha256 || !pathValid(entry.path) || !keyValid(entry.key) || media.value.mediaType !== entry.kind) throw new DataError("changed");
        const other = tables && primary(draft.library).find(record => record.kind === "media" && record.id !== mediaId && record.value.sourceId === null && record.value.file && fileExt(record.value.file.name, record.value.file.size) === fileExt(entry.file.name, entry.file.size));
        if (other) throw fileInUse(other.value.title);
        putRecord(draft, "media", {...media.value,file:entry.file}, mediaId);
        for (const binding of Object.values(draft.bindings)) if (binding.mediaId === mediaId && binding.path) binding.path = entry.path;
        return bindMedia(draft,entry.key,mediaId,{path:entry.path});
      });
    },
    resolveConflict(id, index, expected) { return transaction(draft => { if (canonical(conflictChoices(draft.library, id)) !== expected) throw new DataError("changed"); draft.previous = {createdAt:Date.now(),library:clone(draft.library)}; draft.library = resolveConflict(draft.library, id, index); advanceGeneration(draft); }); },
    acknowledge: changes => transaction(draft => { acknowledgeChanges(draft.sync, changes); }, false),
    generation: () => store.identity.generation,
    deviceId: () => store.identity.prefix,
    revision: () => store.identity.revision,
    recovery: () => clone(store.previous),
    binding: key => { const binding = activeBinding(store, key); return binding ? { mediaId: binding.mediaId, progressId: binding.progressId, generation: binding.generation } : undefined; },
    purgedBindingKeys() {
      if (tables) { const live = new Set(store.library.records.flatMap(record => record.kind === "media" ? [record.id] : [])); return new Set(Object.keys(store.bindings).filter(key => !live.has(store.bindings[key].mediaId))); }
      const deleted = tombstonedRecordings(store.library);
      return new Set(Object.keys(store.bindings).filter(key => deleted.has(store.bindings[key].mediaId)));
    },
    localMediaIds() {
      const records = new Map(primary(store.library).map(record => [record.id, record]));
      return new Set(Object.values(store.bindings).flatMap(binding => {
        const progress = records.get(binding.progressId);
        return binding.path && records.get(binding.mediaId)?.kind === "media" && progress?.kind === "progress" && progress.value.mediaId === binding.mediaId ? [binding.mediaId] : [];
      }));
    },
    resolve(mediaId) {
      const entries = Object.entries(store.bindings).filter(([key]) => activeBinding(store, key)?.mediaId === mediaId);
      const entry = entries.find(([, binding]) => binding.path) ?? entries[0];
      return entry ? clone({ key: entry[0], ...entry[1] }) : undefined;
    },
    bindLocal: entry => transaction(draft => bindLocal(draft, entry)),
    bindSource: entry => transaction(draft => bindSource(draft, entry)),
    bindAlias(key, mediaId, path) {
      return transaction(draft => {
        if (!draft.library.records.some(record => record.id === mediaId && record.kind === "media") || (path !== undefined && !pathValid(path))) throw new DataError("reference");
        return bindMedia(draft, key, mediaId, path ? { path } : {});
      });
    },
    /** Links a copy from the library folder. It takes the place of the files of this recording that are missing now. */
    bindCopy(key, mediaId, path) {
      return transaction(draft => {
        if (!draft.library.records.some(record => record.id === mediaId && record.kind === "media") || !pathValid(path)) throw new DataError("reference");
        for (const binding of Object.values(draft.bindings)) if (binding.mediaId === mediaId && binding.path) binding.path = path;
        return bindMedia(draft, key, mediaId, { path });
      });
    },
    /** Files of these recordings on this device. @param {ReadonlySet<string>} mediaIds @returns {string[]} */
    paths: mediaIds => [...new Set(Object.values(store.bindings).flatMap(binding => binding.path && mediaIds.has(binding.mediaId) ? [binding.path] : []))],
    /** Forgets a file, but not its recording. Returns the keys of this file. @param {string} path @returns {Promise<string[]>} */
    unbindPath(path) {
      return transaction(draft => Object.entries(draft.bindings).flatMap(([key, binding]) => {
        if (binding.path !== path) return [];
        if (binding.source) { delete binding.path; return []; }
        delete draft.bindings[key];
        return [key];
      }));
    },
    put: (kind, value, id, expectedGeneration, expectedSource) => transaction(draft => {
      if (expectedGeneration !== undefined && draft.identity.generation !== expectedGeneration) throw new DataError("changed");
      if(expectedSource){const media=draft.library.records.find(record=>record.id===expectedSource.mediaId&&record.kind==="media");if(!media||canonical(media.value.file)!==canonical(expectedSource.file)||!Object.values(draft.bindings).some(binding=>binding.mediaId===expectedSource.mediaId&&binding.path===expectedSource.path))throw new DataError("changed");}
      return putRecord(draft, kind, value, id);
    }, true, expectedGeneration === undefined && !expectedSource ? current => {
      const target = id ?? (kind === "settings" ? "playback-settings" : undefined);
      const record = target ? current.library.records.find(saved => saved.id === target) : undefined;
      return record?.kind === kind && canonical(record.value) === canonical(value) ? record : undefined;
    } : undefined),
    removeBookmarks(ids) {
      return transaction(draft => {
        const next = removeBookmarksById(draft.library, ids);
        if (next.records.length === draft.library.records.length) return;
        draft.previous = { createdAt: Date.now(), library: clone(draft.library) };
        draft.library = next;
      });
    },
    purgeRecordings(targets, activeId) {
      return transaction(draft => {
        const ids = verifyTrashTargets(draft.library, targets, activeId);
        draft.library = purgeRecordingData(draft.library, ids);
        if (draft.previous) draft.previous.library = purgeRecordingData(draft.previous.library, ids);
        const keys = [];
        for (const [key, binding] of Object.entries(draft.bindings)) {
          if (!ids.has(binding.mediaId)) continue;
          draft.bindings[key] = { mediaId: binding.mediaId, progressId: binding.progressId };
          keys.push(key);
        }
        return keys;
      });
    },
    importYouTube(mediaId, payload, language, generation) {
      return transaction(draft => {
        if (generation !== draft.identity.generation) throw new DataError("changed");
        draft.library.records.push(...importYouTubeRecords(draft.library, mediaId, payload, language));
      });
    },
    position(binding) {
      if (binding.generation !== store.identity.generation) throw new DataError("changed");
      const progress = store.library.records.find(record => record.id === binding.progressId && record.kind === "progress" && record.value.mediaId === binding.mediaId);
      if (!progress) throw new DataError("changed");
      return progress.value.completed ? 0 : progress.value.position;
    },
    saveProgress(binding, position, duration, completed) {
      return transaction(draft => {
        if (binding.generation !== draft.identity.generation) throw new DataError("changed");
        const progress = draft.library.records.find(record => record.id === binding.progressId && record.kind === "progress" && record.value.mediaId === binding.mediaId);
        if (!progress) throw new DataError("changed");
        return putRecord(draft, "progress", { mediaId: binding.mediaId, position: completed ? 0 : position, duration, completed }, binding.progressId);
      }, true, current => {
        if (binding.generation !== current.identity.generation) return undefined;
        const progress = current.library.records.find(record => record.id === binding.progressId && record.kind === "progress" && record.value.mediaId === binding.mediaId);
        return progress && canonical(progress.value) === canonical({ mediaId: binding.mediaId, position: completed ? 0 : position, duration, completed }) ? progress : undefined;
      });
    },
    importLibrary(incoming, preferIncoming = false, exact = false) {
      if (exact) return api.replaceLibrary(incoming, false);
      const checked = clone(validateLibrary(incoming));
      if (tables) return exchange(async () => {
        const counts = tables.preview(checked, store.library), changed = counts.added + counts.conflicts > 0;
        if (changed) { store = { ...await tables.merge(checked, preferIncoming, beforeChange()), identity: store.identity }; advanceGeneration(store); store.identity.revision++; }
        return { library: clone(store.library), changed, ...counts };
      });
      return transaction(draft => {
        const merged = mergeLibraries(draft.library, checked, preferIncoming);
        if (merged.changed) {
          draft.previous = { createdAt: Date.now(), library: clone(draft.library) };
          draft.library = merged.library;
          advanceGeneration(draft);
        }
        return merged;
      }, false);
    },
    restorePrevious(expected) {
      if (tables) return exchange(async () => {
        if (!store.previous) throw new DataError("storage");
        if (expected !== undefined && canonical(store.previous) !== expected) throw new DataError("changed");
        store = { ...await tables.replace(clone(store.previous.library), beforeChange()), identity: store.identity };
        advanceGeneration(store); store.identity.revision++;
      });
      return transaction(draft => {
        if (!draft.previous) throw new DataError("storage");
        if (expected !== undefined && canonical(draft.previous) !== expected) throw new DataError("changed");
        const previous = draft.previous.library;
        draft.previous = { createdAt: Date.now(), library: clone(draft.library) };
        draft.library = previous;
        advanceGeneration(draft);
      });
    },
    replaceLibrary(snapshot, local = true) {
      const checked = clone(validateLibrary(snapshot));
      if (tables) return exchange(async () => {
        if (canonical(store.library) === canonical(checked)) return;
        store = { ...await tables.replace(checked, beforeChange()), identity: store.identity };
        advanceGeneration(store); store.identity.revision++;
      });
      return transaction(draft => {
        if (canonical(draft.library) === canonical(checked)) return;
        draft.previous = { createdAt: Date.now(), library: clone(draft.library) };
        draft.library = checked;
        advanceGeneration(draft);
      }, local);
    },
    exportArchive: async () => { await serial; return encodeArchive(store.library); },
    importArchive: async (text, preferIncoming = false) => api.importLibrary((await decodeArchive(text)).payload, preferIncoming),
    migrateLegacy(legacy) {
      return transaction(async draft => {
        if (draft.migrated) return false;
        const settings = { speed: legacy.speed, backward: legacy.backward, forward: legacy.forward };
        if (validSettings(settings)) putRecord(draft, "settings", settings);
        for (const source of legacy.links ?? []) {
          const binding = bindSource(draft, { key: source.id, title: source.name, url: source.url, kind: source.kind });
          const position = legacy.positions?.[source.id];
          if (Number.isFinite(position) && position >= 0) putRecord(draft, "progress", { mediaId: binding.mediaId, position, duration: 0, completed: false }, binding.progressId);
        }
        for (const entry of legacy.recent ?? []) {
          let file = null;
          try { const metadata = await stat(entry.path); if (metadata.isFile()) file = { name: entry.name, size: metadata.size, lastModified: Math.trunc(metadata.mtimeMs) }; } catch { /* Keep unavailable files for later relinking. */ }
          const sourceKey = legacy.sourceBindings?.[entry.id];
          const source = sourceKey ? activeBinding(draft, sourceKey) : undefined;
          const binding = source ? bindMedia(draft, entry.id, source.mediaId, { path: entry.path }) : bindLocal(draft, { key: entry.id, name: entry.title ?? entry.name, kind: entry.kind, file, path: entry.path });
          const position = legacy.positions?.[sourceKey ?? entry.id];
          if (Number.isFinite(position) && position >= 0) putRecord(draft, "progress", { mediaId: binding.mediaId, position, duration: 0, completed: false }, binding.progressId);
        }
        draft.migrated = true;
        return true;
      });
    },
  };
  return api;
}

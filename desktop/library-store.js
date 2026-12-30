import { validSyncState } from "../src/data/causal.ts";
import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";
import { canonical, DataError, validFile, validateLibrary } from "../src/data/model.ts";
import { decodeArchive, encodeArchive } from "../src/data/archive.ts";
import { importYouTubeRecords } from "../src/youtube-library.ts";
import { removeBookmarksById } from "../src/library.ts";
import { purgeRecordingData, verifyTrashTargets } from "../src/recording-trash.ts";
import { sourceFeedPolicy } from "../src/source-feed-engine.ts";
import { feedRecordingIds } from "../src/source-feeds.ts";
import { recordingAudioEffects } from "../src/audio-effects.ts";
import { fileExt } from "../src/data/db/codes.ts";
import { tableProgressId, tableRecord } from "../src/data/db/records.ts";
import { recordOf, recordsOf } from "./library-links.js";
/** @import { FileIdentity, Library, LibraryRecord, RecordKind, Values } from "../src/data/model.ts" */
/** @import { TrashTarget } from "../src/recording-trash.ts" */
/** @import { FeedAction } from "../src/source-feed-engine.ts" */
/** @import { YouTubeLibraryMetadata } from "../src/youtube-library.ts" */
/** @import { LibraryState, LocalEntry, PlaybackBinding, SourceEntry, StoreBinding } from "./types.d.ts" */

/** @template Value @param {Value} value @returns {Value} */
const clone = value => structuredClone(value);
/** @param {string} value */
const hash = value => createHash("sha256").update(value).digest("hex");
/** One record of each ID. @param {Library} library */
const primary = library => [...new Map([...library.records].reverse().map(record => [record.id, record])).values()];
/** @param {unknown} key @returns {key is string} */
const keyValid = key => typeof key === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(key) && !["__proto__", "constructor", "prototype"].includes(key);
/** @param {unknown} path @returns {path is string} */
const pathValid = path => typeof path === "string" && isAbsolute(path) && !path.includes("\0");

/** @param {unknown} key @param {unknown} input */
export function validBinding(key, input) {
  const binding = /** @type {StoreBinding} */ (input);
  if (!keyValid(key) || !binding || Object.keys(binding).some(field => !["mediaId", "progressId", "path", "source"].includes(field)) || typeof binding.mediaId !== "string" || typeof binding.progressId !== "string" || (binding.path !== undefined && !pathValid(binding.path))) return false;
  if (binding.source === undefined) return true;
  let source;
  try { source = new URL(binding.source); } catch { return false; }
  return typeof binding.source === "string" && binding.source.length <= 8192 && ["http:", "https:"].includes(source.protocol) && !source.username && !source.password;
}

/** Checks the complete state of a library and gives it back. The library.json of an earlier version had the same form. @param {unknown} input */
export function validateStore(input) {
  const value = /** @type {LibraryState} */ (input);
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
  if (!Object.entries(value.bindings).every(([key, binding]) => validBinding(key, binding))) throw new DataError("format");
  return value;
}

/** The tables of shravanam.db that keep a library. @type {WeakMap<object, import("./library-tables.js").OpenTables>} */
const tablesOf = new WeakMap();
/** @param {LibraryState} store @param {RecordKind} kind @returns {string} */
function nextId(store, kind) {
  if (kind === "media") return /** @type {import("./library-tables.js").OpenTables} */ (tablesOf.get(store.identity)).nextMediaId();
  if (!Number.isSafeInteger(store.identity.counter + 1)) throw new DataError("storage");
  return `${store.identity.prefix}-${(++store.identity.counter).toString(36)}`;
}

/** @template {RecordKind} Kind @param {LibraryState} store @param {Kind} kind @param {Values[Kind]} value @param {string} [id] @returns {LibraryRecord} */
function putRecord(store, kind, value, id = kind === "settings" ? "playback-settings" : nextId(store, kind)) {
  const variants = store.library.records.filter(record => record.id === id);
  if (variants.length && variants[0].kind !== kind) throw new DataError("identity");
  if (variants.length && canonical(variants[0].value) === canonical(value)) return variants[0];
  const updatedAt = Math.max(Date.now(), ...variants.map(record => record.updatedAt + 1));
  if (!Number.isSafeInteger(updatedAt)) throw new DataError("storage");
  const record = /** @type {LibraryRecord} */ ({ id, kind, updatedAt, value: clone(value) });
  const idx = store.library.records.findIndex(saved => saved.id === id);
  if (idx < 0) store.library.records.push(record);
  else store.library.records[idx] = record;
  return record;
}

/** @param {LibraryState} store @param {string} key */
function activeBinding(store, key) {
  const binding = Object.hasOwn(store.bindings, key) ? store.bindings[key] : undefined;
  if (!binding) return undefined;
  const media = recordOf(store.library.records, "media", binding.mediaId);
  const progress = recordOf(store.library.records, "progress", binding.progressId);
  return media && progress && progress.value.mediaId === media.id ? { ...binding, generation: store.identity.generation } : undefined;
}

/** @param {LibraryState} store @param {string} key @param {string} mediaId @param {{ path?: string, source?: string }} [access] @returns {PlaybackBinding} */
function bindMedia(store, key, mediaId, access = {}) {
  if (!keyValid(key)) throw new DataError("format");
  const progressId = tableProgressId(mediaId);
  if (recordOf(primary(store.library), "progress", progressId)?.value.mediaId !== mediaId) putRecord(store, "progress", { mediaId, position: 0, duration: 0, completed: false }, progressId);
  store.bindings[key] = { mediaId, progressId, ...access };
  return { mediaId, progressId, generation: store.identity.generation };
}

/** @param {LibraryState} store @param {LocalEntry} entry @returns {PlaybackBinding} */
function bindLocal(store, entry) {
  const { file } = entry;
  if (!keyValid(entry.key) || (file !== null && !validFile(file)) || (entry.path !== undefined && !pathValid(entry.path))) throw new DataError("format");
  const existing = activeBinding(store, entry.key);
  if (existing) {
    if (entry.path) store.bindings[entry.key].path = entry.path;
    const media = recordOf(store.library.records, "media", existing.mediaId);
    if (media && !media.value.file && file && media.value.sourceId === null) putRecord(store, "media", { ...media.value, file }, media.id);
    return { mediaId: existing.mediaId, progressId: existing.progressId, generation: store.identity.generation };
  }
  // The tables know a file by its name and size, so the same file with another date is the same recording.
  const match = file ? recordsOf(primary(store.library), "media").find(record => record.value.sourceId === null && record.value.file && fileExt(record.value.file.name, record.value.file.size) === fileExt(file.name, file.size)) : undefined;
  if (match && canonical(match.value.file) !== canonical(file)) putRecord(store, "media", { ...match.value, file }, match.id);
  const mediaId = match ? match.id : putRecord(store, "media", { title: entry.name, mediaType: entry.kind, file, sourceId: null }).id;
  return bindMedia(store, entry.key, mediaId, entry.path ? { path: entry.path } : {});
}

/** @param {LibraryState} store @param {SourceEntry} entry @returns {PlaybackBinding} */
function bindSource(store, entry) {
  if (!keyValid(entry.key)) throw new DataError("format");
  const matching = recordsOf(primary(store.library), "source").find(record => record.value.url === entry.url);
  const sourceId = matching?.id ?? `s-${hash(entry.url)}`;
  const matchingMedia = recordsOf(primary(store.library), "media").find(record => record.value.sourceId === sourceId);
  const mediaId = matchingMedia?.id ?? `m-${hash(entry.url)}`;
  const sourceTitle = matching && matching.value.title !== entry.title && matchingMedia && feedRecordingIds(store.library).has(mediaId) ? matching.value.title : entry.title;
  putRecord(store, "source", { title: sourceTitle, url: entry.url, sourceType: entry.sourceType ?? matching?.value.sourceType ?? "video" }, sourceId);
  const previous = matchingMedia?.value;
  const title = previous?.title && previous.title !== matching?.value.title ? previous.title : sourceTitle;
  putRecord(store, "media", { ...previous, title, mediaType: entry.kind ?? "video", file: previous?.file ?? null, sourceId }, mediaId);
  const existing = Object.hasOwn(store.bindings, entry.key) ? store.bindings[entry.key] : undefined;
  return bindMedia(store, entry.key, mediaId, { ...(existing?.path ? { path: existing.path } : {}), source: entry.url });
}

/** @param {LibraryState} store */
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
 * @param {LibraryRecord[]} records @param {LibraryRecord[]} saved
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
/** @param {string} title */
const fileInUse = title => new Error(`This file is already in the library as "${title}". Open that recording, or move it to Trash and delete it, then link the file again. / Этот файл уже есть в библиотеке как «${title}». Откройте ту запись или удалите её через корзину, затем свяжите файл снова.`);

/**
 * The records and the rules of the library in memory. `tables` loads and saves them in shravanam.db.
 * @param {import("./library-tables.js").OpenTables} tables
 */
export async function createLibraryStore(tables) {
  let store = validateStore(await tables.load());
  tablesOf.set(store.identity, tables);
  /** @type {Promise<unknown>} */
  let serial = Promise.resolve();
  /**
   * With unchanged, a save that would change nothing returns the saved record without a copy of the whole store.
   * @template Value @param {(draft: LibraryState) => Value | Promise<Value>} action @param {(store: LibraryState) => Value | undefined} [unchanged] @returns {Promise<Value>}
   */
  function transaction(action, unchanged) {
    const result = serial.then(async () => {
      const saved = unchanged?.(store);
      if (saved) return clone(saved);
      const draft = clone(store);
      tablesOf.set(draft.identity, tables);
      const value = await action(draft);
      draft.library.records = asTables(draft.library.records, store.library.records);
      validateStore(draft);
      if (canonical(draft) !== canonical(store)) {
        draft.identity.revision++;
        validateStore(draft);
        try { await tables.save(store, draft); }
        catch (error) { throw Object.assign(new DataError("storage"), { cause: error }); }
        store = draft;
      }
      return clone(value);
    });
    serial = result.catch(() => {});
    return result;
  }
  /** Runs a change of the complete library in the tables, one after another with the other changes. @template Value @param {() => Value | Promise<Value>} action @returns {Promise<Value>} */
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
    /**
     * Changes the tables for the exchange with other devices and then reads the library again.
     * @template {{ changed: boolean }} Result
     * @param {(tables: import("./library-tables.js").OpenTables) => Result | Promise<Result>} action
     * @returns {Promise<Result>}
     */
    exchangeTables(action) {
      return exchange(async () => {
        const result = await action(tables);
        if (result.changed) { store = { ...await tables.load(), identity: store.identity }; advanceGeneration(store); store.identity.revision++; }
        return result;
      });
    },
    /** What an import of these records adds to this library. @param {import("../src/data/model.ts").Library} incoming */
    previewImport(incoming) {
      return exchange(() => tables.preview(clone(validateLibrary(incoming)), store.library));
    },
    /** @param {FeedAction} action */
    feedAction(action, now = Date.now()) {
      return transaction(draft => { const result = sourceFeedPolicy(draft.library, draft.sourceFeeds, action, now, Intl.DateTimeFormat().resolvedOptions().locale); draft.library = result.library; draft.sourceFeeds = result.local; return { state: result.state, operation: result.operation, pending: result.pending, scheduled: result.scheduled }; });
    },
    snapshot: () => clone(store.library),
    /** Saved audio settings of one recording, read without a copy of the whole library. @param {string | null} mediaId */
    audioEffects(mediaId) { const settings = recordingAudioEffects(store.library.records, mediaId); return settings ? clone(settings) : undefined; },
    /** @param {string} mediaId @param {LocalEntry} entry @param {number} generation @param {string} expected The recording that the person saw, as canonical text. */
    relinkFile(mediaId, entry, generation, expected) {
      const { file, path } = entry;
      return transaction(draft => {
        const media = recordOf(draft.library.records, "media", mediaId);
        if (!media || media.value.sourceId || draft.identity.generation !== generation || canonical(media) !== expected || !validFile(file) || !file.sha256 || !pathValid(path) || !keyValid(entry.key) || media.value.mediaType !== entry.kind) throw new DataError("changed");
        const other = recordsOf(primary(draft.library), "media").find(record => record.id !== mediaId && record.value.sourceId === null && record.value.file && fileExt(record.value.file.name, record.value.file.size) === fileExt(file.name, file.size));
        if (other) throw fileInUse(other.value.title);
        putRecord(draft, "media", {...media.value,file}, mediaId);
        for (const binding of Object.values(draft.bindings)) if (binding.mediaId === mediaId && binding.path) binding.path = path;
        return bindMedia(draft,entry.key,mediaId,{path});
      });
    },
    /** Changes with each saved change of the recording, also when another device made it. The records in memory can have another time. @param {string} mediaId */
    changedAt: mediaId => tables.changedAt(mediaId),
    generation: () => store.identity.generation,
    deviceId: () => store.identity.prefix,
    revision: () => store.identity.revision,
    recovery: () => clone(store.previous),
    /** @param {string | null} key */
    binding: key => { const binding = key ? activeBinding(store, key) : undefined; return binding ? { mediaId: binding.mediaId, progressId: binding.progressId, generation: binding.generation } : undefined; },
    purgedBindingKeys() {
      const live = new Set(store.library.records.flatMap(record => record.kind === "media" ? [record.id] : []));
      return new Set(Object.keys(store.bindings).filter(key => !live.has(store.bindings[key].mediaId)));
    },
    localMediaIds() {
      const records = new Map(primary(store.library).map(record => [record.id, record]));
      return new Set(Object.values(store.bindings).flatMap(binding => {
        const progress = records.get(binding.progressId);
        return binding.path && records.get(binding.mediaId)?.kind === "media" && progress?.kind === "progress" && progress.value.mediaId === binding.mediaId ? [binding.mediaId] : [];
      }));
    },
    /** @param {string} mediaId */
    resolve(mediaId) {
      const entries = Object.entries(store.bindings).filter(([key]) => activeBinding(store, key)?.mediaId === mediaId);
      const entry = entries.find(([, binding]) => binding.path) ?? entries[0];
      return entry ? clone({ key: entry[0], ...entry[1] }) : undefined;
    },
    /** @param {LocalEntry} entry */
    bindLocal: entry => transaction(draft => bindLocal(draft, entry)),
    /** @param {SourceEntry} entry */
    bindSource: entry => transaction(draft => bindSource(draft, entry)),
    /** @param {string} key @param {string} mediaId @param {string} [path] */
    bindAlias(key, mediaId, path) {
      return transaction(draft => {
        if (!draft.library.records.some(record => record.id === mediaId && record.kind === "media") || (path !== undefined && !pathValid(path))) throw new DataError("reference");
        return bindMedia(draft, key, mediaId, path ? { path } : {});
      });
    },
    /** Links a copy from the library folder. It takes the place of the files of this recording that are missing now. @param {string} key @param {string} mediaId @param {string} path */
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
    /** @template {RecordKind} Kind @param {Kind} kind @param {Values[Kind]} value @param {string} [id] @param {number} [expectedGeneration] @param {{ mediaId: string, file: FileIdentity | null, path?: string }} [expectedSource] */
    put: (kind, value, id, expectedGeneration, expectedSource) => transaction(draft => {
      if (expectedGeneration !== undefined && draft.identity.generation !== expectedGeneration) throw new DataError("changed");
      if(expectedSource){const media=recordOf(draft.library.records,"media",expectedSource.mediaId);if(!media||canonical(media.value.file)!==canonical(expectedSource.file)||!Object.values(draft.bindings).some(binding=>binding.mediaId===expectedSource.mediaId&&binding.path===expectedSource.path))throw new DataError("changed");}
      return putRecord(draft, kind, value, id);
    }, expectedGeneration === undefined && !expectedSource ? current => {
      const target = id ?? (kind === "settings" ? "playback-settings" : undefined);
      const record = target ? current.library.records.find(saved => saved.id === target) : undefined;
      return record?.kind === kind && canonical(record.value) === canonical(value) ? record : undefined;
    } : undefined),
    /** Adds all marks in one step. @param {import("../src/library.ts").NewMark[]} marks */
    addMarks: marks => transaction(draft => { for (const mark of marks) putRecord(draft, mark.kind, mark.value); }),
    /** @param {string[]} ids @returns {Promise<void>} */
    removeBookmarks(ids) {
      return transaction(draft => {
        const next = removeBookmarksById(draft.library, ids);
        if (next.records.length === draft.library.records.length) return;
        draft.previous = { createdAt: Date.now(), library: clone(draft.library) };
        draft.library = next;
      });
    },
    /** Gives the keys of this device that belonged to the removed recordings. @param {TrashTarget[]} targets @param {string | null} [activeId] @returns {Promise<string[]>} */
    purgeRecordings(targets, activeId) {
      return transaction(draft => {
        const ids = verifyTrashTargets(draft.library, targets, activeId);
        draft.library = purgeRecordingData(draft.library, ids);
        if (draft.previous) draft.previous.library = purgeRecordingData(draft.previous.library, ids);
        /** @type {string[]} */
        const keys = [];
        for (const [key, binding] of Object.entries(draft.bindings)) {
          if (!ids.has(binding.mediaId)) continue;
          draft.bindings[key] = { mediaId: binding.mediaId, progressId: binding.progressId };
          keys.push(key);
        }
        return keys;
      });
    },
    /** @param {string} mediaId @param {YouTubeLibraryMetadata} payload @param {string} language @param {number} generation @returns {Promise<void>} */
    importYouTube(mediaId, payload, language, generation) {
      return transaction(draft => {
        if (generation !== draft.identity.generation) throw new DataError("changed");
        draft.library.records.push(...importYouTubeRecords(draft.library, mediaId, payload, language));
      });
    },
    /** @param {PlaybackBinding} binding */
    position(binding) {
      if (binding.generation !== store.identity.generation) throw new DataError("changed");
      const progress = recordOf(store.library.records, "progress", binding.progressId);
      if (progress?.value.mediaId !== binding.mediaId) throw new DataError("changed");
      return progress.value.completed ? 0 : progress.value.position;
    },
    /** @param {PlaybackBinding} binding @param {number} position @param {number} duration @param {boolean} completed */
    saveProgress(binding, position, duration, completed) {
      return transaction(draft => {
        if (binding.generation !== draft.identity.generation) throw new DataError("changed");
        const progress = recordOf(draft.library.records, "progress", binding.progressId);
        if (progress?.value.mediaId !== binding.mediaId) throw new DataError("changed");
        return putRecord(draft, "progress", { mediaId: binding.mediaId, position: completed ? 0 : position, duration, completed }, binding.progressId);
      }, current => {
        if (binding.generation !== current.identity.generation) return undefined;
        const progress = recordOf(current.library.records, "progress", binding.progressId);
        return progress?.value.mediaId === binding.mediaId && canonical(progress.value) === canonical({ mediaId: binding.mediaId, position: completed ? 0 : position, duration, completed }) ? progress : undefined;
      });
    },
    /** @param {Library} incoming */
    importLibrary(incoming, preferIncoming = false, exact = false) {
      if (exact) return api.replaceLibrary(incoming);
      const checked = clone(validateLibrary(incoming));
      return exchange(async () => {
        const counts = tables.preview(checked, store.library), changed = counts.added + counts.conflicts > 0;
        if (changed) { store = { ...await tables.merge(checked, preferIncoming, beforeChange()), identity: store.identity }; advanceGeneration(store); store.identity.revision++; }
        return { library: clone(store.library), changed, ...counts };
      });
    },
    /** @param {string} [expected] The copy that the person saw, as canonical text. @returns {Promise<void>} */
    restorePrevious(expected) {
      return exchange(async () => {
        if (!store.previous) throw new DataError("storage");
        if (expected !== undefined && canonical(store.previous) !== expected) throw new DataError("changed");
        store = { ...await tables.replace(clone(store.previous.library), beforeChange()), identity: store.identity };
        advanceGeneration(store); store.identity.revision++;
      });
    },
    /** @param {Library} snapshot @returns {Promise<void>} */
    replaceLibrary(snapshot) {
      const checked = clone(validateLibrary(snapshot));
      return exchange(async () => {
        if (canonical(store.library) === canonical(checked)) return;
        store = { ...await tables.replace(checked, beforeChange()), identity: store.identity };
        advanceGeneration(store); store.identity.revision++;
      });
    },
    exportArchive: async () => { await serial; return encodeArchive(store.library); },
    /** @param {string} text */
    importArchive: async (text, preferIncoming = false) => api.importLibrary((await decodeArchive(text)).payload, preferIncoming),
  };
  return api;
}

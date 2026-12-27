import { filenameSourceId, sourceFileId, type SourceIdRule } from "../source-file-id";
import { feedRecordingIds } from "../source-feeds";
import { validSyncState, type SyncState } from "./causal";
import { ContentHash } from "./content-identity";
import { utf8Bytes } from "./utf8";
import { canonical, DataError, validFile, validSettings, validateLibrary, type Library, type LibraryRecord, type PlaybackSettings, type Values } from "./model";
import type { NativeFile, PlaybackFacts } from "../android-data";
import { tombstonedRecordings } from "../recording-trash";

type Binding = { mediaId: string; progressId: string };
type Progress = Omit<Values["progress"], "mediaId">;
export type PlayerValues = { positions: Record<string, Progress>; settings?: Values["settings"]; expectedRevision?: string };
export type AndroidRecords = { preferred?: Record<string,string>; sync?: SyncState; deviceId: string; library: Library; previous: { createdAt: number; library: Library } | null; bindings: Record<string, Binding>; pending: PlayerValues | null; omitted: Record<string, string>; markers?: string[] };

export function newAndroidRecords(providedId?: string): AndroidRecords {
  const deviceId = providedId ?? "d" + Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
  if (!/^d[a-f0-9]{32}$/.test(deviceId)) throw new DataError("identity");
  return { deviceId, library: { schemaVersion: 1, records: [] }, previous: null, bindings: {}, pending: null, omitted: {} };
}

export function readAndroidRecords(text: string): AndroidRecords {
  const store = JSON.parse(text) as AndroidRecords;
  if (!store || !/^d[a-f0-9]{32}$/.test(store.deviceId) || !store.bindings || typeof store.bindings !== "object") throw new DataError("format");
  validateLibrary(store.library);
  if (store.sync !== undefined && !validSyncState(store.sync)) throw new DataError("format");
  if (store.pending?.expectedRevision !== undefined && !/^r[0-9]{1,20}$/.test(store.pending.expectedRevision)) throw new DataError("format");
  if (store.previous) validateLibrary(store.previous.library);
  store.omitted ??= {};
  return store;
}

export function putPrimary(library: Library, record: LibraryRecord) {
  const idx = library.records.findIndex(existing => existing.id === record.id);
  if (idx < 0) { library.records.push(record); return; }
  const existing = library.records[idx];
  if (existing.kind !== record.kind) throw new DataError("identity");
  if (canonical(existing.value) === canonical(record.value)) return;
  record.updatedAt = Math.max(record.updatedAt, existing.updatedAt + 1);
  library.records[idx] = record;
}

function bind(store: AndroidRecords, file: NativeFile, now: number, hash: (text: string) => string, rules: readonly SourceIdRule[], inFeed: (mediaId: string) => boolean): Binding {
  if (!/^[a-f0-9]{64}$/.test(file.id)) throw new DataError("identity");
  let binding = store.bindings[file.id];
  let mediaId = binding?.mediaId;
  let sourceId: string | null = null;
  let previousSourceTitle: string | undefined;
  let title = file.name;
  if (file.url) {
    // Other HTTPS addresses are canonical site recording pages that the native player already checked.
    const youtube = /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(file.url);
    if (!youtube && (file.url.length > 2048 || !/^https:\/\/[A-Za-z0-9.-]+\/[^\s#]*$/.test(file.url))) throw new DataError("format");
    const source = store.library.records.find(record => record.kind === "source" && record.value.url === file.url);
    previousSourceTitle = source?.kind === "source" ? source.value.title : undefined;
    sourceId = source?.id ?? "s-" + hash(file.url);
    mediaId ??= store.library.records.find(record => record.kind === "media" && record.value.sourceId === sourceId)?.id ?? "m-" + hash(file.url);
    if (previousSourceTitle && previousSourceTitle !== file.name && inFeed(mediaId)) title = previousSourceTitle;
    putPrimary(store.library, { id: sourceId, kind: "source", updatedAt: now, value: { title, url: file.url, sourceType: youtube ? "video" : "site" } });
  } else if (!mediaId && validFile(file.file)) {
    const identity = filenameSourceId(file.file.name);
    const sources = identity ? store.library.records.filter(record => record.kind === "source" && sourceFileId(record.value.url, rules) === identity) : [];
    if (sources.length === 1) {
      const media = store.library.records.filter(record => record.kind === "media" && record.value.sourceId === sources[0].id);
      if (media.length === 1) mediaId = media[0].id;
    } else if (!sources.length && identity && /^yt_[\w-]{11}$/.test(identity)) {
      const url = "https://www.youtube.com/watch?v=" + identity.slice(3);
      const sourceKey = "s-" + hash(url), mediaKey = "m-" + hash(url);
      if (!store.library.tombstones?.some(record => record.id === sourceKey || record.id === mediaKey)) {
        putPrimary(store.library, {id:sourceKey, kind:"source", updatedAt:now, value:{title:file.name, url, sourceType:"video"}});
        mediaId = mediaKey;
        sourceId = sourceKey;
      }
    }
    const matches = new Set(store.library.records.filter(record => record.kind === "media" && record.value.file && canonical(record.value.file) === canonical(file.file)).map(record => record.id));
    if (!mediaId && matches.size === 1) mediaId = [...matches][0];
  }
  mediaId ??= "m-" + hash(store.deviceId + ":" + file.id);
  const existing = store.library.records.find(record => record.id === mediaId && record.kind === "media");
  let identity = validFile(file.file) ? file.file : existing?.kind === "media" ? existing.value.file : null;
  if (identity && existing?.kind === "media" && existing.value.file?.sha256 && identity.name === existing.value.file.name && identity.size === existing.value.file.size && identity.lastModified === existing.value.file.lastModified) identity = {...identity,sha256:existing.value.file.sha256};
  if(existing?.kind === "media" && !file.url && existing.value.sourceId) sourceId = existing.value.sourceId;
  if (existing?.kind === "media" && existing.value.title && (!file.url || existing.value.title !== previousSourceTitle)) title = existing.value.title;
  const previous = existing?.kind === "media" ? existing.value : undefined;
  putPrimary(store.library, { id: mediaId, kind: "media", updatedAt: now, value: { ...previous, title, sourceId, file: identity, mediaType: sourceId && previous ? previous.mediaType : file.kind } });
  if (!binding || binding.mediaId !== mediaId) {
    binding = { mediaId, progressId: "p-" + hash(store.deviceId + ":" + mediaId) };
    store.bindings[file.id] = binding;
  }
  return binding;
}

export function collectPlaybackSync(store: AndroidRecords, facts: PlaybackFacts, now: number, hash: (text: string) => string, rules: readonly SourceIdRule[] = []) {
  const ack: Record<string, number> = {};
  const purged = tombstonedRecordings(store.library);
  const purgedFile = (file: NativeFile) => purged.size > 0 && (purged.has(store.bindings[file.id]?.mediaId) ||
    purged.has("m-" + hash(file.url ?? store.deviceId + ":" + file.id)));
  let feedIds: Set<string> | undefined;
  const inFeed = (id: string) => (feedIds ??= feedRecordingIds(store.library)).has(id);
  for (const { file, marker } of facts.bookmarks ?? []) {
    if (marker.kind !== "bookmark" || typeof marker.id !== "string" || marker.id.length > 128 || !Number.isFinite(marker.time) || marker.time < 0 || !Number.isSafeInteger(marker.createdAt) || marker.createdAt < 0) throw new DataError("format");
    // A bookmark that was taken before stays as the person left it: its record can have another ID now, or the person removed it.
    if (store.markers?.includes(marker.id) || purgedFile(file)) continue;
    const { mediaId } = bind(store, file, now, hash, rules, inFeed);
    const id = "b-" + hash(store.deviceId + ":" + marker.id);
    const existing = store.library.records.find(record => record.id === id);
    if (!existing && !store.library.tombstones?.some(marker => marker.id === id)) putPrimary(store.library, { id, kind: "bookmark", updatedAt: marker.createdAt, value: { mediaId, time: marker.time, label: "" } });
    (store.markers ??= []).push(marker.id);
  }
  if (facts.bookmarks && store.markers) { const present = new Set(facts.bookmarks.map(({ marker }) => marker.id)); store.markers = store.markers.filter(id => present.has(id)); }
  // Consume queued service sessions first. The latest descriptor for an open recording is authoritative.
  for (const span of facts.history) {
    if (span.file.id !== span.value.mediaId || !/^h-android-[a-z0-9-]+$/.test(span.id)) throw new DataError("identity");
    ack[span.id] = span.value.endedAt;
    if (purgedFile(span.file)) continue;
    const { mediaId } = bind(store, span.file, now, hash, rules, inFeed);
    delete store.omitted[span.file.id];
    const id = span.id.replace("h-android-", "h-" + store.deviceId + "-");
    putPrimary(store.library, { id, kind: "history", updatedAt: span.value.endedAt, value: { ...span.value, mediaId } });
  }
  for (const file of [...facts.files.filter(file => file.id !== facts.currentId), ...facts.files.filter(file => file.id === facts.currentId)]) {
    if (purgedFile(file) || store.omitted[file.id] === canonical(file)) continue;
    delete store.omitted[file.id];
    const binding = bind(store, file, now, hash, rules, inFeed);
    // The tables keep the position in tenths of a second and the duration in whole seconds. A value that is equal at this precision is no change and keeps its time; otherwise each collect would make the position later than the same one on other devices.
    const saved = store.library.records.find(record => record.id === binding.progressId && record.kind === "progress");
    if (saved?.kind === "progress" && saved.value.mediaId === binding.mediaId && saved.value.completed === file.completed && Math.round(saved.value.position * 10) === Math.round(file.position * 10) && Math.round(saved.value.duration) === Math.round(file.duration)) continue;
    putPrimary(store.library, { id: binding.progressId, kind: "progress", updatedAt: now, value: { mediaId: binding.mediaId, position: file.position, duration: file.duration, completed: file.completed } });
  }
  if (!validSettings(facts.settings)) throw new DataError("format");
  const settings = steppedSettings(facts.settings);
  if (store.omitted.settings !== canonical(settings)) {
    delete store.omitted.settings;
    putPrimary(store.library, { id: "playback-settings", kind: "settings", updatedAt: now, value: settings });
  }
  validateLibrary(store.library);
  return ack;
}

export async function collectPlayback(store: AndroidRecords, facts: PlaybackFacts, now: number, rules: readonly SourceIdRule[] = []) {
  return collectPlaybackSync(store, facts, now, text => { const hash = new ContentHash(); hash.update(utf8Bytes(text)); return hash.digest(); }, rules);
}

export function playerChanges(store: AndroidRecords, from: Library, to: Library, revision?: string): PlayerValues | null {
  const positions: Record<string, Progress> = {};
  const primary = (library: Library, id: string) => library.records.find(record => record.id === id)?.value;
  for (const [key, binding] of Object.entries(store.bindings)) {
    const before = primary(from, binding.progressId);
    const next = to.records.find(record => record.id === binding.progressId);
    if (next?.kind === "progress" && canonical(before) !== canonical(next.value)) {
      const { position, duration, completed } = next.value;
      positions[key] = { position, duration, completed };
    }
  }
  const settings = to.records.find(record => record.kind === "settings")?.value;
  const changedSettings = validSettings(settings) && canonical(settings) !== canonical(primary(from, "playback-settings"));
  return Object.keys(positions).length || changedSettings ? { positions, ...(changedSettings ? { settings } : {}), ...(revision ? { expectedRevision: revision } : {}) } : null;
}

export function reconcilePending(store: AndroidRecords, facts: PlaybackFacts): boolean {
  if (!store.pending?.expectedRevision || !facts.revision || store.pending.expectedRevision === facts.revision) return false;
  store.pending = null;
  return true;
}

export function bindMediaAsset(store: AndroidRecords, entry: { mediaId: string; key: string; kind: "audio" | "video"; file: import("./model").FileIdentity }, expected: string, now: number, hash: (text: string) => string, revision?: string) {
  const media = store.library.records.find(record => record.id === entry.mediaId && record.kind === "media");
  if (!media || media.kind !== "media" || canonical(media) !== expected || (!media.value.sourceId && media.value.mediaType !== entry.kind) || !/^[a-f0-9]{64}$/.test(entry.key) || !validFile(entry.file) || !entry.file.sha256) throw new DataError("changed");
  const binding = Object.values(store.bindings).find(binding => binding.mediaId === media.id);
  store.bindings[entry.key] = { mediaId: media.id, progressId: binding?.progressId ?? "p-" + hash(store.deviceId + ":" + media.id) };
  store.preferred = { ...store.preferred, [media.id]: entry.key };
  const progress = binding && store.library.records.find(record => record.id === binding.progressId && record.kind === "progress");
  if (progress?.kind === "progress") store.pending = { ...store.pending, positions: { ...(store.pending?.positions ?? {}), [entry.key]: { position: progress.value.position, duration: progress.value.duration, completed: progress.value.completed } }, ...(revision ? { expectedRevision: revision } : {}) };
  putPrimary(store.library, { ...media, updatedAt: now, value: { ...media.value, file: entry.file } });
}

// Restoring an older archive can remove a record while Android retains its local permission and recent entry.
export function rememberOmitted(store: AndroidRecords, next: Library, facts: PlaybackFacts) {
  const ids = new Set(next.records.map(record => record.id));
  for (const file of facts.files) {
    const binding = store.bindings[file.id];
    if (binding && !ids.has(binding.progressId)) store.omitted[file.id] = canonical(file);
    else delete store.omitted[file.id];
  }
  if (!ids.has("playback-settings")) store.omitted.settings = canonical(steppedSettings(facts.settings));
  else delete store.omitted.settings;
}

/** The service keeps the speed as a float (0.8 comes as 0.800000011920929); the library keeps the 0.01 steps of the application, as playbackSpeed in playback.ts. */
function steppedSettings(settings: PlaybackSettings): PlaybackSettings {
  return { ...settings, speed: Math.round(settings.speed * 100) / 100 };
}

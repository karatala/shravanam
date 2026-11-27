import { validSyncState, type SyncState } from "./causal";
import { hashText } from "./archive";
import { canonical, DataError, validFile, validSettings, validateLibrary, type Library, type LibraryRecord, type Values } from "./model";
import type { NativeFile, PlaybackFacts } from "../android-data";

type Binding = { mediaId: string; progressId: string };
type Progress = Omit<Values["progress"], "mediaId">;
export type PlayerValues = { positions: Record<string, Progress>; settings?: Values["settings"] };
export type AndroidRecords = { preferred?: Record<string,string>; sync?: SyncState; deviceId: string; library: Library; previous: { createdAt: number; library: Library } | null; bindings: Record<string, Binding>; pending: PlayerValues | null; omitted: Record<string, string> };

export function newAndroidRecords(): AndroidRecords {
  const deviceId = "d" + Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
  return { deviceId, library: { schemaVersion: 1, records: [] }, previous: null, bindings: {}, pending: null, omitted: {} };
}

export function readAndroidRecords(text: string): AndroidRecords {
  const store = JSON.parse(text) as AndroidRecords;
  if (!store || !/^d[a-f0-9]{32}$/.test(store.deviceId) || !store.bindings || typeof store.bindings !== "object") throw new DataError("format");
  validateLibrary(store.library);
  if (store.sync !== undefined && !validSyncState(store.sync)) throw new DataError("format");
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

async function bind(store: AndroidRecords, file: NativeFile, now: number): Promise<Binding> {
  if (!/^[a-f0-9]{64}$/.test(file.id)) throw new DataError("identity");
  let binding = store.bindings[file.id];
  let mediaId = binding?.mediaId;
  let sourceId: string | null = null;
  let previousSourceTitle: string | undefined;
  if (file.url) {
    if (!/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(file.url)) throw new DataError("format");
    const source = store.library.records.find(record => record.kind === "source" && record.value.url === file.url);
    previousSourceTitle = source?.kind === "source" ? source.value.title : undefined;
    sourceId = source?.id ?? "s-" + await hashText(file.url);
    putPrimary(store.library, { id: sourceId, kind: "source", updatedAt: now, value: { title: file.name, url: file.url, sourceType: "video" } });
    mediaId ??= store.library.records.find(record => record.kind === "media" && record.value.sourceId === sourceId)?.id ?? "m-" + await hashText(file.url);
  } else if (!mediaId && validFile(file.file)) {
    const matches = new Set(store.library.records.filter(record => record.kind === "media" && record.value.file && canonical(record.value.file) === canonical(file.file)).map(record => record.id));
    if (matches.size === 1) mediaId = [...matches][0];
  }
  mediaId ??= "m-" + await hashText(store.deviceId + ":" + file.id);
  const existing = store.library.records.find(record => record.id === mediaId && record.kind === "media");
  let identity = validFile(file.file) ? file.file : existing?.kind === "media" ? existing.value.file : null;
  if (identity && existing?.kind === "media" && existing.value.file?.sha256 && identity.name === existing.value.file.name && identity.size === existing.value.file.size && identity.lastModified === existing.value.file.lastModified) identity = {...identity,sha256:existing.value.file.sha256};
  if(existing?.kind === "media" && !file.url && existing.value.sourceId) sourceId = existing.value.sourceId;
  const title = existing?.kind === "media" && existing.value.title && (!file.url || existing.value.title !== previousSourceTitle) ? existing.value.title : file.name;
  putPrimary(store.library, { id: mediaId, kind: "media", updatedAt: now, value: { title, sourceId, file: identity, mediaType: sourceId && existing?.kind === "media" ? existing.value.mediaType : file.kind } });
  if (!binding || binding.mediaId !== mediaId) {
    binding = { mediaId, progressId: "p-" + await hashText(store.deviceId + ":" + mediaId) };
    store.bindings[file.id] = binding;
  }
  return binding;
}

export async function collectPlayback(store: AndroidRecords, facts: PlaybackFacts, now: number) {
  const ack: Record<string, number> = {};
  for (const { file, marker } of facts.bookmarks ?? []) {
    if (marker.kind !== "bookmark" || typeof marker.id !== "string" || marker.id.length > 128 || !Number.isFinite(marker.time) || marker.time < 0 || !Number.isSafeInteger(marker.createdAt) || marker.createdAt < 0) throw new DataError("format");
    const { mediaId } = await bind(store, file, now);
    const id = "b-" + await hashText(store.deviceId + ":" + marker.id);
    const existing = store.library.records.find(record => record.id === id);
    if (!existing && !store.library.tombstones?.some(marker => marker.id === id)) putPrimary(store.library, { id, kind: "bookmark", updatedAt: marker.createdAt, value: { mediaId, time: marker.time, label: "" } });
  }
  // Consume queued service sessions first. The latest descriptor for an open recording is authoritative.
  for (const span of facts.history) {
    if (span.file.id !== span.value.mediaId || !/^h-android-[a-z0-9-]+$/.test(span.id)) throw new DataError("identity");
    const { mediaId } = await bind(store, span.file, now);
    delete store.omitted[span.file.id];
    const id = span.id.replace("h-android-", "h-" + store.deviceId + "-");
    putPrimary(store.library, { id, kind: "history", updatedAt: span.value.endedAt, value: { ...span.value, mediaId } });
    ack[span.id] = span.value.endedAt;
  }
  for (const file of [...facts.files.filter(file => file.id !== facts.currentId), ...facts.files.filter(file => file.id === facts.currentId)]) {
    if (store.omitted[file.id] === canonical(file)) continue;
    delete store.omitted[file.id];
    const binding = await bind(store, file, now);
    putPrimary(store.library, { id: binding.progressId, kind: "progress", updatedAt: now, value: { mediaId: binding.mediaId, position: file.position, duration: file.duration, completed: file.completed } });
  }
  if (!validSettings(facts.settings)) throw new DataError("format");
  if (store.omitted.settings !== canonical(facts.settings)) {
    delete store.omitted.settings;
    putPrimary(store.library, { id: "playback-settings", kind: "settings", updatedAt: now, value: facts.settings });
  }
  validateLibrary(store.library);
  return ack;
}

export function playerChanges(store: AndroidRecords, from: Library, to: Library): PlayerValues | null {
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
  return Object.keys(positions).length || changedSettings ? { positions, ...(changedSettings ? { settings } : {}) } : null;
}

// Restoring an older archive can remove a record while Android retains its local permission and recent entry.
export function rememberOmitted(store: AndroidRecords, next: Library, facts: PlaybackFacts) {
  const ids = new Set(next.records.map(record => record.id));
  for (const file of facts.files) {
    const binding = store.bindings[file.id];
    if (binding && !ids.has(binding.progressId)) store.omitted[file.id] = canonical(file);
    else delete store.omitted[file.id];
  }
  if (!ids.has("playback-settings")) store.omitted.settings = canonical(facts.settings);
  else delete store.omitted.settings;
}

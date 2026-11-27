import type { PlaybackFacts } from "../android-data";
import { bindMediaAsset, collectPlaybackSync, newAndroidRecords, playerChanges, readAndroidRecords, reconcilePending, rememberOmitted, type AndroidRecords, type PlayerValues } from "./android-records";
import { decodeArchiveSync, encodeArchiveSync, mergeLibraries } from "./archive";
import { acknowledgeChanges, newSyncState, publicationChanges, stampLocalChanges } from "./causal";
import { latestFolderFiles, folderFilePattern, type FolderFile } from "./folder-sync";
import { canonical, DataError, type Library } from "./model";
import { utf8Length } from "./utf8";
import { readMediaManifest, maxMediaBytes, type MediaManifest } from "./media-folder";
import { transferKey, transferQueueBounds, type TransferRequest } from "../transfer-queue";

export type BackgroundRequest =
  | { type: "collect"; store: string | null; facts: PlaybackFacts; now: number; deviceId?: string }
  | { type: "folder-plan"; files: FolderFile[] }
  | { type: "check-archive"; text: string }
  | { type: "publish"; store: string; files: FolderFile[]; own: string | null; now: number }
  | { type: "ack"; store: string; changes: string[] }
  | { type: "merge"; store: string; archives: string[]; facts: PlaybackFacts; paused: boolean; interfaceVisible?: boolean; now: number }
  | { type: "project-clear"; store: string; expectedPending: PlayerValues }
  | { type: "project-clear-key"; store: string; key: string; expectedPending: PlayerValues }
  | { type: "plan-media"; store: string; availableIds: string[]; manifests: { name: string; text: string; blobSize: number | null }[]; queueRequests?: TransferRequest[] }
  | { type: "check-media-source"; store: string; mediaId: string; sourceRevision?: string }
  | { type: "media-bind"; store: string; restored: Parameters<typeof bindMediaAsset>[1]; expected: string; now: number; facts?: PlaybackFacts };
const empty = (): Library => ({ schemaVersion: 1, records: [] });
function readStore(text: string) { if (typeof text !== "string" || utf8Length(text) > 52 * 1024 * 1024) throw new DataError("size"); return readAndroidRecords(text); }
function now(value: number) { if (!Number.isSafeInteger(value) || value < 0 || value > 8640000000000000) throw new DataError("format"); return value; }
function collect(store: AndroidRecords, facts: PlaybackFacts, time: number, hash: (text: string) => string) {
  reconcilePending(store, facts);
  if (store.pending) return {};
  const before = store.library;
  // Collection changes the working values, never a reference held by recovery.
  store.library = JSON.parse(JSON.stringify(before));
  const ack = collectPlaybackSync(store, facts, time, hash);
  if (!store.sync) { store.sync = newSyncState(); store.library = stampLocalChanges(empty(), store.library, store.deviceId, store.sync); }
  else store.library = stampLocalChanges(before, store.library, store.deviceId, store.sync);
  return ack;
}

// The native host owns the versioned file lock, bounded SAF I/O and playback
// capture/projection. Every data decision stays in the same TS policy as the UI.
export function backgroundRequest(request: BackgroundRequest, hash: (text: string) => string): Record<string, unknown> {
  if (!request || typeof request !== "object") throw new DataError("format");
  if (request.type === "check-archive") {
    try { decodeArchiveSync(request.text, hash); return { valid: true }; } catch { return { valid: false }; }
  }
  if (request.type === "folder-plan") {
    const latest = latestFolderFiles(request.files), groups: { deviceId: string; files: FolderFile[] }[] = [];
    const byDevice = new Map<string, FolderFile[]>(), names = new Set<string>();
    for (const file of request.files) { const match = folderFilePattern.exec(file.name); if (!match) continue; if (names.has(file.name)) throw new DataError("changed"); names.add(file.name); const group = byDevice.get(match[1]) ?? []; group.push(file); byDevice.set(match[1], group); }
    for (const deviceId of [...latest.keys()].sort()) groups.push({ deviceId, files: byDevice.get(deviceId)!.sort((first, second) => Number(folderFilePattern.exec(second.name)![2]) - Number(folderFilePattern.exec(first.name)![2])).slice(0, 10) });
    return { groups };
  }
  if (request.type === "collect") {
    const store = request.store === null ? newAndroidRecords(request.deviceId) : readStore(request.store);
    const ack = collect(store, request.facts, now(request.now), hash);
    return { store: JSON.stringify(store), ack, pending: store.pending };
  }
  const store = readStore(request.store);
  if (request.type === "check-media-source") {
    const media = store.library.records.find(record => record.id === request.mediaId && record.kind === "media");
    const sourceRevision = media?.kind === "media" ? hash(canonical(media.value.file)) : null;
    return { valid: sourceRevision !== null && (request.sourceRevision === undefined || request.sourceRevision === sourceRevision), sourceRevision };
  }
  if (request.type === "plan-media") {
    if (!Array.isArray(request.availableIds) || request.availableIds.length > 20000 || request.availableIds.some(id => typeof id !== "string" || !/^[a-z][a-z0-9_-]{0,95}$/.test(id)) || !Array.isArray(request.manifests) || request.manifests.length > 2048 || (request.queueRequests?.length ?? 0) > 256) throw new DataError("size");
    const copies = new Map<string, MediaManifest[]>(); let bytes = 0;
    for (const entry of request.manifests) {
      if (!entry || typeof entry.name !== "string" || typeof entry.text !== "string") continue;
      bytes += utf8Length(entry.text); if (bytes > 32 * 1024 * 1024) throw new DataError("size");
      try { const manifest = readMediaManifest(entry.text, entry.name); if (!Number.isSafeInteger(entry.blobSize) || entry.blobSize !== manifest.file.size) continue; const group = copies.get(manifest.mediaId) ?? []; group.push(manifest); copies.set(manifest.mediaId, group); } catch { /* An incomplete sidecar must not suppress a retry. */ }
    }
    const media = new Map(store.library.records.filter(record => record.kind === "media").reverse().map(record => [record.id, record]));
    const queued = new Set((request.queueRequests ?? []).map(transferKey)), requests: TransferRequest[] = [];
    for (const mediaId of new Set(request.availableIds)) {
      const record = media.get(mediaId); if (record?.kind !== "media" || !record.value.file || !record.value.file.size || record.value.file.size > maxMediaBytes) continue;
      const file = record.value.file;
      const copied = (copies.get(mediaId) ?? []).some(copy => file.sha256 ? copy.file.sha256 === file.sha256 && copy.file.size === file.size : copy.file.name === file.name && copy.file.size === file.size && copy.file.lastModified === file.lastModified);
      if (copied) continue;
      const next: TransferRequest = { type: "media", mediaId, direction: "copy", sourceRevision: hash(canonical(file)) };
      if (!queued.has(transferKey(next))) { if (requests.length + (request.queueRequests?.length ?? 0) >= transferQueueBounds.jobs) break; requests.push(next); queued.add(transferKey(next)); }
    }
    return { requests };
  }
  if (request.type === "media-bind") {
    const before = store.library; store.library = JSON.parse(JSON.stringify(before));
    if (request.facts) {
      reconcilePending(store, request.facts);
      if (!store.pending) collectPlaybackSync(store, { ...request.facts, files: request.facts.files.filter(file => file.id !== request.restored.key && Boolean(store.bindings[file.id])), history: [], bookmarks: [] }, now(request.now), hash);
    }
    bindMediaAsset(store, request.restored, request.expected, now(request.now), hash, request.facts?.revision);
    if (!store.sync) { store.sync = newSyncState(); store.library = stampLocalChanges(empty(), store.library, store.deviceId, store.sync); }
    else store.library = stampLocalChanges(before, store.library, store.deviceId, store.sync);
    return { store: JSON.stringify(store), pending: store.pending };
  }
  if (request.type === "project-clear") {
    if (canonical(store.pending) !== canonical(request.expectedPending)) return { store: request.store, cleared: false };
    store.pending = null;
    return { store: JSON.stringify(store), cleared: true };
  }
  if (request.type === "project-clear-key") {
    if (!/^[a-f0-9]{64}$/.test(request.key)) throw new DataError("identity");
    if (!store.pending || canonical(store.pending) !== canonical(request.expectedPending) || !Object.prototype.hasOwnProperty.call(store.pending.positions, request.key)) return { store: request.store, cleared: false, pending: store.pending };
    delete store.pending.positions[request.key];
    if (!Object.keys(store.pending.positions).length && !store.pending.settings) store.pending = null;
    return { store: JSON.stringify(store), cleared: true, pending: store.pending };
  }
  if (request.type === "ack") {
    if (!Array.isArray(request.changes) || request.changes.length > 40000 || request.changes.some(change => typeof change !== "string" || !/^[bd][a-f0-9]{32}-[1-9][0-9]*$/.test(change))) throw new DataError("format");
    if (store.sync) acknowledgeChanges(store.sync, request.changes);
    return { store: JSON.stringify(store) };
  }
  if (request.type === "publish") {
    const latest = latestFolderFiles(request.files).get(store.deviceId), changes = publicationChanges(store.library);
    if (request.own !== null) {
      try { if (canonical(decodeArchiveSync(request.own, hash).payload) === canonical(store.library)) return { name: null, text: null, changes, written: false }; }
      catch (error) { if (!(error instanceof DataError) && !(error && typeof error === "object" && "code" in error && ["format", "version", "size", "integrity", "reference", "identity"].includes(String(error.code)))) throw error; }
    }
    const sequence = (latest?.sequence ?? 0) + 1;
    if (!Number.isSafeInteger(sequence)) throw new DataError("size");
    return { name: `${store.deviceId}-${sequence}.json`, text: encodeArchiveSync(store.library, hash, now(request.now)), changes, written: true };
  }
  if (request.type === "merge") {
    if (!request.paused || request.interfaceVisible || store.pending) return { store: request.store, pending: store.pending, changed: false, conflicts: 0, blocked: store.pending ? "pending" : request.interfaceVisible ? "visible" : "playing" };
    if (!Array.isArray(request.archives) || request.archives.length > 128 || request.archives.some(text => typeof text !== "string") || request.archives.reduce((bytes, text) => bytes + utf8Length(text), 0) > 32 * 1024 * 1024) throw new DataError("size");
    let incoming = empty();
    for (const text of request.archives) incoming = mergeLibraries(incoming, decodeArchiveSync(text, hash).payload).library;
    const merged = mergeLibraries(store.library, incoming);
    // Conflicting copies stay in the folder for the ordinary explicit review.
    if (!merged.changed || merged.conflicts) return { store: request.store, pending: null, changed: false, conflicts: merged.conflicts };
    store.previous = { createdAt: now(request.now), library: store.library };
    rememberOmitted(store, merged.library, request.facts);
    store.pending = playerChanges(store, store.library, merged.library, request.facts.revision);
    store.library = merged.library;
    return { store: JSON.stringify(store), pending: store.pending, changed: true, conflicts: 0 };
  }
  throw new DataError("format");
}

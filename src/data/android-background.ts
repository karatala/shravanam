import type { PlaybackFacts } from "../android-data";
import { bindMediaAsset, collectPlaybackSync, newAndroidRecords, readAndroidRecords, reconcilePending, type AndroidRecords, type PlayerValues } from "./android-records";
import { newSyncState, stampLocalChanges } from "./causal";
import { canonical, DataError, type Library } from "./model";
import { utf8Length } from "./utf8";

export type BackgroundRequest =
  | { type: "collect"; store: string | null; facts: PlaybackFacts; now: number; deviceId?: string }
  | { type: "project-clear"; store: string; expectedPending: PlayerValues }
  | { type: "project-clear-key"; store: string; key: string; expectedPending: PlayerValues }
  | { type: "media-bind"; store: string; restored: Parameters<typeof bindMediaAsset>[1]; now: number; facts?: PlaybackFacts };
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

// The native host owns the versioned library document and playback capture/projection. Every data decision stays in the same TS policy as the UI.
export function backgroundRequest(request: BackgroundRequest, hash: (text: string) => string): Record<string, unknown> {
  if (!request || typeof request !== "object") throw new DataError("format");
  if (request.type === "collect") {
    const store = request.store === null ? newAndroidRecords(request.deviceId) : readStore(request.store);
    const ack = collect(store, request.facts, now(request.now), hash);
    return { store: JSON.stringify(store), ack, pending: store.pending };
  }
  const store = readStore(request.store);
  if (request.type === "media-bind") {
    const before = store.library; store.library = JSON.parse(JSON.stringify(before));
    if (request.facts) {
      reconcilePending(store, request.facts);
      if (!store.pending) collectPlaybackSync(store, { ...request.facts, files: request.facts.files.filter(file => file.id !== request.restored.key && Boolean(store.bindings[file.id])), history: [], bookmarks: [] }, now(request.now), hash);
    }
    bindMediaAsset(store, request.restored, canonical(store.library.records.find(record => record.id === request.restored.mediaId && record.kind === "media") ?? null), now(request.now), hash, request.facts?.revision);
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
  throw new DataError("format");
}

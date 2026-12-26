import { canonical, DataError, validateLibrary, type Library, type LibraryRecord, type Revision, type Tombstone } from "./model";
function grouped<Value extends {id:string}>(values:Value[]) {
  const result=new Map<string,Value[]>();for(const value of values){const group=result.get(value.id)??[];group.push(value);result.set(value.id,group);}return result;
}
export type SyncState = { counter: number; pending: string[] };
export const newSyncState = (): SyncState => ({ counter: 0, pending: [] });
export function validSyncState(value: unknown): value is SyncState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const state = value as SyncState;
  return Object.keys(state).sort().join(",") === "counter,pending" && Number.isSafeInteger(state.counter) && state.counter >= 0 && Array.isArray(state.pending) && state.pending.length <= 40000 && new Set(state.pending).size === state.pending.length && state.pending.every(change => typeof change === "string" && /^[bd][a-f0-9]{32}-[1-9][0-9]*$/.test(change));
}
export function dominates(first: Revision | undefined, second: Revision | undefined) {
  if (!first || !second) return false;
  return Object.entries(second.clock).every(([device, count]) => (first.clock[device] ?? 0) >= count);
}
function joinedClock(revisions: (Revision | undefined)[]) {
  const clock: Record<string, number> = {};
  for (const revision of revisions) for (const [device, count] of Object.entries(revision?.clock ?? {})) clock[device] = Math.max(clock[device] ?? 0, count);
  if (Object.keys(clock).length > 128) throw new DataError("size");
  return clock;
}
export function stampLocalChanges(before: Library, next: Library, device: string, state: SyncState): Library {
  if (!/^[bd][a-f0-9]{32}$/.test(device) || !validSyncState(state)) throw new DataError("identity");
  for (const value of [...before.records, ...next.records, ...(before.tombstones ?? []), ...(next.tombstones ?? [])]) state.counter = Math.max(state.counter, value.revision?.clock[device] ?? 0);
  const result = structuredClone(next);
  const beforeById=grouped(before.records), nextById=grouped(result.records);
  const beforeIds = new Set(beforeById.keys());
  const nextIds = new Set(nextById.keys());
  const pending=new Set(state.pending);
  const tombstones = [...(before.tombstones ?? []), ...(result.tombstones ?? [])];
  const markerById=grouped(tombstones);
  const revisionFor = (id: string): Revision => {
    const clock = joinedClock([...(beforeById.get(id) ?? []).map(record => record.revision), ...(markerById.get(id) ?? []).map(marker => marker.revision)]);
    state.counter = Math.max(state.counter, clock[device] ?? 0) + 1;
    if (!Number.isSafeInteger(state.counter)) throw new DataError("storage");
    clock[device] = state.counter;
    const revision = { changeId: `${device}-${state.counter}`, clock };
    const replaced = new Set([...(beforeById.get(id) ?? []).map(record => record.revision?.changeId), ...(markerById.get(id) ?? []).map(marker => marker.revision.changeId)]);
    for(const change of replaced)if(change)pending.delete(change);
    pending.add(revision.changeId);
    return revision;
  };
  for (const id of nextIds) {
    const variants = nextById.get(id)!;
    const old = beforeById.get(id) ?? [];
    if (canonical(variants) === canonical(old)) continue;
    const chosen = variants[0];
    chosen.revision = revisionFor(id);
    // A local edit resolves every version observed by this device, not concurrent unseen changes.

  }
  for (const id of beforeIds) if (!nextIds.has(id)) {
    const record = beforeById.get(id)![0];
    tombstones.push({ id, kind: record.kind, deletedAt: Date.now(), revision: revisionFor(id) });
  }
  const seen = new Set<string>();
  const markers = tombstones.filter(marker => { const signature = canonical(marker); if (seen.has(signature)) return false; seen.add(signature); return true; });
  const finalMarkers=grouped(markers);
  const activeMarkers = markers.filter(marker => !(nextById.get(marker.id) ?? []).some(record => dominates(record.revision, marker.revision)) && !(finalMarkers.get(marker.id) ?? []).some(other => other.revision.changeId !== marker.revision.changeId && dominates(other.revision, marker.revision)));
  if (activeMarkers.length) result.tombstones = activeMarkers; else delete result.tombstones;
  state.pending=[...pending];
  if (state.pending.length > 40000) throw new DataError("size");
  return validateLibrary(result);
}
export function mergeCausal(local: Library, incoming: Library, preferIncoming: boolean) {
  const ordered = preferIncoming ? [...incoming.records, ...local.records] : [...local.records, ...incoming.records];
  const allMarkers = [...(local.tombstones ?? []), ...(incoming.tombstones ?? [])];
  const unique = <Value>(values: Value[]) => { const seen = new Set<string>(); return values.filter(value => { const key = canonical(value); if (seen.has(key)) return false; seen.add(key); return true; }); };
  const orderedById=grouped(ordered),markersById=grouped(allMarkers);
  const records = unique(ordered).filter(record => !(orderedById.get(record.id) ?? []).some(other => other.revision?.changeId !== record.revision?.changeId && dominates(other.revision, record.revision)) && !(markersById.get(record.id) ?? []).some(marker => dominates(marker.revision, record.revision)));
  // Keep referenced parents available until the user resolves delete/edit conflicts.
  // A remote deletion must not orphan a concurrent local note or playlist.
  for (let pass = 0; pass < ordered.length; pass++) {
    const ids = new Set(records.map(record => record.id));
    const needed = new Set(records.flatMap(recordReferences).filter(id => !ids.has(id)));
    if (!needed.size) break;
    let restored = false;
    for (const id of needed) { const parent = orderedById.get(id)?.[0]; if (parent) {records.push(parent); restored = true;} }
    if (!restored) break;
  }
  const activeById=grouped(records);
  const markers = unique(allMarkers).filter(marker => !(markersById.get(marker.id) ?? []).some(other => other.revision.changeId !== marker.revision.changeId && dominates(other.revision, marker.revision)) && !(activeById.get(marker.id) ?? []).some(record => dominates(record.revision, marker.revision)));
  const kinds = new Map(records.map(record => [record.id, record.kind]));
  for (const marker of markers) { if (kinds.has(marker.id) && kinds.get(marker.id) !== marker.kind) throw new DataError("identity"); kinds.set(marker.id, marker.kind); }
  // Legacy records have unknown ancestry. A deletion cannot silently erase an unversioned remote edit.
  const library: Library = { schemaVersion: 1, records, ...(markers.length ? { tombstones: markers } : {}) };
  const conflicts = new Set<string>();
  const byId = new Map<string, (LibraryRecord | Tombstone)[]>();
  for (const record of [...records, ...markers]) { const variants = byId.get(record.id) ?? []; variants.push(record); byId.set(record.id, variants); }
  for (const [id, variants] of byId) if (variants.length > 1 && new Set(variants.map(value => "value" in value ? canonical(value.value) : "deleted")).size > 1) conflicts.add(id);
  return { library: validateLibrary(library), conflicts: conflicts.size };
}
export function publicationChanges(library: Library) {
  return [...library.records.map(record => record.revision?.changeId), ...(library.tombstones ?? []).map(marker => marker.revision.changeId)].filter((value): value is string => Boolean(value));
}
export function acknowledgeChanges(state: SyncState, published: string[]) {
  const counts = new Map<string, number>();
  for (const change of published) { const split = change.lastIndexOf("-"); const device = change.slice(0, split); counts.set(device, Math.max(counts.get(device) ?? 0, Number(change.slice(split + 1)))); }
  state.pending = state.pending.filter(change => { const split = change.lastIndexOf("-"); return Number(change.slice(split + 1)) > (counts.get(change.slice(0, split)) ?? 0); });
}

function activeChoices(all:(LibraryRecord|Tombstone)[]) {
  if(all.length<2)return all;
  const versioned=all.filter(value=>value.revision);
  const active=all.filter(value=>!value.revision || !versioned.some(other=>other!==value && other.revision?.changeId!==value.revision?.changeId && dominates(other.revision,value.revision)));
  const seen=new Set<string>();return active.filter(value=>{const key="value" in value?canonical(value.value):"deleted";if(seen.has(key))return false;seen.add(key);return true;});
}
export function conflictGroups(library:Library) {
  return [...grouped<LibraryRecord|Tombstone>([...library.records,...(library.tombstones??[])]).entries()].filter(([,values])=>values.length>1).map(([id,values])=>({id,choices:activeChoices(values)})).filter(group=>group.choices.length>1);
}
export function conflictChoices(library: Library, id: string) {
  return activeChoices([...library.records.filter(record=>record.id===id),...(library.tombstones??[]).filter(marker=>marker.id===id)]);
}
// Storage stamps this selected result as a new change after the explicit review.
export function resolveConflict(library: Library, id: string, index: number): Library {
  const choices = conflictChoices(library, id);
  if (!Number.isInteger(index) || index < 0 || index >= choices.length) throw new DataError("changed");
  const selected = choices[index];
  const records = library.records.filter(record => record.id !== id);
  if (!("value" in selected) && records.some(record => recordReferences(record).includes(id))) throw new Error("This item has linked notes or playlist entries. Keep its saved version, or remove those links first. / У записи есть связанные заметки или плейлисты. Сохраните её версию или сначала удалите эти связи.");
  if ("value" in selected) { const {revision, ...record} = selected; records.push(record as LibraryRecord); }
  return validateLibrary({schemaVersion:1, records, ...((library.tombstones?.length ?? 0) ? {tombstones: library.tombstones!.filter(marker => marker.id !== id)} : {})});
}

function recordReferences(record: LibraryRecord): string[] {
  switch (record.kind) {
    case "media": return record.value.sourceId ? [record.value.sourceId] : [];
    case "recording-state": case "progress": case "history": case "bookmark": case "segment": case "chapter": case "audio-effects": case "youtube-materials": return [record.value.mediaId];
    case "text": case "image": return [record.value.targetId];
    case "note": return [record.value.targetId, ...(record.value.fragment ? [record.value.fragment.textId] : [])];
    case "playlist": return record.value.mediaIds;
    default: return [];
  }
}

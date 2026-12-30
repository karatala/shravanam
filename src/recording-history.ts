import { writable } from "svelte/store";
import type { LibraryRecord } from "./data/model";
import { saveMarkCommands, type LibraryCommand, type NewMark } from "./library";
import type { DetailsTab } from "./details-tabs";

/**
 * One Undo and Redo history for each open recording, for all details tabs (owner choice of 2026-12-29, variant 1 "the pencil changes the row"): chapters, bookmarks, sleep timer marks, subtitles, description, recording data, comments, note and FX.
 * It lives in memory only. A step knows its tab, so Undo can show the tab where the change is. Each step changes back only its own records and fields: a change that came from another device in the meantime stays.
 * Text fields are "set" steps: Undo puts the earlier text back. Quick typing in one field joins one step. Other steps are record changes (see recordChanges and revertCommands).
 */
export const historyJoinMs = 750;
export const historyStepLimit = 50;
/** The number of recordings that keep a history in this session. */
export const historyRecordingLimit = 12;

export type HistoryStep = {
  tab: DetailsTab;
  /** Steps with the same key that follow each other quickly join into one step. An empty key never joins. */
  key: string;
  at: number;
  undo: () => unknown;
  redo: () => unknown;
  /** A step that sets a value: a joined step keeps the first Undo and the last Redo. Other joined steps run both parts in order. */
  sets?: boolean;
  /** The panel that made the step; its steps go when it closes, because they write through its drafts. */
  owner?: object;
};

type Stacks = { undo: HistoryStep[]; redo: HistoryStep[]; open: boolean };

export class RecordingHistory {
  private stacks = new Map<string, Stacks>();
  private moving = false;
  /** Changes on each push, Undo and Redo, so the buttons update. */
  readonly version = writable(0);
  private changed() { this.version.update(value => value + 1); }
  private stack(mediaId: string) {
    let found = this.stacks.get(mediaId);
    if (found) { this.stacks.delete(mediaId); this.stacks.set(mediaId, found); return found; }
    found = { undo: [], redo: [], open: false };
    this.stacks.set(mediaId, found);
    while (this.stacks.size > historyRecordingLimit) this.stacks.delete(this.stacks.keys().next().value!);
    return found;
  }
  /** Adds a step; a quick step with the same key joins the last one. Steps made by Undo or Redo themselves are not added. */
  push(mediaId: string, step: Omit<HistoryStep, "at">, now = Date.now()) {
    if (this.moving) return;
    const stacks = this.stack(mediaId), last = stacks.undo.at(-1);
    const entry: HistoryStep = { ...step, at: now };
    if (last && stacks.open && step.key && last.key === step.key && now - last.at < historyJoinMs) {
      const first = last;
      stacks.undo[stacks.undo.length - 1] = last.sets && step.sets ? { ...entry, undo: first.undo } : { ...entry, sets: false, undo: async () => { await step.undo(); await first.undo(); }, redo: async () => { await first.redo(); await step.redo(); } };
    } else stacks.undo = [...stacks.undo, entry].slice(-historyStepLimit);
    stacks.redo = []; stacks.open = true;
    this.changed();
  }
  /** The next step does not join the last one, for example after a format button of an editor. */
  breakGroup(mediaId: string | null | undefined) { const stacks = mediaId ? this.stacks.get(mediaId) : undefined; if (stacks) stacks.open = false; }
  canUndo(mediaId: string | null | undefined) { return !!mediaId && !!this.stacks.get(mediaId)?.undo.length; }
  canRedo(mediaId: string | null | undefined) { return !!mediaId && !!this.stacks.get(mediaId)?.redo.length; }
  peek(mediaId: string | null | undefined, redo = false) { const stacks = mediaId ? this.stacks.get(mediaId) : undefined; return redo ? stacks?.redo.at(-1) : stacks?.undo.at(-1); }
  get busy() { return this.moving; }
  /** Undo or Redo of the last step; a failed step stays where it was. */
  async move(mediaId: string, redo = false) {
    const stacks = this.stacks.get(mediaId), step = redo ? stacks?.redo.at(-1) : stacks?.undo.at(-1);
    if (!stacks || !step || this.moving) return undefined;
    this.moving = true; this.changed();
    try {
      await (redo ? step.redo() : step.undo());
      if (redo) { stacks.redo = stacks.redo.slice(0, -1); stacks.undo = [...stacks.undo, step]; }
      else { stacks.undo = stacks.undo.slice(0, -1); stacks.redo = [...stacks.redo, step]; }
      stacks.open = false;
      return step;
    } finally { this.moving = false; this.changed(); }
  }
  /** Undo of one step only while it is the last one, for the Undo action of a notice. */
  async undoStep(mediaId: string, step: HistoryStep) { return this.peek(mediaId) === step ? this.move(mediaId) : undefined; }
  dropOwner(owner: object) {
    for (const stacks of this.stacks.values()) { stacks.undo = stacks.undo.filter(step => step.owner !== owner); stacks.redo = stacks.redo.filter(step => step.owner !== owner); }
    this.changed();
  }
}

export const recordingHistory = new RecordingHistory();

/** The records of one recording that the details tabs change. Playback progress and listening states are not in the history. */
export function recordingRecords(records: readonly LibraryRecord[], mediaId: string): LibraryRecord[] {
  const sourceId = records.find(record => record.kind === "media" && record.id === mediaId)?.value as { sourceId?: string | null } | undefined;
  const targets = new Set([mediaId, ...(sourceId?.sourceId ? [sourceId.sourceId] : [])]);
  return records.filter(record => {
    if (record.kind === "media") return record.id === mediaId;
    if (record.kind === "bookmark" || record.kind === "segment" || record.kind === "chapter" || record.kind === "audio-effects") return record.value.mediaId === mediaId;
    if (record.kind === "text" || record.kind === "note" || record.kind === "image") return targets.has(record.value.targetId);
    return false;
  });
}

export type RecordChange = { id: string; before: LibraryRecord | null; after: LibraryRecord | null };
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** The records that one action added, removed or changed. */
export function recordChanges(before: readonly LibraryRecord[], after: readonly LibraryRecord[]): RecordChange[] {
  const earlier = new Map(before.map(record => [record.id, record])), later = new Map(after.map(record => [record.id, record]));
  const changes: RecordChange[] = [];
  for (const [id, record] of earlier) { const next = later.get(id); if (!next) changes.push({ id, before: copy(record), after: null }); else if (next.kind !== record.kind || !same(next.value, record.value)) changes.push({ id, before: copy(record), after: copy(next) }); }
  for (const [id, record] of later) if (!earlier.has(id)) changes.push({ id, before: null, after: copy(record) });
  return changes;
}

/** Puts back each field that the action changed, only where the current value is still the one that the action wrote. */
export function revertValue(current: unknown, from: unknown, to: unknown): unknown {
  if (!plain(current) || !plain(from) || !plain(to)) return same(current, from) ? copy(to) : current;
  const result: Record<string, unknown> = { ...current };
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (same(from[key], to[key])) continue;
    if (plain(from[key]) && plain(to[key]) && plain(current[key])) { result[key] = revertValue(current[key], from[key], to[key]); continue; }
    if (!same(current[key], from[key])) continue;
    if (to[key] === undefined) delete result[key]; else result[key] = copy(to[key]);
  }
  return result;
}

/**
 * The library commands that turn the changes back (redo: forward again) on the current records. A record is found by its id, or else by the same kind and value, because a record that comes back gets a new id.
 * A record that someone changed after the action keeps that change.
 */
export function revertCommands(changes: readonly RecordChange[], current: readonly LibraryRecord[], redo = false): LibraryCommand[] {
  const byId = new Map(current.map(record => [record.id, record])), used = new Set<string>(), removals: string[] = [], saves: LibraryCommand[] = [], marks: NewMark[] = [];
  const find = (record: LibraryRecord) => {
    const exact = byId.get(record.id);
    if (exact && exact.kind === record.kind && !used.has(exact.id)) return exact;
    return current.find(item => !used.has(item.id) && item.kind === record.kind && same(item.value, record.value));
  };
  for (const change of [...changes].reverse()) {
    const from = redo ? change.before : change.after, to = redo ? change.after : change.before;
    if (from && !to) {
      const found = find(from);
      if (found && same(found.value, from.value)) { used.add(found.id); removals.push(found.id); }
    } else if (!from && to) {
      if (current.some(item => item.kind === to.kind && same(item.value, to.value))) continue;
      if (to.kind === "chapter" || to.kind === "bookmark") marks.push({ kind: to.kind, value: copy(to.value) } as NewMark);
      else saves.push({ type: "save", kind: to.kind, value: copy(to.value) } as LibraryCommand);
    } else if (from && to) {
      const found = find(from) ?? find(to);
      if (!found) continue;
      used.add(found.id);
      const value = revertValue(found.value, from.value, to.value);
      if (!same(value, found.value)) saves.push({ type: "save", kind: found.kind, id: found.id, value } as LibraryCommand);
    }
  }
  const commands: LibraryCommand[] = [];
  for (let offset = 0; offset < removals.length; offset += 500) commands.push({ type: "remove-bookmarks", ids: removals.slice(offset, offset + 500) });
  return [...commands, ...saves, ...saveMarkCommands(marks)];
}

export type CaptureOptions = {
  mediaId: string; tab: DetailsTab; key?: string; owner?: object;
  /** The current library records. */
  records: () => readonly LibraryRecord[];
  /** Waits until the records show the result of the action. */
  settle?: () => Promise<unknown>;
  apply: (command: LibraryCommand) => Promise<unknown>;
  /** Changes outside the library, such as the marks of the sleep timer. */
  undo?: () => unknown; redo?: () => unknown;
  /** True when undo and redo have work also without record changes; by default they have when undo is given. */
  extra?: () => boolean;
  history?: RecordingHistory;
};

/** Runs one action of the person and adds its record changes as one step. Returns the step, or undefined when nothing changed. */
export async function captureRecords(options: CaptureOptions, run: () => Promise<unknown> | unknown) {
  const history = options.history ?? recordingHistory;
  const before = copy(recordingRecords(options.records(), options.mediaId));
  await run();
  await options.settle?.();
  const changes = recordChanges(before, recordingRecords(options.records(), options.mediaId));
  if (!changes.length && !(options.extra ? options.extra() : !!options.undo)) return undefined;
  const replay = async (redo: boolean) => {
    if (redo) await options.redo?.();
    for (const command of revertCommands(changes, recordingRecords(options.records(), options.mediaId), redo)) await options.apply(command);
    if (!redo) await options.undo?.();
    await options.settle?.();
  };
  history.push(options.mediaId, { tab: options.tab, key: options.key ?? "", owner: options.owner, undo: () => replay(false), redo: () => replay(true) });
  return history.peek(options.mediaId);
}

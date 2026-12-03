import { get, writable } from "svelte/store";
import { recordLog } from "./app-log";
import { redactDiagnosticText } from "./local-log";

export type NoticeAction = { label: string; run: () => unknown | Promise<unknown>; dismissOnSuccess?: boolean };
export type AppNotice = { id: number; message: string; details: string; createdAt: number; ownerId?: number; action?: NoticeAction; busy?: boolean };
export const noticeQueue = writable<AppNotice[]>([]);
export type UndoRecording = { mediaId: string; title: string; cover?: string; video?: boolean };
export type UndoNotice = { id: number; ownerId: number; message: string; label: string; recording?: UndoRecording; run: () => Promise<void>; dismiss: () => void; bottomOffset: number; busy?: boolean };
export const undoNotice = writable<UndoNotice | null>(null);
const undoRunning = new Set<number>();
let noticeSequence = 0;
let ownerSequence = 0;
export function noticeOwner() { return ++ownerSequence; }
export function notifyUndo(notice: Omit<UndoNotice, "id">) { undoNotice.set({ ...notice, id: ++noticeSequence }); }
export function updateUndoOffset(ownerId: number, bottomOffset: number) {
  undoNotice.update(notice => notice?.ownerId === ownerId && notice.bottomOffset !== bottomOffset ? { ...notice, bottomOffset } : notice);
}
export function dismissUndo(ownerId: number, id?: number) {
  const notice = get(undoNotice);
  if (notice?.ownerId !== ownerId || id !== undefined && notice.id !== id) return false;
  undoNotice.set(null);
  return true;
}
export async function runUndoAction(notice: UndoNotice) {
  if (notice.busy || undoRunning.has(notice.id) || get(undoNotice)?.id !== notice.id) return;
  undoRunning.add(notice.id);
  undoNotice.update(current => current?.id === notice.id ? { ...current, busy: true } : current);
  try { await notice.run(); undoNotice.update(current => current?.id === notice.id ? null : current); }
  finally { undoRunning.delete(notice.id); undoNotice.update(current => current?.id === notice.id ? { ...current, busy: false } : current); }
}

export function notifyError(message: string, ownerId?: number, action?: NoticeAction, details = message) {
  const clean = message.trim();
  if (!clean) return;
  recordLog("error", "notice", clean);
  noticeQueue.update(queue => {
    if (queue.some(notice => notice.message === clean && (notice.ownerId === ownerId || ownerId === undefined && notice.ownerId !== undefined))) return queue;
    return [{ id: ++noticeSequence, message: clean, details: redactDiagnosticText(details, 8192), createdAt: Date.now(), ownerId, ...(action ? { action } : {}) }, ...queue.filter(notice => notice.message !== clean)].slice(0, 5);
  });
}

export function dismissNotice(id: number) { noticeQueue.update(queue => queue.filter(notice => notice.id !== id)); }
export function dismissNoticeOwner(ownerId: number) { noticeQueue.update(queue => queue.filter(notice => notice.ownerId !== ownerId)); }
export function updateNoticeAction(ownerId: number, action: NoticeAction) { noticeQueue.update(queue => queue.map(notice => notice.ownerId === ownerId ? { ...notice, action } : notice)); }
const running = new Set<number>();
export async function runNoticeAction(notice: AppNotice) {
  if (!notice.action || running.has(notice.id)) return;
  running.add(notice.id);
  noticeQueue.update(queue => queue.map(item => item.id === notice.id ? { ...item, busy: true } : item));
  try { await notice.action.run(); if (notice.action.dismissOnSuccess !== false) dismissNotice(notice.id); }
  finally { running.delete(notice.id); noticeQueue.update(queue => queue.map(item => item.id === notice.id ? { ...item, busy: false } : item)); }
}
export function noticeSummary(message: string) { return message.trim().split(/(?<=[.!?])\s+(?=[A-ZА-ЯЁ])/u)[0]; }

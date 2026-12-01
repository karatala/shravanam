import { writable } from "svelte/store";
import { recordLog } from "./app-log";

export type NoticeAction = { label: string; run: () => unknown | Promise<unknown>; dismissOnSuccess?: boolean };
export type AppNotice = { id: number; message: string; ownerId?: number; action?: NoticeAction; busy?: boolean };
export const noticeQueue = writable<AppNotice[]>([]);
let noticeSequence = 0;
let ownerSequence = 0;
export function noticeOwner() { return ++ownerSequence; }

export function notifyError(message: string, ownerId?: number, action?: NoticeAction) {
  const clean = message.trim();
  if (!clean) return;
  recordLog("error", "notice", clean);
  noticeQueue.update(queue => {
    if (queue.some(notice => notice.message === clean && (notice.ownerId === ownerId || ownerId === undefined && notice.ownerId !== undefined))) return queue;
    return [{ id: ++noticeSequence, message: clean, ownerId, ...(action ? { action } : {}) }, ...queue.filter(notice => notice.message !== clean)].slice(0, 5);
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

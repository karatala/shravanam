import { writable } from "svelte/store";

export type AppNotice = { id: number; message: string; ownerId?: number };
export const noticeQueue = writable<AppNotice[]>([]);
let noticeSequence = 0;
let ownerSequence = 0;
export function noticeOwner() { return ++ownerSequence; }

export function notifyError(message: string, ownerId?: number) {
  const clean = message.trim();
  if (!clean) return;
  noticeQueue.update(queue => {
    if (queue.some(notice => notice.message === clean && (notice.ownerId === ownerId || ownerId === undefined && notice.ownerId !== undefined))) return queue;
    return [{ id: ++noticeSequence, message: clean, ownerId }, ...queue.filter(notice => notice.message !== clean)].slice(0, 5);
  });
}

export function dismissNotice(id: number) { noticeQueue.update(queue => queue.filter(notice => notice.id !== id)); }
export function dismissNoticeOwner(ownerId: number) { noticeQueue.update(queue => queue.filter(notice => notice.ownerId !== ownerId)); }

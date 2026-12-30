import { tick } from "svelte";
import { recordException } from "./app-log";
import { dismissUndo, noticeOwner, notifyError, notifyUndo } from "./notices";
import { recordingHistory, type HistoryStep } from "./recording-history";
import type { DetailsTab } from "./details-tabs";

const undoNotice = noticeOwner();
const failureNotice = noticeOwner();

/** Undo or Redo of the last step of a recording: the tab of the step opens first, so the person sees the change. */
export async function undoRecording(mediaId: string, redo: boolean, russian: boolean, ontab?: (tab: DetailsTab) => void) {
  const step = recordingHistory.peek(mediaId, redo);
  if (!step || recordingHistory.busy) return;
  ontab?.(step.tab);
  await tick();
  dismissUndo(undoNotice);
  try { await recordingHistory.move(mediaId, redo); }
  catch (error) {
    recordException("details.undo", error);
    notifyError(redo ? (russian ? "Не удалось повторить изменение." : "Cannot redo the change.") : (russian ? "Не удалось отменить изменение." : "Cannot undo the change."), failureNotice, { label: russian ? "Повторить" : "Retry", run: () => undoRecording(mediaId, redo, russian, ontab) });
  }
}

/** "Deleted: N · Undo" after a removal by swipe or selection without the pencil; the Undo of the notice is the Undo of the history, while this step is the last one. */
export function notifyRemoval(mediaId: string, step: HistoryStep | undefined, count: number, russian: boolean, bottomOffset = 0) {
  if (!step || !count) return;
  notifyUndo({ ownerId: undoNotice, message: russian ? `Удалено: ${count}` : `Deleted: ${count}`, label: russian ? "Отменить" : "Undo", bottomOffset,
    run: async () => { await recordingHistory.undoStep(mediaId, step); },
    dismiss: () => dismissUndo(undoNotice) });
}

/**
 * Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y in the edit mode of the details. A text field keeps its own undo, except the draft editors of the details ([data-draft-editor]), whose typing is in the history.
 * Returns true when it handled the key.
 */
export function historyKey(event: KeyboardEvent, mediaId: string | null | undefined, russian: boolean, ontab?: (tab: DetailsTab) => void) {
  if (!mediaId || event.altKey || !(event.ctrlKey || event.metaKey) || document.querySelector('[role="dialog"]')) return false;
  const key = event.key.toLowerCase();
  if (key !== "z" && key !== "y") return false;
  if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable="true"]') && !event.target.closest("[data-draft-editor]")) return false;
  event.preventDefault(); event.stopPropagation();
  void undoRecording(mediaId, key === "y" || event.shiftKey, russian, ontab);
  return true;
}

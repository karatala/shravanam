import { coverSwipeCanStart, coverSwipeCollapses, coverSwipeDirection, coverSwipeOffset, type CoverSwipeStart, type CoverSwipeState } from "./cover-swipe";

/** enabled: the gesture can start now. onshift: the Player follows the finger, or returns with a motion. */
export type CoverSwipeHandlers = { enabled: () => boolean; onshift: (shift: number, returning: boolean) => void; oncollapse: () => void };

/** The touch events of the swipe down (cover-swipe.ts) on the cover or on the header of the Player. */
export function coverSwipeArea(node: HTMLElement, handlers: CoverSwipeHandlers) {
  let drag: { start: CoverSwipeStart; state: CoverSwipeState } | null = null;
  const start = (event: TouchEvent) => {
    const touch = event.touches[0];
    drag = handlers.enabled() && event.touches.length === 1 && touch && !(event.target instanceof Element && event.target.closest("button")) && coverSwipeCanStart({ x: touch.clientX }, innerWidth, window.scrollY) ? { start: { x: touch.clientX, y: touch.clientY, time: event.timeStamp }, state: "waiting" } : null;
  };
  const move = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!drag || !touch) return;
    if (event.touches.length > 1) { const dragged = drag.state === "dragging"; drag = null; if (dragged) handlers.onshift(0, true); return; }
    if (drag.state === "waiting") drag.state = coverSwipeDirection(drag.start, { x: touch.clientX, y: touch.clientY });
    if (drag.state !== "dragging") return;
    event.preventDefault();
    handlers.onshift(coverSwipeOffset(drag.start, { y: touch.clientY }, node.offsetHeight), false);
  };
  const end = (event: TouchEvent) => {
    const current = drag, touch = event.changedTouches[0];
    drag = null;
    if (!current || current.state !== "dragging") return;
    if (event.type === "touchend" && touch && coverSwipeCollapses(current.start, { x: touch.clientX, y: touch.clientY, time: event.timeStamp }, node.offsetHeight)) { handlers.oncollapse(); return; }
    handlers.onshift(0, true);
  };
  node.addEventListener("touchstart", start, { passive: true });
  node.addEventListener("touchmove", move, { passive: false });
  node.addEventListener("touchend", end);
  node.addEventListener("touchcancel", end);
  return { destroy() { node.removeEventListener("touchstart", start); node.removeEventListener("touchmove", move); node.removeEventListener("touchend", end); node.removeEventListener("touchcancel", end); } };
}

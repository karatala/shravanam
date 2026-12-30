import { coverSwipe } from "./cover-swipe";

/**
 * Two gestures on the Player cover and video (owner request of 2026-12-30): a hold plays faster until the release, and a double tap at a side jumps back or forward.
 * They share the touch with the swipe down of cover-swipe.ts. A move past its free distance belongs to the swipe or to the page and ends a wait here; after a hold has started, the swipe and the scrolling do not start.
 */
export const coverTaps = {
  /** Time in ms before a still finger starts the faster playback. */
  hold: 450,
  /** Longest time in ms between two taps of a double tap. */
  gap: 300,
  /** Part of the width at each side where a double tap jumps. */
  side: 0.4,
} as const;

export type CoverSide = "back" | "forward";
export type CoverTap = { side: CoverSide | null; time: number };

export function coverTapSide(x: number, width: number): CoverSide | null {
  if (x < width * coverTaps.side) return "back";
  return x > width * (1 - coverTaps.side) ? "forward" : null;
}

/** The side of the jump, when this tap follows a tap at the same side. A third quick tap jumps again. */
export function coverDoubleTap(previous: CoverTap | null, tap: CoverTap): CoverSide | null {
  return previous && previous.side === tap.side && tap.time - previous.time <= coverTaps.gap ? tap.side : null;
}

/** 2×, or 3× when the recording already plays at 2× or faster. */
export const coverHoldSpeed = (speed: number) => speed < 2 ? 2 : 3;

export type CoverTapActions = { canHold: () => boolean; onhold: (active: boolean, area: DOMRect) => void; onjump: (side: CoverSide, area: DOMRect) => void };

export function coverTapArea(node: HTMLElement, actions: CoverTapActions) {
  let press: { id: number; x: number; y: number } | null = null, timer: ReturnType<typeof setTimeout> | undefined;
  let holding = false, lastTap: CoverTap | null = null;
  const stop = () => {
    clearTimeout(timer);
    press = null;
    if (holding) { holding = false; actions.onhold(false, node.getBoundingClientRect()); }
  };
  const down = (event: PointerEvent) => {
    if (!event.isPrimary) { lastTap = null; stop(); return; }
    if (event.button !== 0) return;
    stop();
    const pointer = event.pointerId;
    press = { id: pointer, x: event.clientX, y: event.clientY };
    timer = setTimeout(() => {
      if (!press || !actions.canHold()) return;
      holding = true; lastTap = null;
      try { node.setPointerCapture(pointer); } catch { /* The pointer was released at this moment; its own event ends the hold. */ }
      actions.onhold(true, node.getBoundingClientRect());
    }, coverTaps.hold);
  };
  const move = (event: PointerEvent) => {
    if (press?.id === event.pointerId && !holding && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= coverSwipe.slop) { lastTap = null; stop(); }
  };
  const up = (event: PointerEvent) => {
    if (press?.id !== event.pointerId) return;
    const held = holding;
    stop();
    if (held) return;
    const area = node.getBoundingClientRect(), tap = { side: coverTapSide(event.clientX - area.left, area.width), time: event.timeStamp };
    const side = coverDoubleTap(lastTap, tap);
    lastTap = tap;
    if (side) actions.onjump(side, area);
  };
  const cancel = (event: PointerEvent) => { if (press?.id === event.pointerId) { lastTap = null; stop(); } };
  // The capture phase runs before the swipe listener of the same element, so a move during a hold reaches neither the swipe nor the page.
  const touchMove = (event: TouchEvent) => { if (holding) { event.preventDefault(); event.stopPropagation(); } };
  const hidden = () => { if (document.hidden) stop(); };
  node.addEventListener("pointerdown", down);
  node.addEventListener("pointermove", move);
  node.addEventListener("pointerup", up);
  node.addEventListener("pointercancel", cancel);
  node.addEventListener("touchmove", touchMove, { capture: true, passive: false });
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("blur", stop);
  return {
    update(next: CoverTapActions) { actions = next; },
    destroy() {
      stop();
      node.removeEventListener("pointerdown", down);
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", cancel);
      node.removeEventListener("touchmove", touchMove, { capture: true });
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("blur", stop);
    },
  };
}

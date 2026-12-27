import { slide } from "svelte/transition";

/** One short collapse/expand motion for every opening list: groups, playlists, stacks and the queue sheet. */
export const expandMs = 200;
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Use with `transition:expand` (not `in:`/`out:`), so a second press during the motion reverses it from the current height. */
export function expand(node: Element) { return slide(node, { duration: reducedMotion() ? 0 : expandMs }); }

/**
 * Runs a page change in a View Transition, so the mini player grows into Player and Player shrinks back into it (both have view-transition-name: player-sheet).
 * Without View Transitions or with reduced motion the change is immediate. The transition only animates snapshots: playback and video continue.
 */
export function pageMotion(update: () => Promise<void> | void) {
  const start = (document as Document & { startViewTransition?: (callback: () => Promise<void> | void) => { finished: Promise<void> } }).startViewTransition;
  if (!start || reducedMotion()) { void update(); return; }
  start.call(document, update).finished.catch(() => {});
}

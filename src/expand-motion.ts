import { fade, fly, slide } from "svelte/transition";

/** One short collapse/expand motion for every opening list: groups, playlists, stacks and the queue sheet. */
export const expandMs = 200;
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Use with `transition:expand` (not `in:`/`out:`), so a second press during the motion reverses it from the current height. */
export function expand(node: Element) { return slide(node, { duration: reducedMotion() ? 0 : expandMs }); }

/** The one short motion of the Player and its tabs, as --app-motion in theme.css. */
export const motionMs = 160;
const motionEase = (value: number) => 1 - Math.pow(1 - value, 3);
/** A row of a list appears from 4 px above and fades out. A long list (more than 60 rows) changes at once, so a filter change stays fast on a phone. */
export function rowIn(node: Element, count = 0) { return fly(node, { y: -4, duration: reducedMotion() || count > 60 ? 0 : motionMs, easing: motionEase }); }
export function rowOut(node: Element, count = 0) { return fade(node, { duration: reducedMotion() || count > 60 ? 0 : motionMs * 0.75 }); }
/** Plays a short appear motion on an element that stays in the page, for example the content of a details tab after a tab change. */
export function appearAgain(element: Element | null | undefined, offset = 4) {
  if (!element || reducedMotion() || typeof element.animate !== "function") return;
  element.animate([{ opacity: 0.4, transform: `translateY(${offset}px)` }, { opacity: 1, transform: "none" }], { duration: motionMs, easing: "cubic-bezier(.2, 0, 0, 1)" });
}

/** An element that changed its content changes its height in the same short motion, so the content under it moves with it and no empty place stays. `from` is the height before the change. */
export function heightMotion(element: HTMLElement | null | undefined, from: number) {
  if (!element || reducedMotion() || typeof element.animate !== "function") return;
  const to = element.offsetHeight;
  if (Math.abs(to - from) < 2) return;
  element.style.overflow = "clip";
  element.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: motionMs, easing: "cubic-bezier(.2, 0, 0, 1)" }).finished.catch(() => {}).finally(() => { element.style.overflow = ""; });
}

/** The icon of a button that changed its state (Play and Pause) grows in from 80 percent. */
export function popIcon(element: Element | null | undefined) {
  if (!element || reducedMotion() || typeof element.animate !== "function") return;
  element.animate([{ opacity: 0.5, transform: "scale(.8)" }, { opacity: 1, transform: "none" }], { duration: motionMs, easing: "cubic-bezier(.2, 0, 0, 1)" });
}

/**
 * Runs a page change in a View Transition, so the mini player grows into Player and Player shrinks back into it (both have view-transition-name: player-sheet).
 * Without View Transitions or with reduced motion the change is immediate. The transition only animates snapshots: playback and video continue.
 */
export function pageMotion(update: () => Promise<void> | void) {
  const start = (document as Document & { startViewTransition?: (callback: () => Promise<void> | void) => { finished: Promise<void>; ready: Promise<void> } }).startViewTransition;
  if (!start || reducedMotion()) { void update(); return; }
  // A transition that the browser aborts (for example, the window size changes during it) rejects ready and finished; the page change itself is already done, so this is not an application failure.
  const transition = start.call(document, update);
  transition.ready.catch(() => {});
  transition.finished.catch(() => {});
}

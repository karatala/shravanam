import { slide } from "svelte/transition";

/** One short collapse/expand motion for every opening list: groups, playlists, stacks and the queue sheet. */
export const expandMs = 200;
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Use with `transition:expand` (not `in:`/`out:`), so a second press during the motion reverses it from the current height. */
export function expand(node: Element) { return slide(node, { duration: reducedMotion() ? 0 : expandMs }); }

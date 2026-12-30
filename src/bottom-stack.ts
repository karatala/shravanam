/**
 * The bottom stack (owner note of 2026-12-30): the mini player, the work banners (downloads, transcription, status), the Undo notices, error notices and the selection bar float at the bottom of the window.
 * Every such element has the attribute data-bottom-stack. This helper measures how high the stack reaches above the bottom of the window and puts it in `--app-bottom-stack` on the root element.
 * The space at the end of every page (`.bottom-stack-space` in Player.svelte) has this height, so the last row of a page can scroll fully above the stack.
 */
export const bottomStackSelector = "[data-bottom-stack]";

/** How far the visible elements of the stack reach above the bottom of the window, in px. A hidden element or an element without a size does not count. */
export function bottomStackHeight(boxes: readonly { top: number; height: number }[], windowHeight: number): number {
  let reach = 0;
  for (const box of boxes) if (box.height > 0 && box.top < windowHeight) reach = Math.max(reach, windowHeight - box.top);
  return Math.round(reach);
}

/** Watches the stack and keeps `--app-bottom-stack` current. It measures again when an element of the stack appears, goes, changes its size or ends a motion, and when the window changes its size. */
export function watchBottomStack(root: HTMLElement = document.documentElement): () => void {
  let frame = 0, shown = -1;
  const sizes = new ResizeObserver(() => measure());
  const watched = new Set<Element>();
  function update() {
    frame = 0;
    const elements = [...document.querySelectorAll<HTMLElement>(bottomStackSelector)];
    // An element can also move without a new size, for example an Undo notice that gets a new bottom offset in its style.
    for (const element of elements) if (!watched.has(element)) { watched.add(element); sizes.observe(element); changes.observe(element, { attributes: true, attributeFilter: ["style", "class", "hidden"] }); }
    for (const element of watched) if (!element.isConnected) { watched.delete(element); sizes.unobserve(element); }
    const height = bottomStackHeight(elements.map(element => element.getBoundingClientRect()), window.innerHeight);
    if (height !== shown) { shown = height; root.style.setProperty("--app-bottom-stack", `${height}px`); }
  }
  // A short timer, not an animation frame: it also runs in a page that the system shows in the background, and many changes close together give one measure.
  function measure() { if (!frame) frame = window.setTimeout(update, 30); }
  const changes = new MutationObserver(measure);
  changes.observe(document.body, { childList: true, subtree: true });
  changes.observe(root, { attributes: true, attributeFilter: ["style"] });
  addEventListener("resize", measure);
  document.addEventListener("transitionend", measure, true);
  document.addEventListener("animationend", measure, true);
  measure();
  return () => { clearTimeout(frame); sizes.disconnect(); changes.disconnect(); removeEventListener("resize", measure); document.removeEventListener("transitionend", measure, true); document.removeEventListener("animationend", measure, true); };
}

/**
 * Keeps the line with the text cursor visible above the screen keyboard (owner note of 2026-12-29): notes, descriptions, subtitle lines, names of markers and chapters, the fields of a recording and playlists.
 * On Android, Capacitor (SystemBars) pads the window by the keyboard height, so the WebView and visualViewport get smaller; a browser on a phone makes only visualViewport smaller. Both give a resize event of visualViewport.
 * The helper scrolls the nearest scroll container of the field (a tab, a panel, the page), not the document when a container scrolls. When the content is too short to scroll so far, it adds room at the bottom of that container, and it takes the room away when the field loses focus or the keyboard closes, without a jump.
 */
export const keyboardMargin = 48;
const fieldSelector = "input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=color], [type=file]), textarea, [contenteditable=\"true\"], [contenteditable=\"\"]";

export type KeyboardView = { top: number; height: number };

/** The editable element that has the keyboard, or null. */
export function keyboardField(active: Element | null): HTMLElement | null {
  if (!(active instanceof HTMLElement) || !active.matches(fieldSelector) || (active as HTMLInputElement).readOnly || (active as HTMLInputElement).disabled) return null;
  // Popups place their own fields (UiMiniPopup opens them at the top of a narrow screen), and a field in a sticky or fixed bar does not move with the content.
  if (active.closest("[data-ui-popup], [role=dialog]")) return null;
  for (let node: HTMLElement | null = active; node && node !== document.body; node = node.parentElement) if (/^(sticky|fixed)$/.test(getComputedStyle(node).position)) return null;
  return active;
}

/** The box of the text cursor: the cursor of a Monaco editor, else the field itself (a long textarea: its visible part). */
export function caretBox(field: HTMLElement): { top: number; bottom: number } {
  const cursor = field.closest(".monaco-editor")?.querySelector<HTMLElement>(".cursors-layer .cursor");
  const box = (cursor ?? field).getBoundingClientRect();
  return { top: box.top, bottom: Math.min(box.bottom, box.top + 120) };
}

/** The nearest parent that scrolls vertically, or the scrolling element of the document. */
export function scrollParent(field: HTMLElement): HTMLElement {
  for (let node = field.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** How far the container must scroll down (positive) or up (negative) so the caret stands between the top bar and the keyboard with a margin. */
export function neededScroll(caret: { top: number; bottom: number }, view: KeyboardView, topBar: number, margin = keyboardMargin): number {
  const bottomLimit = view.top + view.height - margin, topLimit = view.top + topBar + 8;
  if (caret.bottom > bottomLimit) return caret.bottom - bottomLimit;
  if (caret.top < topLimit) return caret.top - topLimit;
  return 0;
}

/** The greatest window height for each window width: in the Android application the keyboard makes the window itself lower, so only a comparison with an earlier height shows it. */
const heights = new Map<number, number>();
/** A text field has the focus and the screen keyboard takes a part of the window. */
export function keyboardOpen(): boolean {
  const height = window.visualViewport?.height ?? innerHeight, full = Math.max(heights.get(innerWidth) ?? 0, innerHeight);
  heights.set(innerWidth, full);
  return height < full * 0.75 && !!keyboardField(document.activeElement);
}

/** The lower edge of the bars that stay at the top and cover the content of the field: the navigation, the player, the details tabs and the marker tools. */
export function stickyTop(field: HTMLElement): number {
  const own = field.getBoundingClientRect();
  return Math.max(0, ...[...document.querySelectorAll<HTMLElement>(".page-nav, .player-dock, .details-head, .tools-stack, .reader-toolbar")].filter(bar => /^(sticky|fixed)$/.test(getComputedStyle(bar).position)).map(bar => bar.getBoundingClientRect()).filter(box => box.height > 0 && box.left < own.right && box.right > own.left).map(box => box.bottom));
}

/** Scrolls a field that starts an edit, or the current line of a list, into the place between the top bars and the lower edge, so no bar hides it. */
export function showField(field: HTMLElement, margin = 8) {
  const delta = neededScroll(caretBox(field), { top: window.visualViewport?.offsetTop ?? 0, height: window.visualViewport?.height ?? innerHeight }, stickyTop(field), margin);
  if (delta) scrollParent(field).scrollBy({ top: delta });
}

/** Starts the helper on a touch screen (the keyboard of a mouse device never covers the page); returns the function that stops it. topBar gives the lower edge of the sticky top part, which also covers the content. */
export function watchKeyboardRoom(topBar: (field: HTMLElement) => number = stickyTop): () => void {
  if (!matchMedia("(pointer: coarse)").matches) return () => {};
  const viewport = window.visualViewport;
  let padded: { element: HTMLElement; before: string } | null = null;
  let frame = 0;
  const release = () => { if (padded) { padded.element.style.paddingBottom = padded.before; padded = null; } };
  const keep = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const field = keyboardField(document.activeElement);
      if (!field) { release(); return; }
      const view = { top: viewport?.offsetTop ?? 0, height: viewport?.height ?? innerHeight };
      const delta = neededScroll(caretBox(field), view, topBar(field));
      if (!delta) return;
      const container = scrollParent(field);
      const room = container.scrollHeight - container.clientHeight - container.scrollTop;
      if (delta > room) {
        if (!padded || padded.element !== container) { release(); padded = { element: container, before: container.style.paddingBottom }; }
        container.style.paddingBottom = `${Math.ceil(view.height)}px`;
      }
      container.scrollBy({ top: delta });
    });
  };
  const focusOut = () => requestAnimationFrame(() => { if (!keyboardField(document.activeElement)) release(); });
  viewport?.addEventListener("resize", keep);
  window.addEventListener("resize", keep);
  document.addEventListener("focusin", keep);
  document.addEventListener("focusout", focusOut);
  // Typing can move the cursor to a new line under the keyboard.
  document.addEventListener("input", keep);
  document.addEventListener("selectionchange", keep);
  return () => {
    cancelAnimationFrame(frame);
    viewport?.removeEventListener("resize", keep);
    window.removeEventListener("resize", keep);
    document.removeEventListener("focusin", keep);
    document.removeEventListener("focusout", focusOut);
    document.removeEventListener("input", keep);
    document.removeEventListener("selectionchange", keep);
    release();
  };
}

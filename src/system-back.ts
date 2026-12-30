const textField = "input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=color], [type=file]), textarea, [contenteditable=\"true\"], [contenteditable=\"\"]";
const overlay = "[data-ui-popup], [data-ui-window], [data-application-menu], [role=dialog], [role=menu], dialog[open]";

/**
 * The first step of the Android system Back button: closes the top popup, menu, window or time ruler and returns true when there was one.
 * Every shared control closes its own top layer on Escape and marks the key as used, so Back sends this key and does not need a list of open windows.
 */
export function closeTopOverlay(): boolean {
  const active = document.activeElement;
  // A name field of the page discards its text on Escape. Leaving the field saves the text instead.
  if (active instanceof HTMLElement && active.matches(textField) && !active.closest(overlay)) active.blur();
  const escape = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(escape);
  if (escape.defaultPrevented) return true;
  // A browser dialog hears only its own cancel event.
  const dialog = [...document.querySelectorAll("dialog[open]")].at(-1);
  if (dialog) { dialog.dispatchEvent(new Event("cancel", { cancelable: true })); return true; }
  // A popup that is busy stays open, and Back does not change the page under it.
  return !!document.querySelector("[data-ui-popup][aria-busy=\"true\"]");
}

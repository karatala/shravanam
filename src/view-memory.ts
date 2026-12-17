/** The last page, search text and scroll position, kept on this device so a reload or restart opens the same view. */
export type RememberedView = { panel: string; savedView: string; settingsPage: string; query: string; scroll: number };
export const rememberedViewKey = "shravanam-last-view";
const word = (value: unknown) => typeof value === "string" && /^[a-z-]{1,32}$/.test(value) ? value : "";
export function readRememberedView(storage: Pick<Storage, "getItem"> | null): RememberedView | null {
  try {
    const saved = JSON.parse(storage?.getItem(rememberedViewKey) ?? "null");
    if (!saved || typeof saved !== "object" || Array.isArray(saved) || !word(saved.panel)) return null;
    const scroll = typeof saved.scroll === "number" && Number.isFinite(saved.scroll) ? Math.max(0, Math.min(1_000_000, Math.round(saved.scroll))) : 0;
    return { panel: word(saved.panel), savedView: word(saved.savedView), settingsPage: word(saved.settingsPage), query: typeof saved.query === "string" ? saved.query.slice(0, 500) : "", scroll };
  } catch { return null; }
}
export function saveRememberedView(value: RememberedView, storage: Pick<Storage, "setItem"> | null) {
  try { storage?.setItem(rememberedViewKey, JSON.stringify(value)); } catch { /* The current session keeps its view. */ }
}
/** Scrolls to a saved position after the page content loads. It stops when the page is tall enough, when the person scrolls, or after the time limit. */
export function restoreScroll(target: number, limitMs = 4000) {
  if (target <= 0) return () => {};
  const started = performance.now();
  let frame = 0, stopped = false;
  const stop = () => { stopped = true; cancelAnimationFrame(frame); removeEventListener("wheel", stop); removeEventListener("touchstart", stop); removeEventListener("keydown", stop); };
  addEventListener("wheel", stop, { passive: true }); addEventListener("touchstart", stop, { passive: true }); addEventListener("keydown", stop);
  const step = () => {
    if (stopped) return;
    window.scrollTo(0, target);
    if (Math.abs(window.scrollY - target) < 2 || performance.now() - started > limitMs) { stop(); return; }
    frame = requestAnimationFrame(step);
  };
  step();
  return stop;
}

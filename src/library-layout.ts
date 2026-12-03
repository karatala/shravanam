import type { LibraryView } from "./recording-card";

const globalKey = "shravanam-library-view";
const separateKey = "shravanam-library-view-per-tab";

function isView(value: string | null): value is LibraryView {
  return value === "compact" || value === "covers" || value === "text";
}

export function readSeparateLibraryViews() {
  try { return localStorage.getItem(separateKey) !== "false"; }
  catch { return true; }
}

export function saveSeparateLibraryViews(enabled: boolean) {
  try { localStorage.setItem(separateKey, String(enabled)); } catch {}
}

export function defaultLibraryView(tab?: string): LibraryView {
  return tab === "feeds" ? "text" : "compact";
}

export function readLibraryView(tab?: string): LibraryView {
  try {
    const saved = localStorage.getItem(tab ? `${globalKey}:${tab}` : globalKey);
    if (isView(saved)) return saved;
    if (tab && tab !== "feeds") return readLibraryView();
  } catch {}
  return defaultLibraryView(tab);
}

export function saveLibraryView(view: LibraryView, tab?: string) {
  try { localStorage.setItem(tab ? `${globalKey}:${tab}` : globalKey, view); } catch {}
}

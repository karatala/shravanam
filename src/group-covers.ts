import { writable } from "svelte/store";
import type { LibraryView } from "./recording-card";

/** Device-local choice: recordings inside an open playlist or group show covers. Off by default, so they show as compact rows. */
const key = "shravanam-group-covers";

function readValue() {
  try { return localStorage.getItem(key) === "true"; }
  catch { return false; }
}

const state = writable<boolean>(readValue());
export const groupCovers = { subscribe: state.subscribe };

export function setGroupCovers(value: boolean) {
  state.set(value);
  try { localStorage.setItem(key, String(value)); } catch {}
}

/** The view of a recording inside a group: the list view with covers on, else compact rows. */
export function memberView(view: LibraryView, covers: boolean): LibraryView { return covers ? view : "text"; }

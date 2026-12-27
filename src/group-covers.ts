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

const openGroups = writable<ReadonlySet<HTMLElement>>(new Set());
/** The recording lists of open playlists and groups that follow this choice. The Library header shows the switch only while one of them is visible. */
export const openGroupLists = { subscribe: openGroups.subscribe };

/** Svelte action for the recording list of an open playlist or group. */
export function openGroupList(node: HTMLElement) {
  openGroups.update(lists => new Set(lists).add(node));
  return { destroy() { openGroups.update(lists => { const next = new Set(lists); next.delete(node); return next; }); } };
}

/** The view of a recording inside a group: with covers on, the list view, or small covers when the list itself shows text rows; else text rows. */
export function memberView(view: LibraryView, covers: boolean): LibraryView { return !covers ? "text" : view === "text" ? "compact" : view; }

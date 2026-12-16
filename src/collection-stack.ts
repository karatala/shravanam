import { writable } from "svelte/store";

/** Device-local look of collection cards (playlists and grouped recordings): "badge" is one offset sheet with a count badge, "fan" is two turned sheets in accent shades. */
export type CollectionStackStyle = "badge" | "fan";

const key = "shravanam-collection-stack-style";

function readStyle(): CollectionStackStyle {
  try { return localStorage.getItem(key) === "fan" ? "fan" : "badge"; }
  catch { return "badge"; }
}

const state = writable<CollectionStackStyle>(readStyle());
export const collectionStackStyle = { subscribe: state.subscribe };

export function setCollectionStackStyle(style: CollectionStackStyle) {
  state.set(style);
  try { localStorage.setItem(key, style); } catch {}
}

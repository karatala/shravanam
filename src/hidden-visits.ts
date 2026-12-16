import { writable } from "svelte/store";

/** Browser history rows that the user removed from History on this device. The browser keeps its own history. */
const key = "shravanam-hidden-visits", limit = 2000;
function read(): string[] {
  try { const saved = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === "string").slice(-limit) : []; }
  catch { return []; }
}
const state = writable(read());
export const hiddenVisits = { subscribe: state.subscribe };
export function visitKey(url: string, playedAt: number) { return `${playedAt}:${url}`; }
export function hideVisit(url: string, playedAt: number) {
  state.update(current => {
    const next = [...current.filter(item => item !== visitKey(url, playedAt)), visitKey(url, playedAt)].slice(-limit);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* The row stays hidden for this session. */ }
    return next;
  });
}

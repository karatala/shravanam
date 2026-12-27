import { writable } from "svelte/store";

/** The look of the mini player on this device: "detailed" (the panel with the scale and tools, default) or "compact" (the earlier look). */
export type MiniPlayerLook = "detailed" | "compact";
const key = "shravanam-mini-player-look";
function initialValue(): MiniPlayerLook { try { return localStorage.getItem(key) === "compact" ? "compact" : "detailed"; } catch { return "detailed"; } }
export const miniPlayerLook = writable<MiniPlayerLook>(initialValue());
export function setMiniPlayerLook(value: MiniPlayerLook) {
  miniPlayerLook.set(value);
  try { if (value === "detailed") localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* Keep the current session setting. */ }
}

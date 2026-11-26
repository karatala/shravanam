import { writable } from "svelte/store";

const key = "shravanam-ui-scale";
export function validUiScale(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value) && value >= 80 && value <= 175; }
function initialScale() { try { const value = Number(localStorage.getItem(key)); return validUiScale(value) ? value : 100; } catch { return 100; } }
export const uiScale = writable(initialScale());
export function setUiScale(value: number) {
  if (!validUiScale(value)) return;
  uiScale.set(Math.round(value));
  try { localStorage.setItem(key, String(Math.round(value))); } catch { /* Keep the current session usable without storage. */ }
}

import { writable } from "svelte/store";
import { defaultMergeSeconds } from "./timeline";

const returnKey = "shravanam-return-point-minutes";
function initialReturnMinutes() {
  try { const value = Number(localStorage.getItem(returnKey)); if (Number.isInteger(value) && value >= 1 && value <= 10) return value; } catch { /* Use the default. */ }
  return 3;
}
export const returnPointMinutes = writable(initialReturnMinutes());
export function setReturnPointMinutes(value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 10) return;
  returnPointMinutes.set(value);
  try { localStorage.setItem(returnKey, String(value)); } catch { /* Keep the current session setting. */ }
}

const key = "shravanam-activity-merge-seconds";
export const defaultActivityMergeSeconds = defaultMergeSeconds;
export function validActivityMergeSeconds(value: unknown): value is number { return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 60; }
function initialValue() { try { const value = Number(localStorage.getItem(key)); return validActivityMergeSeconds(value) ? value : defaultActivityMergeSeconds; } catch { return defaultActivityMergeSeconds; } }
export const activityMergeSeconds = writable(initialValue());
export function setActivityMergeSeconds(value: number) {
  if (!validActivityMergeSeconds(value)) return;
  activityMergeSeconds.set(value);
  try { localStorage.setItem(key, String(value)); } catch { /* Keep the current session usable without storage. */ }
}

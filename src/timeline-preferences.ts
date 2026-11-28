import { writable } from "svelte/store";
import { defaultMergeSeconds } from "./timeline";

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

import { writable } from "svelte/store";
import { Capacitor } from "@capacitor/core";

const legacyKey = "shravanam-ui-scale";
const platform = Capacitor.getPlatform();
export function defaultUiScale(platform: string) { return platform === "android" || platform === "ios" ? 150 : 100; }
export function uiScaleKey(platform: string) { return defaultUiScale(platform) === 150 ? legacyKey + "-mobile" : legacyKey; }
export function validUiScale(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value) && value >= 80 && value <= 175; }
export function readUiScale(platform: string, storage: Pick<Storage, "getItem"> | null): number {
  try {
    const saved = storage?.getItem(uiScaleKey(platform)) ?? storage?.getItem(legacyKey);
    const value = saved === null || saved === undefined ? NaN : Number(saved);
    return validUiScale(value) ? value : defaultUiScale(platform);
  } catch { return defaultUiScale(platform); }
}
function initialScale() { try { return readUiScale(platform, localStorage); } catch { return defaultUiScale(platform); } }
export const uiScale = writable(initialScale());
export function setUiScale(value: number) {
  if (!validUiScale(value)) return;
  uiScale.set(Math.round(value));
  try { localStorage.setItem(uiScaleKey(platform), String(Math.round(value))); } catch { /* Keep the current session usable without storage. */ }
}

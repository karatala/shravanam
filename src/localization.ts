import { Capacitor } from "@capacitor/core";
import { writable } from "svelte/store";
import { androidPlayer } from "./android-player";
import { appLanguageKey, browserLanguages, languagePreference, readAppLanguagePreference, resolveAppLanguage } from "./app-language";
import { setSubtitleLanguageHints } from "./subtitle-preferences";

const android = Capacitor.getPlatform() === "android";
let preference = readAppLanguagePreference();
let ready = !android;
let current = { preference, language: resolveAppLanguage(preference, browserLanguages()), ready };
export const localization = writable(current);
let deviceLanguages: readonly string[] = [];
let keyboardLanguages: readonly string[] = [];
let revision = 0;
let readingDevice = false;
let nativeWrites = Promise.resolve();

function applyLanguage() {
  const uiLanguages = [...deviceLanguages, ...browserLanguages()];
  const language = resolveAppLanguage(preference, uiLanguages);
  document.documentElement.lang = language;
  setSubtitleLanguageHints(keyboardLanguages, uiLanguages);
  if (preference === current.preference && language === current.language && ready === current.ready) return;
  current = { preference, language, ready };
  localization.set(current);
}

export async function refreshDeviceLanguages() {
  if (!android) { applyLanguage(); return; }
  if (readingDevice) return;
  readingDevice = true;
  const request = revision;
  try {
    await nativeWrites;
    const hints = await androidPlayer.languagePreferences();
    deviceLanguages = Array.isArray(hints.device) ? hints.device : [];
    keyboardLanguages = Array.isArray(hints.keyboard) ? hints.keyboard : [];
    if (request === revision && hints.preference != null) {
      preference = languagePreference(hints.preference);
      try { localStorage.setItem(appLanguageKey, preference); } catch { /* Native storage remains authoritative. */ }
    }
  } catch { /* An older Android app uses browser language hints. */ }
  finally { readingDevice = false; ready = true; applyLanguage(); }
}

export function syncStoredLanguage(event: StorageEvent) {
  if (event.key !== appLanguageKey) return;
  ++revision;
  preference = readAppLanguagePreference();
  applyLanguage();
}

export function setAppLanguage(value: string) {
  const next = languagePreference(value);
  let stored = false;
  try { localStorage.setItem(appLanguageKey, next); stored = true; } catch { /* Android also stores the choice for its native screens. */ }
  if (!android && !stored) return false;
  ++revision;
  preference = next;
  applyLanguage();
  if (android) nativeWrites = nativeWrites.then(() => androidPlayer.setInterfaceLanguage({ preference: next })).catch(() => {});
  return true;
}

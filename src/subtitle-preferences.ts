import { writable } from "svelte/store";
import { validSubtitleLanguage } from "./youtube-library";

export type SubtitlePreferences = { preferred: string[] };
export const subtitleLanguageCodes = ["en", "ru", "uk", "be", "de", "fr", "es", "it", "pt", "pl", "cs", "sk", "nl", "sv", "fi", "no", "da", "el", "ro", "hu", "tr", "ar", "he", "fa", "hi", "sa", "bn", "ta", "te", "mr", "gu", "kn", "ml", "ne", "si", "zh", "ja", "ko", "vi", "th", "id"];
const storageKey = "shravanam-subtitle-preferences";
const deviceLanguage = () => typeof document !== "undefined" ? document.documentElement.lang || "en" : "en";

export function normalizeSubtitlePreferences(value: unknown, locale = deviceLanguage()): SubtitlePreferences {
  const supplied = value && typeof value === "object" && "preferred" in value && Array.isArray(value.preferred) ? value.preferred : [];
  const languages = [...new Set(supplied.filter(validSubtitleLanguage).map(language => language.toLowerCase()))].slice(0, 6);
  return { preferred: languages.length ? languages : [...new Set([locale.split("-")[0], "en"].filter(validSubtitleLanguage))] };
}
function loadPreferences() {
  try { return normalizeSubtitlePreferences(JSON.parse(localStorage.getItem(storageKey) ?? "null")); }
  catch { return normalizeSubtitlePreferences(null); }
}
export const subtitlePreferences = writable<SubtitlePreferences>(loadPreferences());

export function saveSubtitlePreferences(value: SubtitlePreferences) {
  const checked = normalizeSubtitlePreferences(value);
  localStorage.setItem(storageKey, JSON.stringify(checked));
  subtitlePreferences.set(checked);
}
export function primarySubtitleLanguage(preferences: SubtitlePreferences, locale = deviceLanguage()) { return normalizeSubtitlePreferences(preferences, locale).preferred[0]; }
export function subtitleLanguageLabel(language: string, russian = false) {
  try { return new Intl.DisplayNames(russian ? "ru" : "en", { type: "language" }).of(language) ?? language; }
  catch { return language; }
}
export function languageOptions(preferred: readonly string[], extras: readonly string[] = [], russian = false) {
  return [...new Set([...preferred, ...extras].filter(validSubtitleLanguage).map(language => language.toLowerCase()))].map(value => ({ value, label: subtitleLanguageLabel(value, russian) }));
}
export function preferredSubtitleTracks<Value extends { id: string; value: { language: string } }>(tracks: readonly Value[], preferred: readonly string[], showAll = false, selectedId = "") {
  const rank = (language: string) => preferred.findIndex(candidate => candidate.toLowerCase() === language.toLowerCase() || candidate.toLowerCase().split("-")[0] === language.toLowerCase().split("-")[0]);
  const sorted = [...tracks].sort((first, second) => (rank(first.value.language) < 0 ? Infinity : rank(first.value.language)) - (rank(second.value.language) < 0 ? Infinity : rank(second.value.language)));
  const visible = sorted.filter(track => showAll || rank(track.value.language) >= 0 || track.id === selectedId);
  return visible.length ? visible : sorted.slice(0, 1);
}

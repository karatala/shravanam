import { writable } from "svelte/store";
import { validSubtitleLanguage } from "./youtube-library";
import { browserLanguages } from "./app-language";

export type SubtitlePreferences = { preferred: string[] };
export const subtitleLanguageCodes = ["en", "ru", "uk", "be", "de", "fr", "es", "it", "pt", "pl", "cs", "sk", "nl", "sv", "fi", "no", "da", "el", "ro", "hu", "tr", "ar", "he", "fa", "hi", "sa", "bn", "ta", "te", "mr", "gu", "kn", "ml", "ne", "si", "zh", "ja", "ko", "vi", "th", "id"];
const storageKey = "shravanam-subtitle-preferences";
let detectedLanguages: readonly string[] = browserLanguages();

export function automaticSubtitleLanguages(languages: readonly string[]) {
  const bases = languages.filter(validSubtitleLanguage).map(language => language.toLowerCase().split("-")[0]).filter(base => !["und", "zxx", "mul"].includes(base));
  return [...new Set([...bases, "en"])].slice(0, 6);
}

export function normalizeSubtitlePreferences(value: unknown, locale?: string): SubtitlePreferences {
  const supplied = value && typeof value === "object" && "preferred" in value && Array.isArray(value.preferred) ? value.preferred : [];
  const languages = [...new Set(supplied.filter(validSubtitleLanguage).map(language => language.toLowerCase()))].slice(0, 6);
  return { preferred: languages.length ? languages : automaticSubtitleLanguages(locale ? [locale] : detectedLanguages) };
}

function loadManualPreferences(): SubtitlePreferences | null {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    return Array.isArray(saved?.preferred) && saved.preferred.some(validSubtitleLanguage) ? normalizeSubtitlePreferences(saved) : null;
  } catch { return null; }
}

let manual = loadManualPreferences();
let automatic = normalizeSubtitlePreferences(null);
export const subtitlePreferences = writable<SubtitlePreferences>(manual ?? automatic);
export const automaticSubtitlePreferences = writable(!manual);

export function setSubtitleLanguageHints(keyboard: readonly string[], device: readonly string[]) {
  detectedLanguages = [...keyboard, ...device];
  const next = normalizeSubtitlePreferences(null);
  if (next.preferred.join() === automatic.preferred.join()) return;
  automatic = next;
  if (!manual) subtitlePreferences.set(next);
}

export function saveSubtitlePreferences(value: SubtitlePreferences | null) {
  if (value) {
    const next = normalizeSubtitlePreferences(value);
    localStorage.setItem(storageKey, JSON.stringify(next));
    manual = next;
  } else {
    localStorage.removeItem(storageKey);
    manual = null;
  }
  automaticSubtitlePreferences.set(!manual);
  subtitlePreferences.set(manual ?? automatic);
}

export function primarySubtitleLanguage(preferences: SubtitlePreferences, locale?: string) { return normalizeSubtitlePreferences(preferences, locale).preferred[0]; }
export function subtitleLanguageLabel(language: string, russian = false) {
  // A transcript of the "auto" language has the code und; browsers name it "root" or "und", which a person does not understand.
  if (["und", "root"].includes(language.toLowerCase())) return russian ? "Язык не определён" : "Language not detected";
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

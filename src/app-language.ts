export type AppLanguage = "en" | "ru";
export type AppLanguagePreference = AppLanguage | "auto";
export const appLanguageKey = "shravanam-app-language";

export function languagePreference(value: unknown): AppLanguagePreference {
  return value === "ru" || value === "en" ? value : "auto";
}

export function browserLanguages(): readonly string[] {
  return typeof navigator === "undefined" ? [] : [...(navigator.languages ?? []), navigator.language];
}

export function resolveAppLanguage(preference: AppLanguagePreference, languages: readonly string[]): AppLanguage {
  if (preference !== "auto") return preference;
  for (const tag of languages) {
    const base = typeof tag === "string" ? tag.toLowerCase().split(/[-_]/, 1)[0] : "";
    if (base === "en" || base === "ru") return base;
  }
  return "en";
}

export function readAppLanguagePreference(): AppLanguagePreference {
  try { return languagePreference(localStorage.getItem(appLanguageKey)); }
  catch { return "auto"; }
}

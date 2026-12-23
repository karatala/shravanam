import { get, writable } from "svelte/store";
import { applyThemePalette, parseAppThemeChoice, resolveAppTheme, systemThemeLight, watchSystemTheme, type AppThemeChoice } from "@karatala/karatala-ts/app-theme";

const key = "shravanam-app-theme";
function initialChoice(): AppThemeChoice {
  try { return parseAppThemeChoice(localStorage.getItem(key)) ?? "shravanam"; } catch { return "shravanam"; }
}
export const appTheme = writable(initialChoice());

/** The shared function sets every color of the theme, also of the Shravanam theme. theme.css keeps only the marker palette and shades that depend on data-app-theme. */
function applyAppTheme(choice: AppThemeChoice) {
  const root = document.documentElement, palette = resolveAppTheme(choice, systemThemeLight(window), "shravanam");
  root.dataset.appTheme = palette;
  applyThemePalette(root, palette);
}

export function setAppTheme(choice: AppThemeChoice) {
  appTheme.set(choice);
  try { localStorage.setItem(key, choice); } catch { /* Keep the theme for this session. */ }
}

export function startAppTheme() {
  appTheme.subscribe(applyAppTheme);
  watchSystemTheme(window, () => applyAppTheme(get(appTheme)));
}

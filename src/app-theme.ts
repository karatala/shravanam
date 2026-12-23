import { writable } from "svelte/store";
import { applyOwnTheme, parseAppThemeChoice, readThemeSelection, resolveAppTheme, systemThemeLight, watchSystemTheme, type AppThemeChoice, type AppThemePalette, type AppThemeSelection } from "@karatala/karatala-ts/app-theme";

export type AppTheme = AppThemeSelection<AppThemeChoice>;
const key = "shravanam-app-theme";
function initialTheme(): AppTheme {
  let stored: unknown = null;
  try { stored = JSON.parse(localStorage.getItem(key) ?? "null"); } catch { /* A damaged setting gives the default theme. */ }
  return readThemeSelection(stored, parseAppThemeChoice, "shravanam");
}
export const appTheme = writable(initialTheme());
/** Colors that the theme editor shows before the user chooses them. */
export const appThemePreview = writable<AppTheme | null>(null);
export const themeEditorOpen = writable(false);

export function themePalette(mode: AppThemeChoice): AppThemePalette { return resolveAppTheme(mode, systemThemeLight(window), "shravanam"); }

export function setAppTheme(theme: AppTheme) {
  appTheme.set(theme);
  try { localStorage.setItem(key, JSON.stringify(theme)); } catch { /* Keep the theme for this session. */ }
}

/** The shared function sets every color of the theme, also of the Shravanam theme. theme.css keeps only the marker palette and shades that depend on data-app-theme. */
export function startAppTheme() {
  let theme = initialTheme(), preview: AppTheme | null = null;
  const apply = () => {
    const root = document.documentElement, shown = preview ?? theme, palette = themePalette(shown.mode);
    root.dataset.appTheme = palette;
    applyOwnTheme(root, palette, shown.colors);
  };
  appTheme.subscribe(value => { theme = value; apply(); });
  appThemePreview.subscribe(value => { preview = value; apply(); });
  watchSystemTheme(window, apply);
}

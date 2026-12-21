import { get, writable } from "svelte/store";
import { SHARED_THEME_COLORS, appThemeMode, appThemeVariables, parseAppThemeChoice, resolveAppTheme, systemThemeLight, watchSystemTheme, type AppThemeChoice } from "@karatala/karatala-ts/app-theme";

const key = "shravanam-app-theme";
function initialChoice(): AppThemeChoice {
  try { return parseAppThemeChoice(localStorage.getItem(key)) ?? "own"; } catch { return "own"; }
}
export const appTheme = writable(initialChoice());
const appliedProperties = new Set<string>();

/** The own Shravanam colors stay in theme.css; the shared Dark and Light themes set --app-theme-* colors that theme.css maps to the --ui-* tokens. */
function applyAppTheme(choice: AppThemeChoice) {
  const root = document.documentElement, name = resolveAppTheme(choice, systemThemeLight(window)), mode = appThemeMode(name);
  root.dataset.appTheme = name;
  root.dataset.uiTheme = mode;
  root.style.colorScheme = mode;
  // The shared ui-rachana styles derive segment, field and hover colors from the Rachana --theme-* source colors, so Dark and Light set them too.
  const colors = name === "own" ? undefined : SHARED_THEME_COLORS[name];
  const variables: Record<string, string> = colors ? { ...appThemeVariables(colors), "--theme-accent": colors.accent, "--theme-background": colors.background, "--theme-panels": colors.panels, "--theme-text": colors.text } : {};
  for (const property of appliedProperties) if (!(property in variables)) root.style.removeProperty(property);
  appliedProperties.clear();
  for (const [property, color] of Object.entries(variables)) { root.style.setProperty(property, color); appliedProperties.add(property); }
}

export function setAppTheme(choice: AppThemeChoice) {
  appTheme.set(choice);
  try { localStorage.setItem(key, choice); } catch { /* Keep the theme for this session. */ }
}

export function startAppTheme() {
  appTheme.subscribe(applyAppTheme);
  watchSystemTheme(window, () => applyAppTheme(get(appTheme)));
}

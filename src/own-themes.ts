import { APP_THEME_CHOICES, appThemeLabel, createStoredThemeFolder, type AppThemeChoice, type ThemeFile, type ThemeFolder } from "@karatala/karatala-ts/app-theme";
import { createThemeList } from "@karatala/ui/theme-list.ts";
import type { ThemeFileRequest } from "./theme-file-request";
import { actionName, timed } from "./timing-log";

const stored = createStoredThemeFolder({ keys: () => Object.keys(localStorage), getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value), removeItem: key => localStorage.removeItem(key) }, "shravanam-theme-file.");
const request = (body: ThemeFileRequest): Promise<ThemeFile[]> => timed(actionName("themes", body), () => sendRequest(body));
async function sendRequest(body: ThemeFileRequest): Promise<ThemeFile[]> {
  if (window.shravanamDesktop?.themeRequest) return window.shravanamDesktop.themeRequest(body);
  const response = await fetch("/__player", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${window.shravanamBunHost!.token}` }, body: JSON.stringify({ method: "themes", request: body }), cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
const files: ThemeFolder = {
  list: () => request({ type: "list" }),
  async write(name, text) { await request({ type: "write", name, text }); },
  async remove(name) { await request({ type: "remove", name }); },
};
/** The own themes: files themes/<name>.ini of the desktop profile. A web page and Android have no such folder, so there each theme is one entry of the local storage. */
export const themeList = createThemeList(window.shravanamDesktop?.themeRequest || window.shravanamBunHost ? files : stored);
export function themeModes(russian: boolean): { value: AppThemeChoice; label: string }[] { return APP_THEME_CHOICES.map(value => ({ value, label: appThemeLabel(value, russian) })); }

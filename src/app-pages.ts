import { writable } from "svelte/store";
import type { IconName } from "./icon-paths";

/** Search (owner request of 2026-12-28) searches the whole library; the Library field stays a filter of its own list. */
export const appPageIds = ["library", "player", "search", "authors", "playlists", "history", "downloads", "trash", "settings"] as const;
export type AppPageId = typeof appPageIds[number];
export type AppPageTarget = { panel: string; savedView?: string };
export type TabPreferences = { order: AppPageId[]; visible: AppPageId[] };

const key = "shravanam-page-tabs";
export const defaultTabs: TabPreferences = { order: [...appPageIds], visible: ["library", "player", "search", "authors", "playlists"] };

export const appPageTargets: Record<AppPageId, AppPageTarget> = {
  library: { panel: "saved", savedView: "materials" }, player: { panel: "player" }, search: { panel: "search" }, authors: { panel: "saved", savedView: "authors" },
  playlists: { panel: "saved", savedView: "feeds" }, history: { panel: "saved", savedView: "recent" }, downloads: { panel: "saved", savedView: "downloads" },
  trash: { panel: "saved", savedView: "trash" }, settings: { panel: "settings" },
};
export const appPageIcons: Record<AppPageId, IconName> = { library: "library", player: "play", search: "search", authors: "account", playlists: "playlist", history: "history", downloads: "download", trash: "delete", settings: "settings" };
export function appPageLabel(page: AppPageId, russian: boolean) {
  const labels: Record<AppPageId, [string, string]> = { library: ["Library", "Библиотека"], search: ["Search", "Поиск"], player: ["Player", "Плеер"], authors: ["Authors", "Авторы"], playlists: ["Playlists", "Плейлисты"], history: ["History", "История"], downloads: ["Downloads", "Загрузки"], trash: ["Trash", "Корзина"], settings: ["Settings", "Настройки"] };
  return labels[page][russian ? 1 : 0];
}
/** Page that the panel and library view show, or undefined for pages without a tab (Editor). */
export function appPageOf(panel: string, savedView: string): AppPageId | undefined {
  return appPageIds.find(page => appPageTargets[page].panel === panel && (appPageTargets[page].savedView === undefined || appPageTargets[page].savedView === savedView));
}

function isPage(value: unknown): value is AppPageId { return appPageIds.some(page => page === value); }
function uniquePages(value: unknown) { return Array.isArray(value) && value.every(isPage) && new Set(value).size === value.length; }
export function readTabPreferences(storage: Pick<Storage, "getItem"> | null): TabPreferences {
  try {
    const saved = JSON.parse(storage?.getItem(key) ?? "null");
    if (!uniquePages(saved?.order) || !uniquePages(saved?.visible)) return defaultTabs;
    // A page added in a later version joins the order; Search (2026-12-28) also joins the tabs, so a saved choice does not hide the new page.
    const added = appPageIds.filter(page => !saved.order.includes(page));
    const order = [...saved.order as AppPageId[], ...added];
    return { order, visible: [...saved.visible as AppPageId[], ...added.filter(page => page === "search")] };
  } catch { return defaultTabs; }
}
function initialPreferences() { try { return readTabPreferences(localStorage); } catch { return defaultTabs; } }
const preferences = writable(initialPreferences());
export const tabPreferences = { subscribe: preferences.subscribe };
export function setTabPreferences(next: TabPreferences) {
  if (!uniquePages(next.order) || !uniquePages(next.visible)) return;
  const value = { order: [...next.order], visible: next.order.filter(page => next.visible.includes(page)) };
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Keep the choice for this session when storage is full or blocked. */ }
  preferences.set(value);
}
/** Splits available pages into tabs and menu entries. The menu keeps the hidden pages in the configured order. */
export function splitPages(preferences: TabPreferences, available: (page: AppPageId) => boolean) {
  const pages = preferences.order.filter(available);
  return { tabs: pages.filter(page => preferences.visible.includes(page)), menu: pages.filter(page => !preferences.visible.includes(page)) };
}

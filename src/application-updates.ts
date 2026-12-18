import { Capacitor } from "@capacitor/core";
import { readWebBuild, type UpdateCheck } from "@karatala/karatala-ts/web-updater";
import configuration from "../application-updates.json";
import { flushApplicationWrites } from "./application-writes";
import { WEB_UPDATES_ENABLED } from "./web-updates-switch";

export type UpdateAction = "ready" | "prepare" | "apply";
export type ApplicationUpdates = { ready(): Promise<void>; prepare(): Promise<UpdateCheck>; apply(beforeActivate: () => Promise<void>): Promise<UpdateCheck> };
let updates: ApplicationUpdates | undefined;
export function applicationUpdatesSupported() { return Boolean(updates); }
export async function initializeApplicationUpdates() {
  // Shelved: without an update host there is no check, no download, no apply and no settings section on any platform.
  if (!WEB_UPDATES_ENABLED) return;
  if (!window.shravanamOfflineEnabled || window.shravanamSourceTools || window.shravanamBunHost) return;
  if (window.shravanamDesktopHost) {
    let bridge = window.shravanamDesktop;
    for (let attempt = 0; attempt < 100 && !bridge; attempt++) { await new Promise(resolve => setTimeout(resolve, 50)); bridge = window.shravanamDesktop; }
    if (!bridge?.webUpdateRequest) return; // Older installed host has no update engine.
    const request = bridge.webUpdateRequest;
    updates = { ready: async () => { await request("ready"); }, prepare: () => request("prepare"), async apply(beforeActivate) { await beforeActivate(); const result = await request("apply"); if (result.kind === "available") location.reload(); return result; } };
  } else if (Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("WebUpdateInfo") && Capacitor.isPluginAvailable("CapacitorUpdater")) {
    // This handshake precedes dynamic App import and all user-data initialization.
    const response = await fetch(new URL("app-build.json", document.baseURI), { cache: "no-store" });
    if (!response.ok) throw new Error("Cannot read the application version. Install the complete APK again. / Не удалось прочитать версию приложения. Установите полный APK снова.");
    const { createCapacitorWebUpdater } = await import("@karatala/karatala-ts/web-updater/capacitor");
    const updater = await createCapacitorWebUpdater(configuration, readWebBuild(await response.json()));
    updates = { ready: () => updater.ready(), prepare: () => updater.update(false), apply: beforeActivate => updater.update(true, async () => {
      await beforeActivate();
      const { androidPlayer } = await import("./android-player");
      const state = await androidPlayer.getPlaybackState();
      if (!state.paused || state.loading) throw new Error("Pause playback before applying the update. / Перед обновлением поставьте воспроизведение на паузу.");
    }) };
  }
}
export async function applicationUpdateReady() { await updates?.ready(); }
export async function prepareApplicationUpdate() { if (!updates) throw new Error("Install a new complete application package to use updates. / Для обновлений установите новую полную версию приложения."); return updates.prepare(); }
export async function applyApplicationUpdate(beforeActivate: () => Promise<void>) {
  if (!updates) throw new Error("Application updates are unavailable. / Обновления приложения недоступны.");
  return updates.apply(async () => { await flushApplicationWrites(); await beforeActivate(); });
}

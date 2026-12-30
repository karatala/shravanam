import { Capacitor, registerPlugin } from "@capacitor/core";
import { timedMethods } from "./timing-log";
import { mount, unmount } from "svelte";
import { writable } from "svelte/store";
import { createSettingsStore, dataFolderRussian, openNativeProfile, type ProfileBridge, type ProfileQuestion, type ProfileLocation, type ProfileStatus, type SettingsStore } from "@karatala/karatala-ts/app-data-folder";
import { recordLog } from "./app-log";
import { localOnlyReminderKey } from "./local-only-reminder";

type Values = Record<string, string>;
interface AppProfileBridge extends ProfileBridge<ProfileStatus> { saveState(): Promise<{ failure: string; notMoved?: number }>; saveNow(): Promise<void>; readSettings(): Promise<{ values: Values | null }>; writeSettings(options: { values: Values }): Promise<unknown>; addListener(event: "saveFailure", changed: (state: { message: string }) => void): Promise<unknown> }

const settingsPauseMs = 1500;
// Present while the last settings change is not saved. Then this browser storage is newer than config.ini.
const unsavedKey = "shravanam-profile-unsaved";
// The number of records that did not move, after the person saw it.
const notMovedKey = "shravanam-not-moved-seen";
// Data of this device only: logs, covers, downloads and the open page.
const deviceOnly = ["shravanam-profile-folder", unsavedKey, notMovedKey, "shravanam-local-log-v1", "shravanam-last-view", "shravanam-playback-returns", "shravanam.player.cover", "shravanam.player.download", "shravanam.position.", "shravanam.playback.settings", localOnlyReminderKey];

export function synchronizedSettings(storage: Storage): Values {
  const values: Values = {};
  for (let idx = 0; idx < storage.length; idx++) {
    const key = storage.key(idx);
    if (key?.startsWith("shravanam") && !deviceOnly.some(prefix => key.startsWith(prefix))) values[key] = storage.getItem(key)!;
  }
  return values;
}
/** Makes the settings in this browser storage equal to the saved ones. Returns true when a value changed. */
export function applySettings(storage: Storage, saved: Values): boolean {
  const current = synchronizedSettings(storage);
  const allowed = Object.entries(saved).filter(([key]) => key.startsWith("shravanam") && !deviceOnly.some(prefix => key.startsWith(prefix)));
  let changed = false;
  for (const key of Object.keys(current)) if (!Object.hasOwn(saved, key)) { storage.removeItem(key); changed = true; }
  for (const [key, value] of allowed) if (current[key] !== value) { storage.setItem(key, value); changed = true; }
  return changed;
}

// The general text when Android gave an error that this file does not know. It does not name a cause, because the cause is unknown here.
const unknownFailure = "Cannot open your data. Try again. If this happens again, copy the report with the Copy button.";
// ShravanamProfilePlugin.openFailure: the facts of the failure follow it.
const nativeFacts = "Cannot open the application data. Facts: ";
const extraRussian: Values = {
  "Cannot read the saved player data. In the data folder rename the player folder to player-damaged, then select the folder again.": "Не удалось прочитать сохранённые данные плеера. В папке данных переименуйте папку player в player-damaged и выберите папку снова.",
  "Cannot read library.json in the data folder. Wait until your cloud application finishes downloading, or rename the newest library.json.shravanam-old file to library.json.": "Не удалось прочитать library.json в папке данных. Дождитесь, пока облачное приложение закончит загрузку, или переименуйте самый новый файл library.json.shravanam-old в library.json.",
  "Cannot prepare your data on this device. Free some space and try again.": "Не удалось подготовить данные на устройстве. Освободите место и попробуйте снова.",
  "Cannot remember the selected folder. Free some space and try again.": "Не удалось запомнить выбранную папку. Освободите место и попробуйте снова.",
  [unknownFailure]: "Не удалось открыть данные. Попробуйте снова. Если ошибка повторится, скопируйте отчёт кнопкой «Копировать».",
  "Cannot save your data on this device. Free some space and try again.": "Не удалось сохранить данные на устройстве. Освободите место и попробуйте снова.",
};
/** Text for the data folder screens. Unknown errors from Android get one clear message instead of a technical one. */
export function dataFolderText(russian: boolean, text: string, values?: Record<string, string>): string {
  const translated = extraRussian[text] ?? dataFolderRussian(text, "Shravanam");
  const label = russian ? translated ?? text : text;
  return label.replace(/\{([^}]+)\}/g, (match, key: string) => values?.[key] ?? match);
}
export function dataFolderError(russian: boolean, text: string): string {
  const known = extraRussian[text] ?? dataFolderRussian(text, "Shravanam");
  if (!known) recordLog("error", "data-folder.open", new Error(failureFacts(text)));
  return dataFolderText(russian, known ? text : unknownFailure);
}
/** The part of an unknown Android error that can go into the report: the facts that ShravanamProfilePlugin made. Other text is left out, because it can contain names, values or paths. */
export function failureFacts(text: string): string {
  const start = text.indexOf(nativeFacts);
  return start >= 0 ? text.slice(start + nativeFacts.length).slice(0, 2000) : `Unknown error text (${text.length} characters)`;
}

let bridge: AppProfileBridge | undefined;
let settings: SettingsStore | undefined;
let libraryFailure = "", settingsFailed = false, settingsChanges = 0;
/** Why new changes are not saved yet, or an empty text. */
export const dataFolderFailure = writable("");
/** Records of the earlier version that did not move to the new library, until the person confirms the notice. */
export const recordsNotMoved = writable(0);
export function confirmNotMoved(storage: Storage, count: number) { storage.setItem(notMovedKey, String(count)); recordsNotMoved.set(0); }
export const unseenNotMoved = (storage: Storage, count = 0) => storage.getItem(notMovedKey) === String(count) ? 0 : count;
const settingsFailure = "Cannot save your data on this device. Free some space and try again.";
const showFailure = () => dataFolderFailure.set(libraryFailure || (settingsFailed ? settingsFailure : ""));
async function saveSettings() {
  if (!settings) return;
  const saving = settingsChanges;
  settings.replace(synchronizedSettings(localStorage));
  try { await settings.flush(); settingsFailed = false; if (saving === settingsChanges) localStorage.removeItem(unsavedKey); }
  catch (error) { settingsFailed = true; recordLog("warning", "data-folder.settings", error); throw error; }
  finally { showFailure(); }
}
/** Reports every settings change of this page. The callers keep using localStorage, as in the browser version. */
export function watchSettings(storage: Storage, prototype: Pick<Storage, "setItem" | "removeItem">, changed: () => void) {
  const { setItem, removeItem } = prototype;
  const own = (target: unknown, key: string) => target === storage && key.startsWith("shravanam") && !deviceOnly.some(prefix => key.startsWith(prefix));
  prototype.setItem = function (this: Storage, key: string, value: string) { const before = own(this, key) ? this.getItem(key) : null; setItem.call(this, key, value); if (own(this, key) && before !== String(value)) changed(); };
  prototype.removeItem = function (this: Storage, key: string) { const existed = own(this, key) && this.getItem(key) !== null; removeItem.call(this, key); if (existed) changed(); };
}

async function askLocation(question: ProfileQuestion): Promise<ProfileLocation> {
  const { default: Intro } = await import("./AppDataFolderIntro.svelte");
  const host = document.createElement("div");
  // The choice comes before the application, so it must be above the startup screen.
  host.style.cssText = "position:fixed;inset:0;z-index:10001";
  host.className = "app-shell";
  document.body.append(host);
  let intro: ReturnType<typeof Intro> | undefined;
  try { return await new Promise(resolve => { intro = mount(Intro, { target: host, props: { question, onchoose: resolve } }); }); }
  finally { if (intro) await unmount(intro); host.remove(); }
}

/** Opens the saved data before the application reads its settings. Only Android has this. It asks for a folder only when the data of an earlier version is in a folder without access. */
export async function openAppDataFolder(): Promise<void> {
  if (Capacitor.getPlatform() !== "android" || !Capacitor.isPluginAvailable("NativeProfile")) return;
  bridge = timedMethods("settings", registerPlugin<AppProfileBridge>("NativeProfile"));
  await openNativeProfile(bridge, askLocation);
  const native = bridge;
  await native.addListener("saveFailure", state => { libraryFailure = state.message; showFailure(); });
  const state = await native.saveState();
  libraryFailure = state.failure;
  recordsNotMoved.set(unseenNotMoved(localStorage, state.notMoved));
  showFailure();
  const saved = (await native.readSettings()).values, unsaved = localStorage.getItem(unsavedKey) !== null;
  // config.ini is the owner of the settings. Browser storage wins only for changes that are not saved there.
  if (saved && !unsaved && applySettings(localStorage, saved)) { location.reload(); await new Promise(() => {}); }
  settings = createSettingsStore({ values: saved ?? {}, write: values => native.writeSettings({ values }), onerror: () => {}, delayMs: 0 });
  const save = () => { void saveSettings().catch(() => {}); };
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const saveWaiting = () => { if (waiting === undefined) return; clearTimeout(waiting); waiting = undefined; save(); };
  // Changes made close together, for example several tabs opened one after another, give one write. Leaving the application writes at once, and unsavedKey keeps a change of a stopped application.
  watchSettings(localStorage, Storage.prototype, () => { settingsChanges++; localStorage.setItem(unsavedKey, "1"); clearTimeout(waiting); waiting = setTimeout(saveWaiting, settingsPauseMs); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveWaiting(); });
  window.addEventListener("pagehide", saveWaiting);
  setInterval(() => { if (settingsFailed) save(); }, 60000);
  save();
}

export async function retryDataFolder(): Promise<void> {
  await bridge?.saveNow();
  await saveSettings();
}

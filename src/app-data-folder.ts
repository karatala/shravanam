import { Capacitor, registerPlugin } from "@capacitor/core";
import { mount, unmount } from "svelte";
import { writable } from "svelte/store";
import { createSettingsStore, dataFolderRussian, openNativeProfile, profileStorageSettings, type NativeProfile, type ProfileBridge, type ProfileQuestion, type ProfileLocation, type ProfileStatus, type ProfileStorageSettings, type SettingsStore } from "@karatala/karatala-ts/app-data-folder";
import { flushApplicationWrites } from "./application-writes";
import { recordLog } from "./app-log";
import { profileRules } from "./data/profile-merge";

type Values = Record<string, string>;
interface AppProfileStatus extends ProfileStatus { key?: string }
interface AppProfileBridge extends ProfileBridge<AppProfileStatus> { saveState(): Promise<{ failure: string }>; saveNow(): Promise<void>; addListener(event: "saveFailure", changed: (state: { message: string }) => void): Promise<unknown> }
interface SettingsBridge { readSettings(): Promise<{ values: Values | null }>; writeSettings(options: { values: Values }): Promise<unknown> }

const folderKey = "shravanam-profile-folder";
// Present while the folder did not accept the last settings change. Then this browser storage is newer than the folder.
const unsavedKey = "shravanam-profile-unsaved";
// Data of this device only: logs, covers, downloads and the open page.
const deviceOnly = [folderKey, unsavedKey, "shravanam-local-log-v1", "shravanam-last-view", "shravanam-playback-returns", "shravanam.player.cover", "shravanam.player.download", "shravanam.position.", "shravanam.playback.settings"];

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

const extraRussian: Values = {
  "Close Shravanam, open it again and select the same folder to restore your saved data.": "Закройте Шраванам, откройте его снова и выберите ту же папку, чтобы вернуть сохранённые данные.",
  "Cannot read the saved player data. In the data folder rename the player folder to player-damaged, then select the folder again.": "Не удалось прочитать сохранённые данные плеера. В папке данных переименуйте папку player в player-damaged и выберите папку снова.",
  "Cannot read library.json in the data folder. Wait until your cloud application finishes downloading, or rename the newest library.json.shravanam-old file to library.json.": "Не удалось прочитать library.json в папке данных. Дождитесь, пока облачное приложение закончит загрузку, или переименуйте самый новый файл library.json.shravanam-old в library.json.",
  "Cannot prepare your data for the new folder. Free some space on this device and try again.": "Не удалось подготовить данные для новой папки. Освободите место на устройстве и попробуйте снова.",
  "Cannot remember the selected folder. Free some space and try again.": "Не удалось запомнить выбранную папку. Освободите место и попробуйте снова.",
  "Pause playback before you change the data folder.": "Поставьте воспроизведение на паузу, прежде чем менять папку данных.",
  "Cannot save to the data folder. New changes are kept on this device and will be saved later. Check the connection and access to the folder.": "Не удалось записать в папку данных. Новые изменения пока хранятся на устройстве и запишутся позже. Проверьте соединение и доступ к папке.",
};
/** Text for the data folder screens. Unknown errors from Android get one clear message instead of a technical one. */
export function dataFolderText(russian: boolean, text: string, values?: Record<string, string>): string {
  const translated = extraRussian[text] ?? dataFolderRussian(text, "Shravanam");
  const label = russian ? translated ?? text : text;
  return label.replace(/\{([^}]+)\}/g, (match, key: string) => values?.[key] ?? match);
}
export function dataFolderError(russian: boolean, text: string): string {
  const known = extraRussian[text] ?? dataFolderRussian(text, "Shravanam");
  return dataFolderText(russian, known ? text : "Cannot save to the data folder. New changes are kept on this device and will be saved later. Check the connection and access to the folder.");
}

let profile: NativeProfile<AppProfileStatus> | undefined;
let bridge: AppProfileBridge | undefined;
let settings: SettingsStore | undefined;
let libraryFailure = "", settingsFailed = false, settingsChanges = 0;
/** Why new changes are not in the folder yet, or an empty text. */
export const dataFolderFailure = writable("");
const settingsFailure = "Cannot save application settings. Free some storage space or restore access to the selected profile folder, then try again.";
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

/** Opens the data folder before the application reads its settings. Only Android has this; older builds do not have the plugin. */
export async function openAppDataFolder(): Promise<void> {
  if (Capacitor.getPlatform() !== "android" || !Capacitor.isPluginAvailable("NativeProfile")) return;
  bridge = registerPlugin<AppProfileBridge>("NativeProfile");
  profile = await openNativeProfile(bridge, askLocation);
  const native = bridge;
  await native.addListener("saveFailure", state => { libraryFailure = state.message; showFailure(); });
  libraryFailure = (await native.saveState()).failure;
  showFailure();
  const files = registerPlugin<SettingsBridge>("NativeSettings");
  const key = profile.status.key ?? "";
  let saved: Values | null = null;
  // An unreadable settings file must not stop the application. It stays in the folder and is not replaced.
  try { saved = (await files.readSettings()).values; }
  catch (error) { recordLog("warning", "data-folder.settings", error); settingsFailed = true; showFailure(); return; }
  const unsaved = localStorage.getItem(unsavedKey) === key;
  localStorage.setItem(folderKey, key);
  // The folder is the owner of the settings. Browser storage wins only for changes that the folder did not accept.
  if (saved && !unsaved && applySettings(localStorage, saved)) { location.reload(); await new Promise(() => {}); }
  settings = createSettingsStore({ values: saved ?? {}, write: values => files.writeSettings({ values }), onerror: () => {}, delayMs: 0 });
  const save = () => { void saveSettings().catch(() => {}); };
  let queued = false;
  // Changes made together in one step give one write.
  watchSettings(localStorage, Storage.prototype, () => { settingsChanges++; localStorage.setItem(unsavedKey, key); if (!queued) { queued = true; queueMicrotask(() => { queued = false; save(); }); } });
  setInterval(() => { if (settingsFailed) save(); }, 60000);
  save();
}

/** Data for the settings section, or undefined where the data folder cannot be changed. */
export function appDataFolderSettings(playing: () => boolean): ProfileStorageSettings | undefined {
  if (!profile || !bridge) return undefined;
  return profileStorageSettings(profile, {
    rules: profileRules,
    beginTransfer: () => playing() ? null : () => {},
    busyMessage: "Pause playback before you change the data folder.",
    flush: async () => { await flushApplicationWrites(); await saveSettings(); },
    reload: () => location.reload(),
  });
}
export async function retryDataFolder(): Promise<void> {
  await bridge?.saveNow();
  // The settings file could not be read at startup, so read it again. Playback does not depend on this page.
  if (!settings && settingsFailed) { location.reload(); return; }
  await saveSettings();
}

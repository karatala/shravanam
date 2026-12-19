import { Capacitor, registerPlugin } from "@capacitor/core";
import { mount, unmount } from "svelte";
import { createSettingsStore, dataFolderRussian, openNativeProfile, profileStorageSettings, type NativeProfile, type ProfileBridge, type ProfileQuestion, type ProfileLocation, type ProfileStatus, type ProfileStorageSettings, type SettingsStore } from "@karatala/karatala-ts/app-data-folder";
import { flushApplicationWrites } from "./application-writes";
import { recordLog } from "./app-log";
import { profileRules } from "./data/profile-merge";

type Values = Record<string, string>;
interface AppProfileStatus extends ProfileStatus { key?: string; unavailable?: boolean }
interface AppProfileBridge extends ProfileBridge<AppProfileStatus> { copyState(): Promise<{ failure: string }>; saveCopy(): Promise<void> }
interface SettingsBridge { readSettings(): Promise<{ values: Values | null }>; writeSettings(options: { values: Values }): Promise<unknown> }

const folderKey = "shravanam-profile-folder";
// Data of this device only: logs, covers, downloads and the open page.
const deviceOnly = [folderKey, "shravanam-local-log-v1", "shravanam-last-view", "shravanam-playback-returns", "shravanam.player.cover", "shravanam.player.download", "shravanam.position.", "shravanam.playback.settings"];

export function synchronizedSettings(storage: Storage): Values {
  const values: Values = {};
  for (let idx = 0; idx < storage.length; idx++) {
    const key = storage.key(idx);
    if (key?.startsWith("shravanam") && !deviceOnly.some(prefix => key.startsWith(prefix))) values[key] = storage.getItem(key)!;
  }
  return values;
}
/** Puts saved settings into this browser storage. Returns true when a value changed. */
export function applySettings(storage: Storage, saved: Values): boolean {
  const current = synchronizedSettings(storage);
  const allowed = Object.entries(saved).filter(([key]) => key.startsWith("shravanam") && !deviceOnly.some(prefix => key.startsWith(prefix)));
  let changed = false;
  for (const [key, value] of allowed) if (current[key] !== value) { storage.setItem(key, value); changed = true; }
  return changed;
}

const extraRussian: Values = {
  "Close Shravanam, open it again and select the same folder to restore your saved data.": "Закройте Шраванам, откройте его снова и выберите ту же папку, чтобы вернуть сохранённые данные.",
  "Cannot read the saved positions. In the data folder rename state.json to state-damaged.json, then select the folder again.": "Не удалось прочитать сохранённые позиции. В папке данных переименуйте state.json в state-damaged.json и выберите папку снова.",
  "Cannot read library.json in the data folder. Wait until your cloud application finishes downloading, or rename the newest library.json.shravanam-old file to library.json.": "Не удалось прочитать library.json в папке данных. Дождитесь, пока облачное приложение закончит загрузку, или переименуйте самый новый файл library.json.shravanam-old в library.json.",
  "Cannot restore the saved positions. Free some space on this device and try again.": "Не удалось вернуть сохранённые позиции. Освободите место на устройстве и попробуйте снова.",
  "Cannot prepare your data for the new folder. Free some space on this device and try again.": "Не удалось подготовить данные для новой папки. Освободите место на устройстве и попробуйте снова.",
  "Cannot remember the selected folder. Free some space and try again.": "Не удалось запомнить выбранную папку. Освободите место и попробуйте снова.",
  "Pause playback before you change the data folder.": "Поставьте воспроизведение на паузу, прежде чем менять папку данных.",
  "Cannot use the data folder. Check your connection, or select the folder again in Settings, Data. Your data is kept on this device.": "Не удалось открыть папку данных. Проверьте соединение или выберите папку снова: Настройки, Данные. Данные сохранены на устройстве.",
};
/** Text for the data folder screens. Unknown errors from Android get one clear message instead of a technical one. */
export function dataFolderText(russian: boolean, text: string, values?: Record<string, string>): string {
  const translated = extraRussian[text] ?? dataFolderRussian(text, "Shravanam");
  const label = russian ? translated ?? text : text;
  return label.replace(/\{([^}]+)\}/g, (match, key: string) => values?.[key] ?? match);
}
export function dataFolderError(russian: boolean, text: string): string {
  const known = extraRussian[text] ?? dataFolderRussian(text, "Shravanam");
  return dataFolderText(russian, known ? text : "Cannot use the data folder. Check your connection, or select the folder again in Settings, Data. Your data is kept on this device.");
}

let profile: NativeProfile<AppProfileStatus> | undefined;
let bridge: AppProfileBridge | undefined;
let settings: SettingsStore | undefined;
const saveSettings = () => { if (settings) { settings.replace(synchronizedSettings(localStorage)); return settings.flush(); } return Promise.resolve(); };
const reportSettings = (error: unknown) => recordLog("warning", "data-folder.settings", error);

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
  if (profile.status.unavailable) return;
  const native = registerPlugin<SettingsBridge>("NativeSettings");
  const key = profile.status.key ?? "";
  let saved: Values | null = null;
  // An unreadable settings file must not stop the application. It stays in the folder and is not replaced.
  try { saved = (await native.readSettings()).values; }
  catch (error) { reportSettings(error); return; }
  if (saved && !profile.status.internal && localStorage.getItem(folderKey) !== key) {
    const changed = applySettings(localStorage, saved);
    localStorage.setItem(folderKey, key);
    if (changed) { location.reload(); await new Promise(() => {}); }
  }
  localStorage.setItem(folderKey, key);
  settings = createSettingsStore({ values: saved ?? {}, write: values => native.writeSettings({ values }), onerror: reportSettings });
  const save = () => { void saveSettings().catch(reportSettings); };
  save();
  setInterval(() => { if (!document.hidden) save(); }, 15000);
  document.addEventListener("visibilitychange", () => { if (document.hidden) save(); });
}

/** Data for the settings section, or undefined where the data folder cannot be changed. */
export function appDataFolderSettings(playing: () => boolean): ProfileStorageSettings | undefined {
  if (!profile || !bridge) return undefined;
  const opened = profile, native = bridge;
  const storage = profileStorageSettings(opened, {
    rules: profileRules,
    beginTransfer: () => playing() ? null : () => {},
    busyMessage: "Pause playback before you change the data folder.",
    flush: async () => { await flushApplicationWrites(); await saveSettings(); },
    reload: () => location.reload(),
  });
  if (!opened.status.unavailable) return storage;
  return { ...storage, async restore() { if ((await native.chooseProfile()).ready) location.reload(); } };
}
export async function dataFolderFailure(): Promise<string> { return bridge && profile && !profile.status.unavailable ? (await bridge.copyState()).failure : ""; }
export async function retryDataFolder(): Promise<void> { await bridge?.saveCopy(); }

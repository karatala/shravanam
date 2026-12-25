import { readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { webDavSession } from "../src/data/webdav.ts";

export async function createWebDav(profile, library, fetcher = fetch) {
  const settingsPath = join(profile, "webdav.json");
  /** @type {import("../src/data/webdav.ts").DavSettings} */
  let saved = { url: "", username: "", lastSync: null };
  try {
    const value = JSON.parse(await readFile(settingsPath, "utf8"));
    if (typeof value.url !== "string" || typeof value.username !== "string") throw new Error("Invalid saved WebDAV settings");
    saved = { url: value.url, username: value.username, lastSync: Number.isSafeInteger(value.lastSync) ? value.lastSync : null };
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  async function persist(value = saved) {
    try {
      await writeFile(`${settingsPath}.pending`, JSON.stringify(value), { mode: 0o600 });
      await rename(`${settingsPath}.pending`, settingsPath);
    } catch { throw new Error(["Cannot save WebDAV connection settings. Check free disk space and write permission for the application data folder, then retry.", "Не удалось сохранить настройки WebDAV. Проверьте свободное место и права записи в папку данных приложения, затем повторите попытку."].join(" / ")); }
  }
  return webDavSession(saved, persist, library, fetcher);
}

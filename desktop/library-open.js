import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DataError } from "../src/data/model.ts";
import { databaseName } from "./library-database.js";
import { openLibraryTables } from "./library-tables.js";
import { desktopProfile } from "./profile.js";
import { migrateStorage } from "./storage-migration.js";
import { errorFacts } from "./error-facts.js";

/** Open locks. Without this reference the memory cleanup closes a lock that the caller does not keep. @type {Set<Database>} */
const locks = new Set();
/**
 * Keeps a profile for one running application. Two of them would overwrite the changes of each other.
 * The operating system releases the lock when the application ends, also after a crash.
 * @param {string} profile
 */
export function lockProfile(profile) {
  const lock = new Database(join(profile, "profile.lock"), { create: true, readwrite: true });
  try { lock.exec("BEGIN EXCLUSIVE"); }
  catch (error) {
    lock.close();
    throw Object.assign(new Error("Another Shravanam already uses this library. Close the other window or stop the development server, then start again. / Эту библиотеку уже использует другой запущенный Shravanam. Закройте другое окно или остановите сервер разработки и запустите снова.", { cause: error }), { code: "profile-in-use" });
  }
  locks.add(lock);
  return () => { locks.delete(lock); lock.close(); };
}

/** Old profiles that become one library. The development version had its own profile. @param {string} profile */
export const oldProfiles = profile => profile === desktopProfile() ? [profile, desktopProfile("Shravanam-dev")] : [profile];

/** Opens the library of a profile. Each error has a text that the page can show. @param {Parameters<typeof prepareLibrary>} options */
export async function openLibrary(...options) {
  try { return await prepareLibrary(...options); }
  catch (error) {
    if (errorFacts(error).message?.includes(" / ")) throw error;
    throw Object.assign(new Error("Cannot open the library. Check free space and access to the app data folder, then start Shravanam again. If this happens again, copy the report with the Copy button. / Не удалось открыть библиотеку. Проверьте свободное место и доступ к папке данных приложения, затем запустите Shravanam снова. Если ошибка повторится, скопируйте отчёт кнопкой «Копировать».", { cause: error }), { code: errorFacts(error).code });
  }
}
/**
 * Opens `shravanam.db`. At the first start it is made from the old files.
 * @param {string} profile
 * @param {{ sources?: string[], opened?: Map<string, import("./storage-migration.js").LibraryFiles> }} [options] `opened`: readers of old encrypted libraries, from library-encryption.js.
 */
async function prepareLibrary(profile, { sources = oldProfiles(profile), opened } = {}) {
  if (!existsSync(join(profile, databaseName))) {
    const { counts, skipped, reasons = {} } = await migrateStorage(profile, sources, opened).catch(error => {
      if (!(error instanceof DataError || error instanceof SyntaxError)) throw error;
      throw new Error("Cannot read the library of the earlier version, so the new one was not made. The old files stay unchanged. Put a good copy of library.json into the app data folder and start Shravanam again. / Не удалось прочитать библиотеку прежней версии, поэтому новая не создана. Старые файлы не изменены. Положите исправную копию library.json в папку данных приложения и запустите Shravanam снова.", { cause: error });
    });
    console.log(`The library is now in ${databaseName}: ${counts.media ?? 0} recordings. The old files stay unchanged.`);
    if (Object.keys(reasons).length) console.log("Kinds and reasons of old records that did not move or were replaced by the active variant:", reasons);
    if (skipped.length) console.warn(`${skipped.length} old records did not move to ${databaseName}. They stay in the old files.`);
  }
  return openLibraryTables(profile);
}

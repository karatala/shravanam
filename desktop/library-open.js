import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createLibraryFiles } from "./library-files.js";
import { databaseName } from "./library-database.js";
import { openLibraryTables } from "./library-tables.js";
import { desktopProfile } from "./profile.js";
import { migrateStorage } from "./storage-migration.js";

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
  return () => lock.close();
}

/** Old profiles that become one library. The development version had its own profile. @param {string} profile */
const oldProfiles = profile => profile === desktopProfile() ? [profile, desktopProfile("Shravanam-dev")] : [profile];

/**
 * Opens `shravanam.db`. At the first start it is made from the old files. The result is null when the library stays in library.json:
 * it is encrypted, or a new installation has not answered the question about encryption yet.
 * @param {string} profile
 * @param {{ undecided?: boolean, sources?: string[] }} [options]
 */
export async function openLibrary(profile, { undecided = false, sources = oldProfiles(profile) } = {}) {
  if (!existsSync(join(profile, databaseName))) {
    if (undecided || existsSync(join(profile, "library.key")) || (await createLibraryFiles(profile).encryptedNames()).length) return null;
    const { counts, skipped } = await migrateStorage(profile, sources);
    console.log(`The library is now in ${databaseName}: ${counts.media ?? 0} recordings. The old files stay unchanged.`);
    if (skipped.length) console.warn(`${skipped.length} old records have no place in ${databaseName}. They stay in the old files.`, skipped.map(item => `${item.kind}: ${item.reason}`));
  }
  return openLibraryTables(profile);
}

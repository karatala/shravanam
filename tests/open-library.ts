import { join } from "node:path";
import { createConfigFile } from "../desktop/config-file.js";
import { createLibraryFiles } from "../desktop/library-files.js";
import { createLibraryStore } from "../desktop/library-store.js";
import { openLibraryTables, stateFolder } from "../desktop/library-tables.js";
import { createSleepController } from "../desktop/sleep.js";

const opened = new Map<string, Awaited<ReturnType<typeof openLibraryTables>>>();
/** The library of a profile. A new call closes the library that this profile had, as a new start of the application does. */
export async function openLibraryStore(profile: string) { return createLibraryStore(await openTables(profile)); }
async function openTables(profile: string) {
  closeLibraryStore(profile);
  const tables = await openLibraryTables(profile);
  opened.set(profile, tables);
  return tables;
}
/** A player that has only the saved list of downloads. `entries` are written into the list first. */
export async function downloadMedia<Media extends object>(profile: string, media: Media = {} as Media, entries: object[] = []) {
  const { downloadIndex } = await openTables(profile);
  if (entries.length) downloadIndex.write(entries);
  return { ...media, downloadIndex };
}
export function closeLibraryStore(profile: string) { opened.get(profile)?.close(); opened.delete(profile); }

/** The place of a private file of the player, for example sleep.json. */
export const stateFile = (profile: string, name: string) => join(profile, stateFolder, name);
/** The sleep timer with its files in one folder and without a library. */
export const openSleepController = (folder: string) => createSleepController(createLibraryFiles(folder), { config: createConfigFile(folder), addSleep() {} });

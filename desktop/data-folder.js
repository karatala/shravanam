import { readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { validFolderRequest } from "../src/data/folder-sync.ts";
import { notMovedName } from "./storage-migration.js";
import { stateFolder } from "./library-tables.js";
import { chooseSystemDataFolder, openSystemFolder } from "./system-file-picker.js";
import { errorFacts } from "./error-facts.js";

const failure = () => new Error("Cannot access the library folder. Make it available offline in your sync app, check write access, then select it again. / Нет доступа к папке библиотеки. Сделайте её доступной офлайн в синхронизаторе, проверьте права записи и выберите папку снова.");
/**
 * The library folder of the person. `exchange` gives the exchange (library-exchange.js), which keeps the folder in config.ini. Before it is ready, only the state and the app data folder are available.
 * @param {string} profile
 * @param {(signal: AbortSignal) => Promise<string | null>} [picker]
 * @param {(path: string) => Promise<unknown>} [openFolder]
 * @param {() => Awaited<ReturnType<typeof import("./library-exchange.js").createLibraryExchange>> | null} [exchange]
 */
export async function createDataFolder(profile, picker = chooseSystemDataFolder, openFolder = openSystemFolder, exchange = () => null) {
  const configPath = join(profile, "data-folder.json");
  let config = { path: null, prompted: false };
  let busy = false;
  const pickerAbort = new AbortController();
  try {
    const saved = JSON.parse(await readFile(configPath, "utf8"));
    if ((saved.path !== null && typeof saved.path !== "string") || typeof saved.prompted !== "boolean") throw failure();
    config = { path: saved.path, prompted: saved.prompted };
  } catch (error) { if (errorFacts(error).code !== "ENOENT") throw failure(); }
  async function save(/** @type {typeof config} */ next) {
    await writeFileAtomic(configPath, JSON.stringify(next));
    config = next;
  }
  const selected = () => exchange()?.folder() || null;
  async function directory() {
    const path = selected();
    if (!path || !((await stat(path)).isDirectory())) throw failure();
    return realpath(path);
  }
  /** Keeps the choice of the person. @param {string | null} path */
  async function select(path) {
    const library = exchange(); if (!library) throw failure();
    await save({ ...config, prompted: true });
    await library.setFolder(path ?? "");
  }
  async function state() {
    let available = false;
    try { await directory(); available = true; } catch { /* Keep the user's folder selection for retry. */ }
    const webdav = exchange()?.webdav(), path = selected() || webdav?.url || null;
    return { supported: true, configured: Boolean(path), label: path, ...(webdav ? { webdav } : {}), prompted: config.prompted || Boolean(path), available };
  }
  /** @returns {Promise<any>} */
  async function perform(/** @type {unknown} */ request) {
    if (!validFolderRequest(request)) throw failure();
    if (request.type === "exchange") { const library = exchange(); if (!library) throw failure(); return library.request(request.command); }
    if (request.type === "state") return state();
    if (request.type === "profile") return { path: profile };
    if (request.type === "not-moved") {
      try { return JSON.parse(await readFile(join(profile, stateFolder, notMovedName), "utf8")); }
      catch (error) { if (errorFacts(error).code !== "ENOENT" && !(error instanceof SyntaxError)) throw error; return { count: 0, reasons: {} }; }
    }
    if (request.type === "open-profile") { await openFolder(profile); return {}; }
    if (request.type === "choose") {
      if (busy) throw failure();
      busy = true;
      try { const chosen = await picker(pickerAbort.signal); if (chosen) { const path = await realpath(chosen); if (!(await stat(path)).isDirectory()) throw failure(); await select(path); } return state(); }
      finally { busy = false; }
    }
    if (request.type === "dismiss") { await save({ ...config, prompted: true }); return state(); }
    await select(null); return state();
  }
  return { close() { pickerAbort.abort(); }, request(/** @type {unknown} */ request) { return perform(request); } };
}

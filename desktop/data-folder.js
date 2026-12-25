import {createMediaFolder} from "./media-folder.js";
import { readFile, writeFile, rename, realpath, stat, readdir, open, lstat, unlink } from "node:fs/promises";
import { validCleanupNames } from "../src/data/folder-cleanup.ts";
import { join } from "node:path";
import { validFolderName, validFolderRequest } from "../src/data/folder-sync.ts";
import { decodeArchive } from "../src/data/archive.ts";
import { MAX_BYTES } from "../src/data/model.ts";
import { chooseSystemDataFolder, openSystemFolder } from "./system-file-picker.js";
import { createLibraryFiles } from "./library-files.js";

const failure = () => new Error("Cannot access the library folder. Make it available offline in your sync app, check write access, then select it again. / Нет доступа к папке библиотеки. Сделайте её доступной офлайн в синхронизаторе, проверьте права записи и выберите папку снова.");
/**
 * The library folder of the person. `exchange` gives the exchange of a library in shravanam.db (library-exchange.js): then config.ini has the folder, and the requests for JSON archives are not used.
 * @param {string} profile
 * @param {(signal: AbortSignal) => Promise<string | null>} [picker]
 * @param {(path: string) => Promise<unknown>} [openFolder]
 * @param {ReturnType<typeof createLibraryFiles>} [files]
 * @param {() => Awaited<ReturnType<typeof import("./library-exchange.js").createLibraryExchange>> | null} [exchange]
 */
export async function createDataFolder(profile, picker = chooseSystemDataFolder, openFolder = openSystemFolder, files = createLibraryFiles(profile), exchange = () => null) {
  const configPath = join(profile, "data-folder.json");
  let config = { path: null, prompted: false };
  let busy = false;
  const pickerAbort = new AbortController();
  const mediaFolder = createMediaFolder(directory,profile,files);
  try {
    const saved = JSON.parse(await readFile(configPath, "utf8"));
    if ((saved.path !== null && typeof saved.path !== "string") || typeof saved.prompted !== "boolean") throw failure();
    config = { path: saved.path, prompted: saved.prompted };
  } catch (error) { if (error.code !== "ENOENT") throw failure(); }
  async function save(next) {
    await writeFile(`${configPath}.pending`, JSON.stringify(next), { mode: 0o600 });
    await rename(`${configPath}.pending`, configPath);
    config = next;
  }
  const selected = () => exchange() ? exchange()?.folder() || null : config.path;
  async function directory() {
    const path = selected();
    if (!path || !((await stat(path)).isDirectory())) throw failure();
    return realpath(path);
  }
  /** Keeps the choice of the person. @param {string | null} path */
  async function select(path) {
    const database = exchange();
    await save({ path: database ? config.path : path, prompted: true });
    await database?.setFolder(path ?? "");
  }
  async function state() {
    let available = false;
    try { await directory(); available = true; } catch { /* Keep the user's folder selection for retry. */ }
    const webdav = exchange()?.webdav(), path = selected() || webdav?.url || null;
    return { supported: true, configured: Boolean(path), label: path, ...(webdav ? { webdav } : {}), prompted: config.prompted || Boolean(path), available, ...(exchange() ? { database: true } : {}) };
  }
  /** @returns {Promise<any>} */
  async function perform(request) {
    if (!validFolderRequest(request)) throw failure();
    const database = exchange();
    if (request.type === "exchange") { if (!database) throw failure(); return database.request(request.command); }
    if (request.type === "media" && database) return { supported: false, availableIds: [], job: null };
    if (request.type === "media") return mediaFolder.request(request.command);
    if (request.type === "state") return state();
    if (request.type === "profile") return { path: profile };
    if (request.type === "open-profile") { await openFolder(profile); return {}; }
    if (request.type === "choose") {
      mediaFolder.cancel();
      if (busy) throw failure();
      busy = true;
      try { const chosen = await picker(pickerAbort.signal); if (chosen) { const path = await realpath(chosen); if (!(await stat(path)).isDirectory()) throw failure(); await select(path); } return state(); }
      finally { busy = false; }
    }
    if (request.type === "dismiss") { await save({ ...config, prompted: true }); return state(); }
    if (request.type === "disconnect") { mediaFolder.cancel(); await select(null); return state(); }
    if (database) throw failure();
    try {
      const root = await directory();
      if (request.type === "remove") {
        const deviceId = JSON.parse(await files.read("library.json")).identity?.prefix;
        if (deviceId !== request.deviceId || !validCleanupNames((await perform({type:"list"})).files, deviceId, request.names)) throw failure();
        for (const name of request.names) { const info = await lstat(join(root,name)); if (!info.isFile() || info.isSymbolicLink()) throw failure(); }
        for (const name of request.names) await unlink(join(root,name));
        return {};
      }
      if (request.type === "list") {
        const entries = await readdir(root, { withFileTypes: true });
        if (entries.length > 65536) throw failure();
        const files = [];
        for (const entry of entries) if (entry.isFile() && validFolderName(entry.name)) {
          const info = await lstat(join(root, entry.name));
          if (info.isSymbolicLink()) throw failure();
          files.push({ name: entry.name, size: info.size });
          if (files.length > 16384) throw failure();
        }
        return { files };
      }
      if (request.type !== "read" && request.type !== "write") throw failure();
      const path = join(root, request.name);
      if (request.type === "read") {
        const info = await lstat(path);
        if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_BYTES) throw failure();
        return { text: await readFile(path, "utf8") };
      }
      await decodeArchive(request.text);
      // Exclusive creation preserves every previous publication and never
      // overwrites another application's or cloud-conflict file.
      try { await lstat(path); throw failure(); } catch (error) { if (error.code !== "ENOENT") throw error; }
      let pending = "", output;
      for (let attempt = 0; attempt < 100; attempt++) {
        pending = join(root, `.shravanam-${request.name}-${attempt}.pending`);
        try { output = await open(pending, "wx", 0o600); break; } catch (error) { if (error.code !== "EEXIST") throw error; }
      }
      if (!output) throw failure();
      try { await output.writeFile(request.text, "utf8"); await output.sync(); } finally { await output.close(); }
      await rename(pending, path);
      if ((await readFile(path, "utf8")) !== request.text) throw failure();
      return {};
    } catch (error) { if (error?.message?.includes(" / ")) throw error; throw failure(); }
  }
  /** @type {Promise<unknown>} */
  let serial = Promise.resolve();
  return { close() { pickerAbort.abort(); mediaFolder.cancel(); }, request(request) {
    if (!validFolderRequest(request)) return Promise.reject(failure());
    if (request.type !== "write" && request.type !== "remove") return perform(request);
    const result = serial.then(() => perform(request));
    serial = result.catch(() => {});
    return result;
  } };
}

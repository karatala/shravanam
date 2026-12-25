import {createMediaFolder} from "./media-folder.js";
import { readFile, writeFile, rename, realpath, stat, readdir, open, lstat, unlink } from "node:fs/promises";
import { validCleanupNames } from "../src/data/folder-cleanup.ts";
import { join } from "node:path";
import { validFolderName, validFolderRequest, publishFolder } from "../src/data/folder-sync.ts";
import { decodeArchive } from "../src/data/archive.ts";
import { publicationChanges } from "../src/data/causal.ts";
import { MAX_BYTES } from "../src/data/model.ts";
import { chooseSystemDataFolder, openSystemFolder } from "./system-file-picker.js";
import { createLibraryFiles } from "./library-files.js";

const failure = () => new Error("Cannot access the library folder. Make it available offline in your sync app, check write access, then select it again. / Нет доступа к папке библиотеки. Сделайте её доступной офлайн в синхронизаторе, проверьте права записи и выберите папку снова.");
export async function createDataFolder(profile, picker = chooseSystemDataFolder, openFolder = openSystemFolder, files = createLibraryFiles(profile), exchangeOff = () => false) {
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
  async function directory() {
    if (!config.path || !((await stat(config.path)).isDirectory())) throw failure();
    return realpath(config.path);
  }
  async function state() {
    if (exchangeOff()) return { supported: false, configured: false, label: null, prompted: true, available: false, disabled: true };
    let available = false;
    try { await directory(); available = true; } catch { /* Keep the user's folder selection for retry. */ }
    return { supported: true, configured: Boolean(config.path), label: config.path, prompted: config.prompted, available };
  }
  async function perform(request) {
    if (!validFolderRequest(request)) throw failure();
    if (request.type === "media" && exchangeOff()) return { supported: false, availableIds: [], job: null };
    if (request.type === "media") return mediaFolder.request(request.command);
    if (request.type === "state") return state();
    if (request.type === "profile") return { path: profile };
    if (request.type === "open-profile") { await openFolder(profile); return {}; }
    if (exchangeOff() && request.type !== "disconnect") throw new Error("The library folder is off in this version: the new library format has no exchange with other devices yet. Use Export archive and Import archive. / Папка библиотеки в этой версии отключена: для нового формата обмен с другими устройствами ещё не готов. Используйте экспорт и импорт архива.");
    if (request.type === "choose") {
      mediaFolder.cancel();
      if (busy) throw failure();
      busy = true;
      try { const chosen = await picker(pickerAbort.signal); if (chosen) { const path = await realpath(chosen); if (!(await stat(path)).isDirectory()) throw failure(); await save({ path, prompted: true }); } return state(); }
      finally { busy = false; }
    }
    if (request.type === "dismiss") { await save({ ...config, prompted: true }); return state(); }
    if (request.type === "disconnect") { mediaFolder.cancel(); await save({ path: null, prompted: true }); return state(); }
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

export function startFolderPublishing(folder, media) {
  let closed = false, running = false;
  let stopping;
  let operation = Promise.resolve();
  const bridge = { list: () => folder.request({ type: "list" }), read: input => folder.request({ type: "read", ...input }), write: input => folder.request({ type: "write", ...input }) };
  async function publish() {
    try {
      const selected = await folder.request({ type: "state" });
      if (!selected.configured || !selected.available) return;
      const state = await media.libraryRequest({ type: "state" });
      if (!state.sync?.pending) return;
      const { archive } = await media.libraryRequest({ type: "export" });
      await publishFolder(bridge, state.sync.deviceId, archive);
      await media.libraryRequest({ type: "acknowledge", changes: publicationChanges((await decodeArchive(archive)).payload) });
    } catch (error) { console.error("Library folder publication failed", error); }
  }
  const timer = setInterval(() => {
    if (closed || running) return;
    running = true;
    operation = publish().finally(() => { running = false; });
  }, 60000);
  return () => {
    if (stopping) return stopping;
    closed = true; clearInterval(timer); folder.close?.();
    stopping = (async () => { await operation; await publish(); })();
    return stopping;
  };
}

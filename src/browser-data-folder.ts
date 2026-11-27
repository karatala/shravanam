import {cancelBrowserMediaCopy} from "./browser-media-folder";
import { validFolderName, validFolderRequest, type FolderRequest } from "./data/folder-sync";
import { decodeArchive } from "./data/archive";
import { MAX_BYTES } from "./data/model";
import { validCleanupNames } from "./data/folder-cleanup";

type Directory = FileSystemDirectoryHandle & { entries(): AsyncIterableIterator<[string, FileSystemHandle]>; queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>; requestPermission(options: { mode: "readwrite" }): Promise<PermissionState> };
type Saved = { handle?: Directory; prompted: boolean };
const unavailable = () => new Error("Choose a writable library folder again. Your browser may require HTTPS or localhost and renewed folder permission. / Выберите доступную для записи папку библиотеки снова. Браузеру может требоваться HTTPS или localhost и повторное разрешение на папку.");
function storage<T>(operation: (store: IDBObjectStore, done: (value: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("shravanam-data-folder", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("settings");
    opening.onerror = () => reject(unavailable());
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction("settings", "readwrite");
      let result: T;
      tx.oncomplete = () => { db.close(); resolve(result); };
      tx.onabort = () => { db.close(); reject(unavailable()); };
      try { operation(tx.objectStore("settings"), value => { result = value; }); } catch { tx.abort(); }
    };
  });
}
async function readSettings(): Promise<Saved> { return storage((store, done) => { const request = store.get("folder"); request.onsuccess = () => done(request.result ?? { prompted: false }); }); }
async function saveSettings(value: Saved) { return storage<void>((store, done) => { store.put(value, "folder"); done(); }); }
let writeSerial: Promise<unknown> = Promise.resolve();
export function browserFolderRequest(request: FolderRequest): Promise<any> {
  if (request.type !== "write" && request.type !== "remove") return perform(request);
  if (!navigator.locks) return Promise.reject(unavailable());
  const result = writeSerial.then(() => navigator.locks.request("shravanam-library-folder-write", () => perform(request)));
  writeSerial = result.catch(() => {});
  return result;
}
async function perform(request: FolderRequest): Promise<any> {
  if (!validFolderRequest(request)) throw unavailable();
  if(request.type === "media") return (await import("./browser-media-folder")).browserMediaFolderRequest(request.command);
  if(request.type === "choose" || request.type === "disconnect")cancelBrowserMediaCopy();
  const picker = (window as Window & { showDirectoryPicker?: (options: { mode: "readwrite"; id: string }) => Promise<Directory> }).showDirectoryPicker;
  // Invoke the picker before any storage await so the browser retains the click's activation.
  let chosen: Directory | undefined;
  if (request.type === "choose") {
    if (!picker) throw unavailable();
    try { chosen = await picker({ mode: "readwrite", id: "shravanam-library" }); } catch (error) { if ((error as Error).name !== "AbortError") throw unavailable(); }
  }
  let saved = await readSettings();
  if (chosen) { saved = { handle: chosen, prompted: true }; await saveSettings(saved); }
  if (request.type === "dismiss") { saved = { ...saved, prompted: true }; await saveSettings(saved); }
  if (request.type === "disconnect") { saved = { prompted: true }; await saveSettings(saved); }
  const permission = saved.handle ? await saved.handle.queryPermission({ mode: "readwrite" }) : "denied";
  if (["state", "choose", "dismiss", "disconnect"].includes(request.type)) return { supported: Boolean(picker), configured: Boolean(saved.handle), label: saved.handle?.name ?? null, prompted: saved.prompted, available: permission === "granted" };
  const root = saved.handle;
  if (!root || permission !== "granted") throw unavailable();
  if (request.type === "remove") {
    const {browserLibrary} = await import("./data/browser-store");
    const deviceId = await (await browserLibrary()).deviceId();
    const files = [];
    for await (const [name,entry] of root.entries()) if (entry.kind === "file" && validFolderName(name)) { files.push({name,size:0}); if (files.length > 16384) throw unavailable(); }
    if (deviceId !== request.deviceId || !validCleanupNames(files,deviceId,request.names)) throw unavailable();
    for (const name of request.names) await root.getFileHandle(name);
    for (const name of request.names) await root.removeEntry(name);
    return {};
  }
  if (request.type === "list") {
    const files = [];
    for await (const [name, entry] of root.entries()) if (entry.kind === "file" && validFolderName(name)) {
      const file = await (entry as FileSystemFileHandle).getFile();
      files.push({ name, size: file.size });
      if (files.length > 16384) throw unavailable();
    }
    return { files };
  }
  if (request.type === "read") {
    const file = await (await root.getFileHandle(request.name)).getFile();
    if (file.size > MAX_BYTES) throw unavailable();
    return { text: await file.text() };
  }
  if (request.type !== "write") throw unavailable();
  await decodeArchive(request.text);
  try { await root.getFileHandle(request.name); throw unavailable(); } catch (error) { if ((error as Error).name !== "NotFoundError") throw error; }
  const file = await root.getFileHandle(request.name, { create: true });
  const writer = await file.createWritable();
  try { await writer.write(request.text); await writer.close(); } catch (error) { await writer.abort().catch(() => {}); throw error; }
  if (await (await file.getFile()).text() !== request.text) throw unavailable();
  return {};
}

export async function browserMediaDirectory() { const settings=await readSettings(); if(!settings.handle || await settings.handle.queryPermission({mode:"readwrite"})!=="granted")throw unavailable();return settings.handle; }

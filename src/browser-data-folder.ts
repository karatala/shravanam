import { createBrowserExchange, removePrivateCopies, type ExchangePlayer } from "./browser-exchange";
import { browserLibrary } from "./data/browser-store";
import { validFolderRequest, type DataFolderState, type FolderRequest } from "./data/folder-sync";
import { deviceNameOf } from "./exchange-engine";
import type { TrashTarget } from "./recording-trash";

type Directory = FileSystemDirectoryHandle & { queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>; requestPermission(options: { mode: "readwrite" }): Promise<PermissionState> };
/** `id` stays the same while the person chooses the same folder again. A folder that an earlier version saved has none. */
type Saved = { handle?: Directory; id?: string; prompted: boolean };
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

/** A page cannot read the name of the computer, so four random characters keep the names of two browsers apart. The person can change the name. */
function browserName() {
  const { userAgent } = navigator, system = ["Windows", "Android", "CrOS", "Mac", "Linux"].find(name => userAgent.includes(name)) ?? "device";
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(4)), value => "abcdefghijkmnpqrstuvwxyz23456789"[value % 32]).join("");
  return deviceNameOf(`${/Edg\//.test(userAgent) ? "edge" : /OPR\//.test(userAgent) ? "opera" : "chrome"}-${system.toLowerCase()}-${suffix}`);
}

let player: ExchangePlayer | null = null, started = false, connection: ReturnType<typeof connect> | undefined;
async function connect() {
  const library = await browserLibrary();
  const engine = await createBrowserExchange({
    library, player: () => player, usualName: browserName(),
    async openFolder() { const { handle, id } = await readSettings(); return handle && await handle.queryPermission({ mode: "readwrite" }) === "granted" ? { id: id ?? handle.name, root: handle } : null; },
    privateRoot: () => navigator.storage.getDirectory(),
  });
  // The person chose this folder in an earlier version.
  const { handle } = await readSettings();
  if (handle && !(await library.config()).Sync.Folder) await engine.setFolder(handle.name);
  document.addEventListener("visibilitychange", () => { if (document.hidden) void engine.publishLast().catch(error => console.error("Cannot write the library to the folder", error)); });
  return engine;
}
function exchange() { return connection ??= connect().catch(error => { connection = undefined; throw error; }); }
/** The player that takes changes of other devices. The first one also starts the exchange. Null: there is no player now, so changes wait. */
export async function setExchangePlayer(next: ExchangePlayer | null) {
  player = next;
  if (!next || started) return;
  // The settings page can ask for the state before the player is ready, so the connection alone does not show a start.
  started = true;
  try { await (await exchange()).start(); } catch (error) { started = false; throw error; }
}

/** Deletes recordings for ever, together with the copies that this browser took from the library folder. Files of the person stay. */
export async function purgeBrowserRecordings(targets: TrashTarget[], openId?: string | null) {
  const library = await browserLibrary(), ids = new Set(targets.map(target => target.mediaId));
  const codes = (await library.mediaFiles(true)).flatMap(item => item.mediaId && ids.has(item.mediaId) ? [item.name] : []);
  await library.purgeRecordings(targets, openId);
  if (codes.length && navigator.storage?.getDirectory) await removePrivateCopies(await navigator.storage.getDirectory(), codes);
}

export async function browserFolderRequest(request: FolderRequest): Promise<any> {
  if (!validFolderRequest(request)) throw unavailable();
  if (request.type === "exchange") {
    // The button gives the page the right to ask for the folder again after a new start of the browser.
    if (request.command.type === "sync") { const { handle } = await readSettings(); if (handle && await handle.queryPermission({ mode: "readwrite" }) === "prompt") await handle.requestPermission({ mode: "readwrite" }).catch(() => {}); }
    return (await exchange()).request(request.command);
  }
  if (!["state", "choose", "dismiss", "disconnect"].includes(request.type)) throw unavailable();
  const picker = (window as Window & { showDirectoryPicker?: (options: { mode: "readwrite"; id: string }) => Promise<Directory> }).showDirectoryPicker;
  // Invoke the picker before any storage await so the browser retains the click's activation.
  let chosen: Directory | undefined;
  if (request.type === "choose") {
    if (!picker) throw unavailable();
    try { chosen = await picker({ mode: "readwrite", id: "shravanam-library" }); } catch (error) { if ((error as Error).name !== "AbortError") throw unavailable(); }
  }
  let saved = await readSettings();
  if (chosen) {
    const same = saved.handle && await saved.handle.isSameEntry(chosen);
    saved = { handle: chosen, id: same && saved.id || deviceNameOf(chosen.name) + "-" + Date.now(), prompted: true };
    await saveSettings(saved); await (await exchange()).setFolder(chosen.name);
  }
  if (request.type === "dismiss") { saved = { ...saved, prompted: true }; await saveSettings(saved); }
  if (request.type === "disconnect") { saved = { prompted: true }; await saveSettings(saved); await (await exchange()).setFolder(""); }
  const permission = saved.handle ? await saved.handle.queryPermission({ mode: "readwrite" }) : "denied";
  return { supported: Boolean(picker), configured: Boolean(saved.handle), label: saved.handle?.name ?? null, prompted: saved.prompted, available: permission === "granted", database: true } satisfies DataFolderState;
}

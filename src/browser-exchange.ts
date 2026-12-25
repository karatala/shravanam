import type { BrowserFileHandle } from "./browser-files";
import type { browserLibrary } from "./data/browser-store";
import { unsupportedDeviceSecrets } from "./device-secret";
import type { ExchangeDevice, ExchangeFolder, FileFact, LocalMedia, PendingFile } from "./exchange-device";
import { createExchangeEngine } from "./exchange-engine";
import { mediaKind } from "./playback";

type Library = Awaited<ReturnType<typeof browserLibrary>>;
/** The part of the player that the exchange needs. */
export interface ExchangePlayer {
  /** Saves the last position. */
  flush(): Promise<void>;
  /** Changes the library while the player is paused. Null: it plays or loads a recording. */
  joinDevices<Result extends { changed: boolean }>(action: (openId?: string) => Promise<Result>): Promise<Result | null>;
  /** Reads the list of files that this browser can open. */
  refreshRecent(): Promise<void>;
}
export interface BrowserExchangeOptions {
  library: Library;
  /** Null: the browser does not give access to the folder now. */
  openFolder(): Promise<{ id: string; root: FileSystemDirectoryHandle } | null>;
  /** The private directory of this site for copies that this browser takes. */
  privateRoot(): Promise<FileSystemDirectoryHandle>;
  player(): ExchangePlayer | null;
  usualName: string;
  iterations?: number;
}
type Entries = FileSystemDirectoryHandle & { entries(): AsyncIterableIterator<[string, FileSystemHandle]> };

const missing = (error: unknown) => { if ((error as Error).name !== "NotFoundError") throw error; return null; };
const factOf = (file: File): FileFact => ({ fact: `${file.size}:${file.lastModified}`, size: file.size, time: file.lastModified });
async function directory(root: FileSystemDirectoryHandle, path: string[], create = false) {
  let place = root;
  for (const name of path) place = await place.getDirectoryHandle(name, { create });
  return place;
}
async function fileHandle(root: FileSystemDirectoryHandle, path: string, create = false) {
  const parts = path.split("/"), name = parts.pop()!;
  return (await directory(root, parts, create)).getFileHandle(name, { create });
}
const openFile = async (root: FileSystemDirectoryHandle, path: string) => { const handle = await fileHandle(root, path).catch(missing); return handle && handle.getFile().catch(missing); };
async function removeFile(root: FileSystemDirectoryHandle, path: string) {
  const parts = path.split("/"), name = parts.pop()!;
  try { await (await directory(root, parts)).removeEntry(name); } catch (error) { missing(error); }
}
/** The browser writes into a hidden file and gives it the final name at the end. An interrupted new file stays empty, and an empty file is not a copy. */
async function createPending(root: FileSystemDirectoryHandle, path: string): Promise<PendingFile> {
  const output = await (await fileHandle(root, path, true)).createWritable();
  return {
    write: bytes => output.write(bytes as Uint8Array<ArrayBuffer>),
    finish: () => output.close(),
    async drop() { await output.abort().catch(() => {}); if ((await openFile(root, path))?.size === 0) await removeFile(root, path); },
  };
}

export const browserFolder = (id: string, root: FileSystemDirectoryHandle): ExchangeFolder => ({
  id,
  async list(path) {
    const place = await directory(root, [path]).catch(missing), found = new Map<string, FileFact>();
    if (place) for await (const [name, entry] of (place as Entries).entries()) { const file = entry.kind === "file" && await (entry as FileSystemFileHandle).getFile().catch(missing); if (file) found.set(name, factOf(file)); }
    return found;
  },
  async stat(path) { const file = await openFile(root, path); return file && factOf(file); },
  async read(path) { const file = await openFile(root, path); return file && new Uint8Array(await file.arrayBuffer()); },
  async write(path, data) {
    const output = await createPending(root, path);
    try { await output.write(typeof data === "string" ? new TextEncoder().encode(data) : data); await output.finish(); } catch (error) { await output.drop(); throw error; }
    return factOf((await openFile(root, path))!);
  },
  async move(from, to) {
    // Not every browser can rename a file, so the complete file is copied. The target changes only at the end.
    const source = await (await fileHandle(root, from)).getFile(), output = await createPending(root, to), reader = source.stream().getReader();
    try { for (let part = await reader.read(); !part.done; part = await reader.read()) await output.write(part.value); await output.finish(); } catch (error) { await output.drop(); throw error; }
    const file = (await openFile(root, to))!;
    if (file.size !== source.size) throw new Error("The file is not complete");
    await removeFile(root, from);
    return factOf(file);
  },
  remove: path => removeFile(root, path),
  stream: async path => (await (await fileHandle(root, path)).getFile()).stream(),
  create: path => createPending(root, path),
});

/** Deletes the private copies of recordings by the codes of the recordings. */
export async function removePrivateCopies(root: FileSystemDirectoryHandle, codes: string[]) {
  const place = await directory(root, ["media"]).catch(missing);
  if (place) for (const code of codes) await place.removeEntry(code, { recursive: true }).catch(missing);
}

/** The exchange of the browser library with other devices. exchange-engine.ts owns the rules; this module gives it the files of the browser. */
export function createBrowserExchange({ library, openFolder, privateRoot, player, usualName, iterations }: BrowserExchangeOptions) {
  const copyPath = (code: string, name: string) => `media/${code}/${name}`;
  const device: ExchangeDevice = {
    // A page has no protected storage, so the password is asked after each start.
    secrets: unsupportedDeviceSecrets,
    usualName: () => usualName,
    config: library.config,
    saveConfig: library.saveConfig,
    async openFolder() {
      const place = await openFolder();
      if (!place) return null;
      // A removed folder still has its permission, so its contents are read.
      try { await (place.root as Entries).entries().next(); } catch { return null; }
      return browserFolder(place.id, place.root);
    },
    async readState(name) { const data = await library.privateFile(name); return typeof data === "string" ? new TextEncoder().encode(data) : data; },
    writeState: library.savePrivateFile,
    async saveLibrary() { await player()?.flush(); },
    snapshot: library.deviceSnapshot,
    async fileCodes() { const { live, renamed, deleted } = await library.fileCodes(); return { live: new Set(live), renamed: new Map(Object.entries(renamed)), deleted: new Set(deleted) }; },
    files: library.files,
    async file(id) { const data = await library.file(id); if (!data) throw new Error("The file was removed"); return data; },
    async join(action) { return await player()?.joinDevices(openId => library.join(joined => action(joined, openId))) ?? null; },
    exclusive: navigator.locks ? task => navigator.locks.request("shravanam-library-exchange", task) as ReturnType<typeof task> : undefined,
    media: {
      async recordings() {
        const [items, { renamed }] = await Promise.all([library.mediaFiles(), library.fileCodes()]);
        return { items: items.map(({ name, title, mediaId, original }) => ({ code: name, title, mediaId, original })), renamed: new Map(Object.entries(renamed)) };
      },
      async find(item): Promise<LocalMedia | null> {
        const entry = (await library.recentFiles()).find(recent => recent.id === item.mediaId), handle = entry?.handle;
        if (!handle || await handle.queryPermission({ mode: "read" }) !== "granted") return null;
        const file = await handle.getFile().catch(() => null), extension = file && /\.[^.]+$/.exec(file.name)?.[0];
        if (!file?.size || !extension || !mediaKind(file.name) || file.size !== entry.file.size) return null;
        return { extension, size: file.size, stream: () => file.stream(), async unchanged() { const after = await handle.getFile().catch(() => null); return after?.size === file.size && after.lastModified === file.lastModified; } };
      },
      async has(code, name, size) { const file = await openFile(await privateRoot(), copyPath(code, name)); return Boolean(file?.size && (!size || file.size === size)); },
      create: async (code, name) => createPending(await privateRoot(), copyPath(code, name)),
      async attach(mediaId, code, name) {
        const handle = await fileHandle(await privateRoot(), copyPath(code, name)), file = await handle.getFile();
        await library.attachCopy(mediaId, { name: file.name, size: file.size, lastModified: file.lastModified }, mediaKind(file.name)!, handle as unknown as BrowserFileHandle);
        await player()?.refreshRecent();
      },
    },
  };
  return createExchangeEngine(device, iterations);
}

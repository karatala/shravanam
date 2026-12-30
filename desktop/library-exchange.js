import { createReadStream, renameSync, statSync, utimesSync } from "node:fs";
import { mkdir, open, readdir, readFile, realpath, rename, stat, unlink, utimes } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname, extname, join } from "node:path";
import { Readable } from "node:stream";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { codeFileName, itemCode, originalFile } from "../src/data/db/codes.ts";
import { DatabaseVersionError } from "../src/data/db/schema.ts";
import { unsupportedDeviceSecrets } from "../src/device-secret.ts";
import { createExchangeEngine, deviceNameOf } from "../src/exchange-engine.ts";
import { mediaKind } from "../src/playback.ts";
import { createWebDavConnection } from "../src/webdav-folder.ts";
import { stateFolder } from "./library-tables.js";
import { errorFacts } from "./error-facts.js";

/** @typedef {import("../src/exchange-device.ts").ExchangeDevice} ExchangeDevice */
/** @typedef {import("../src/exchange-device.ts").ExchangeFolder} ExchangeFolder */
/** @typedef {import("../src/exchange-device.ts").PendingFile} PendingFile */
/** A recording with its ready files on this computer. @typedef {import("../src/exchange-device.ts").MediaItem & { files: { path: string, size: number }[] }} DesktopItem */

const missing = (/** @type {unknown} */ error) => { if (errorFacts(error).code !== "ENOENT") throw error; return null; };
/** @param {import("node:fs").Stats} info */
const factOf = info => ({ fact: `${info.size}:${Math.trunc(info.mtimeMs)}`, size: info.size, time: Math.trunc(info.mtimeMs) });
/** @param {string} path */
const streamFile = path => /** @type {ReadableStream<Uint8Array>} */ (/** @type {unknown} */ (Readable.toWeb(createReadStream(path))));
/** Files of a directory with their facts. @param {string} path @returns {Promise<Map<string, import("../src/exchange-device.ts").FileFact>>} */
async function listFiles(path) {
  const found = new Map();
  for (const entry of await readdir(path, { withFileTypes: true }).catch(missing) ?? []) {
    const info = entry.isFile() && await stat(join(path, entry.name)).catch(missing);
    if (info) found.set(entry.name, factOf(info));
  }
  return found;
}
/** @param {string} path @returns {Promise<Uint8Array | null>} */
const readBytes = async path => { const bytes = await readFile(path).catch(missing); return bytes && new Uint8Array(bytes); };
/** A part of a file never gets the final name. @param {string} path @param {string} pending @returns {Promise<PendingFile>} */
async function createPending(path, pending) {
  await mkdir(dirname(path), { recursive: true });
  const output = await open(pending, "w", 0o600);
  return {
    async write(bytes) { await output.writeFile(bytes); },
    async finish() { try { await output.sync(); } finally { await output.close(); } await rename(pending, path); },
    async drop() { await output.close().catch(() => {}); await unlink(pending).catch(() => {}); },
  };
}

/** The folder of the person on the disk. @param {string} root @returns {ExchangeFolder} */
const diskFolder = root => ({
  id: root,
  list: directory => listFiles(join(root, directory)),
  stat: async path => { const info = await stat(join(root, path)).catch(missing); return info && factOf(info); },
  read: path => readBytes(join(root, path)),
  async write(path, data, time) { await mkdir(join(root, dirname(path)), { recursive: true }); await writeFileAtomic(join(root, path), data); if (time) await utimes(join(root, path), time / 1000, time / 1000); return factOf(await stat(join(root, path))); },
  async move(from, to) { await rename(join(root, from), join(root, to)); return factOf(await stat(join(root, to))); },
  async remove(path) { await unlink(join(root, path)).catch(missing); },
  stream: async path => streamFile(join(root, path)),
  create: (path, device) => createPending(join(root, path), `${join(root, path)}.${device}.pending`),
});

/**
 * The exchange of a desktop profile with other devices. src/exchange-engine.ts owns the rules; this module gives it the files of the computer.
 * @param {string} profile
 * @param {{ tables: import("./library-tables.js").OpenTables, media: Pick<Awaited<ReturnType<typeof import("./media.js").createMediaPlayer>>, "joinDevices" | "saveLibrary" | "attachCopy">, secrets?: import("../src/device-secret.ts").DeviceSecretStore, serverSecrets?: import("../src/device-secret.ts").DeviceSecretStore, fetcher?: import("../src/webdav-folder.ts").DavFetch, iterations?: number }} options `secrets` keeps the key of the folder and `serverSecrets` the WebDAV login.
 */
export async function createLibraryExchange(profile, { tables, media, secrets = unsupportedDeviceSecrets, serverSecrets = unsupportedDeviceSecrets, fetcher, iterations }) {
  const statePath = (/** @type {string} */ name) => join(profile, stateFolder, name), copyPath = (/** @type {string} */ code, /** @type {string} */ name) => join(profile, "media", code, name);
  const factHere = (/** @type {string} */ id) => { const info = statSync(join(profile, id), { throwIfNoEntry: false }); return info ? factOf(info).fact : null; };
  /** @type {import("../src/exchange-device.ts").MediaDevice} */
  const mediaDevice = {
    async recordings() {
      const { items, renamed } = tables.mediaFiles();
      return { renamed, items: items.map(item => /** @type {DesktopItem} */ ({ code: codeFileName(itemCode(item.provider, item.ext)), title: item.title, mediaId: tables.mediaId(item.media) ?? null, original: originalFile(item.provider, item.ext), files: item.files })) };
    },
    async find(item) {
      for (const file of /** @type {DesktopItem} */ (item).files) {
        const info = await stat(file.path).catch(() => null);
        if (!info?.isFile() || !info.size || file.size && info.size !== file.size || !mediaKind(file.path)) continue;
        return { extension: extname(file.path), size: info.size, stream: () => streamFile(file.path), async unchanged() { const after = await stat(file.path).catch(() => null); return after?.size === info.size && after.mtimeMs === info.mtimeMs; } };
      }
      return null;
    },
    async has(code, name, size) { const info = await stat(copyPath(code, name)).catch(() => null); return Boolean(info?.isFile() && info.size && (!size || info.size === size)); },
    create: (code, name) => createPending(copyPath(code, name), `${copyPath(code, name)}.pending`),
    attach: (mediaId, code, name) => media.attachCopy(mediaId, copyPath(code, name)),
  };
  /** @type {ExchangeDevice} */
  const device = {
    secrets, media: mediaDevice, webdav: createWebDavConnection(serverSecrets, fetcher),
    usualName: () => deviceNameOf(hostname()),
    config: () => tables.config.read(),
    saveConfig: async changes => { await tables.config.save(changes); },
    async openFolder() {
      try { const root = await realpath(tables.config.read().Sync.Folder); return (await stat(root)).isDirectory() ? diskFolder(root) : null; }
      catch { return null; }
    },
    readState: name => readBytes(statePath(name)),
    writeState: (name, data) => writeFileAtomic(statePath(name), data),
    saveLibrary: async () => { await media.saveLibrary(); },
    snapshot: () => tables.snapshot(),
    fileCodes: () => tables.fileCodes(),
    files: folder => listFiles(join(profile, folder)),
    file: async id => new Uint8Array(await readFile(join(profile, id))),
    join: action => media.joinDevices((library, openId) => action({
      mergeSnapshots(snapshots, openRecording) {
        const { changed, failed } = library.mergeSnapshots(snapshots, openRecording);
        for (const { error } of failed) console.warn("Cannot join the library of another device", errorFacts(error).name);
        return { changed, failed: failed.map(({ device: from, error }) => ({ device: from, version: error instanceof DatabaseVersionError })) };
      },
      fact: factHere,
      move(folder, name, to) { if (to && !factHere(`${folder}/${to}`)) renameSync(join(profile, folder, name), join(profile, folder, to)); else library.removeFiles([{ folder, name }]); },
      acceptFiles(files) {
        const saved = new Set(library.acceptFiles(files.map(({ folder, name, data }) => ({ folder, name, data }))).map(({ folder, name }) => `${folder}/${name}`));
        return files.flatMap(({ folder, name, time }) => { const id = `${folder}/${name}`; if (!saved.has(id)) return []; utimesSync(join(profile, id), time / 1000, time / 1000); return [id]; });
      },
      keepVersions: items => library.keepVersions(items),
      saveShared: shared => library.config.save({ Shared: shared }),
    }, openId)),
  };
  const engine = await createExchangeEngine(device, iterations);
  return { ...engine, folder: () => tables.config.read().Sync.Folder };
}

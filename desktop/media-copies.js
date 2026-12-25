import { mkdir, open, readdir, rename, stat, unlink } from "node:fs/promises";
import { extname, join } from "node:path";
import { createDecryptionStream, createEncryptionStream } from "@karatala/karatala-ts/encryption";
import { codeFileName, itemCode } from "../src/data/db/codes.ts";
import { maxMediaBytes } from "../src/data/media-folder.ts";
import { mediaKind } from "../src/playback.ts";

/** @typedef {import("../src/library-exchange.ts").MediaCopies} MediaCopies */
/** The folder and its key while the exchange can work. @typedef {{ root: string, key: CryptoKey, device: string }} Access */

// The name of a file is not a part of its encryption, so a recording that gets a new code does not need a new copy.
const context = "media", chunkSize = 1024 * 1024;
const missing = error => { if (error.code !== "ENOENT") throw error; return null; };
const problem = {
  copy: title => `Cannot copy "${title}" to the library folder. Check that its file opens, that the folder is available and that its disk has free space, then copy it again. / Не удалось скопировать «${title}» в папку библиотеки. Проверьте, что файл записи открывается, папка доступна и на её диске есть место, затем скопируйте снова.`,
  restore: title => `Cannot use the copy of "${title}" from the library folder. Wait until your sync application finishes, check the free space on this computer, then try again. / Не удалось взять копию «${title}» из папки библиотеки. Дождитесь окончания синхронизации папки, проверьте свободное место на этом компьютере и повторите.`,
};

/**
 * Encrypted copies of audio and video in `media` of the library folder: `media/<code>.<extension>`. STORAGE_PLAN.md section 5 owns the format.
 * One file is copied at a time, beside the exchange and the playback. Copies are never removed or replaced here.
 * @param {string} profile
 * @param {{ tables: import("./library-tables.js").OpenTables, attach: (mediaId: string, path: string) => Promise<unknown>, access: () => Access | null }} options
 */
export function createMediaCopies(profile, { tables, attach, access }) {
  /** @type {MediaCopies["copies"]} */
  let copies = [];
  /** @type {MediaCopies["available"]} */
  let available = [];
  /** @type {MediaCopies["job"]} */
  let job = null;
  let failure = "", cancelled = false;
  /** @type {Promise<unknown>} */
  let work = Promise.resolve();
  const auto = () => tables.config.read().Sync.CopyMedia === "auto";

  /** The recordings by the file name form of their codes, and the first file of each one that is on this device. */
  async function recordings() {
    const { items, renamed } = tables.mediaFiles(), byCode = new Map(items.map(item => [codeFileName(itemCode(item.provider, item.ext)), item]));
    for (const [old, next] of renamed) { const item = byCode.get(next); if (item && !byCode.has(old)) byCode.set(old, item); }
    return byCode;
  }
  /** @param {{ path: string, size: number }[]} files */
  async function localFile(files) {
    for (const file of files) {
      const info = await stat(file.path).catch(() => null);
      if (info?.isFile() && info.size > 0 && (!file.size || info.size === file.size) && mediaKind(file.path)) return { path: file.path, size: info.size, time: info.mtimeMs };
    }
    return null;
  }
  /** Reads the folder and the files of this device again. */
  async function refresh() {
    const place = access();
    if (!place) { copies = []; available = []; return; }
    const byCode = await recordings(), found = [], copied = new Set(), local = new Map();
    for (const item of new Set(byCode.values())) { const file = item.files.length ? await localFile(item.files) : null; if (file) local.set(item, file); }
    for (const entry of await readdir(join(place.root, "media"), { withFileTypes: true }).catch(missing) ?? []) {
      const extension = extname(entry.name), item = entry.isFile() && mediaKind(entry.name) ? byCode.get(entry.name.slice(0, -extension.length)) : undefined, mediaId = item && tables.mediaId(item.media);
      const info = mediaId && await stat(join(place.root, "media", entry.name)).catch(missing);
      if (!item || !mediaId || !info) continue;
      copied.add(item);
      found.push({ name: entry.name, mediaId, title: item.title, size: info.size, here: local.has(item) });
    }
    const order = (first, second) => first.title.localeCompare(second.title);
    copies = found.sort(order);
    available = [...local].flatMap(([item, { size }]) => { const mediaId = copied.has(item) ? undefined : tables.mediaId(item.media); return mediaId ? [{ mediaId, title: item.title, size }] : []; }).sort(order);
  }

  /** Writes a complete new file through `step`. A part of a file never gets the final name. @param {string} source @param {string} target @param {string} pending @param {TransformStream<Uint8Array, Uint8Array>} step */
  async function transfer(source, target, pending, step) {
    const output = await open(pending, "w", 0o600);
    let written = 0;
    try {
      try {
        for await (const bytes of Bun.file(source).stream().pipeThrough(step)) {
          if (cancelled) throw new Error("cancelled");
          await output.writeFile(bytes);
          written += bytes.length;
          if (job) job.bytes = written;
        }
        await output.sync();
      } finally { await output.close(); }
      if (cancelled) throw new Error("cancelled");
      return { written, async finish() { await rename(pending, target); }, async drop() { await unlink(pending).catch(() => {}); } };
    } catch (error) { await unlink(pending).catch(() => {}); throw error; }
  }
  /** @param {Access} place @param {string} mediaId */
  async function copyFile({ root, key, device }, mediaId) {
    const found = [...await recordings()].find(([, item]) => tables.mediaId(item.media) === mediaId), file = found && await localFile(found[1].files);
    if (!found || !file || file.size > maxMediaBytes) throw new Error("No file to copy");
    const [, item] = found, target = join(root, "media", `${codeFileName(itemCode(item.provider, item.ext))}${extname(file.path).toLowerCase()}`);
    if (job) job.total = file.size;
    await mkdir(join(root, "media"), { recursive: true });
    if (await stat(target).catch(missing)) return;
    const result = await transfer(file.path, target, `${target}.${device}.pending`, createEncryptionStream(key, context, { chunkSize }));
    const after = await stat(file.path).catch(() => null);
    // The file changed while it was read, or another device wrote the same copy in the meantime.
    if (after?.size !== file.size || after.mtimeMs !== file.time) { await result.drop(); throw new Error("The file changed"); }
    if (await stat(target).catch(missing)) await result.drop(); else await result.finish();
  }
  /** @param {Access} place @param {string} name */
  async function restoreFile({ root, key }, name) {
    const copy = copies.find(item => item.name === name), extension = extname(name), code = name.slice(0, -extension.length), item = (await recordings()).get(code);
    if (!copy || !item) throw new Error("No copy to use");
    // A file recording is recognized by its name and size, so its copy gets the same name again.
    const size = item.provider === "file" ? Number(/-(\d+)$/.exec(item.ext)?.[1] ?? 0) : 0, folder = join(profile, "media", code), path = join(folder, `${size ? item.ext.replace(/-\d+$/, "") : code}${extension}`);
    if (job) job.total = copy.size;
    await mkdir(folder, { recursive: true, mode: 0o700 });
    if (!await localFile([{ path, size }])) {
      const result = await transfer(join(root, "media", name), path, `${path}.pending`, createDecryptionStream(key, context));
      if (!result.written || size && result.written !== size) { await result.drop(); throw new Error("The copy has another size"); }
      await result.finish();
    }
    await attach(copy.mediaId, path);
  }
  /** Runs one copy. @param {"copy" | "restore"} direction @param {string} title @param {(place: Access) => Promise<void>} action */
  async function run(direction, title, action) {
    const place = access();
    if (!place || job) return;
    job = { direction, title, bytes: 0, total: 0 }; cancelled = false; failure = "";
    try { await action(place); }
    catch (error) { if (!cancelled) { console.error("A media copy failed", error); failure = problem[direction](title); } }
    finally { job = null; await refresh().catch(error => console.error("Cannot read the media copies", error)); }
  }
  const start = task => { work = task().catch(error => console.error("Media copies stopped", error)); };

  return {
    /** @returns {MediaCopies} */
    state: () => ({ auto: auto(), job: job && { ...job }, copies, available, problem: failure }),
    refresh,
    /** @param {string} mediaId */
    copy(mediaId) { const item = available.find(entry => entry.mediaId === mediaId); if (item && !job) start(() => run("copy", item.title, place => copyFile(place, mediaId))); },
    /** @param {string} name */
    restore(name) { const item = copies.find(entry => entry.name === name); if (item && !job) start(() => run("restore", item.title, place => restoreFile(place, name))); },
    /** In automatic mode each file without a copy is copied one time. A failed file waits for the next exchange. */
    copyMissing() {
      if (job || !auto()) return;
      start(async () => {
        const tried = new Set();
        while (auto() && access()) {
          const next = available.find(item => !tried.has(item.mediaId));
          if (!next) return;
          const { mediaId, title } = next;
          tried.add(mediaId);
          await run("copy", title, place => copyFile(place, mediaId));
          if (cancelled) return;
        }
      });
    },
    cancel() { cancelled = true; },
    async close() { cancelled = true; await work; },
  };
}

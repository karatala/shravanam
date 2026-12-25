import { createDecryptionStream, createEncryptionStream } from "@karatala/karatala-ts/encryption";
import { maxMediaBytes } from "./data/media-folder";
import type { ExchangeFolder, FileCodes, LocalMedia, MediaDevice, MediaItem, PendingFile } from "./exchange-device";
import type { MediaCopies } from "./library-exchange";
import { mediaKind } from "./playback";

/** The folder and its key while the exchange can work. */
export type Access = { folder: ExchangeFolder; key: CryptoKey; device: string };

// The name of a file is not a part of its encryption, so a recording that gets a new code does not need a new copy.
const context = "media", chunkSize = 1024 * 1024;
/** The size of an encrypted copy: a header, and a mark after each part. */
export const encryptedSize = (size: number) => 69 + size + 16 * Math.max(1, Math.ceil(size / chunkSize));
const problem = {
  copy: (title: string) => `Cannot copy "${title}" to the library folder. Check that its file opens, that the folder is available and that its disk has free space, then copy it again. / Не удалось скопировать «${title}» в папку библиотеки. Проверьте, что файл записи открывается, папка доступна и на её диске есть место, затем скопируйте снова.`,
  restore: (title: string) => `Cannot use the copy of "${title}" from the library folder. Wait until your sync application finishes, check the free space on this computer, then try again. / Не удалось взять копию «${title}» из папки библиотеки. Дождитесь окончания синхронизации папки, проверьте свободное место на этом компьютере и повторите.`,
};
const extensionOf = (name: string) => /\.[^.]+$/.exec(name)?.[0] ?? "";

/**
 * Encrypted copies of audio and video in `media` of the library folder: `media/<code>.<extension>`. STORAGE_PLAN.md section 5 owns the format.
 * One file is copied at a time, beside the exchange and the playback. A copy is never replaced. It is removed when its recording was deleted for ever, or when the person asks for it.
 */
export function createMediaCopies(media: MediaDevice, { access, auto }: { access: () => Access | null; auto: () => boolean }) {
  let copies: MediaCopies["copies"] = [], available: MediaCopies["available"] = [], job: MediaCopies["job"] = null, failure = "", cancelled = false;
  let work: Promise<unknown> = Promise.resolve();

  /** The recordings by the codes of their copies, also by the old codes. */
  async function recordings() {
    const { items, renamed } = await media.recordings(), byCode = new Map(items.map(item => [item.code, item]));
    for (const [old, next] of renamed) { const item = byCode.get(next); if (item && !byCode.has(old)) byCode.set(old, item); }
    return byCode;
  }
  /** Reads the folder and the files of this device again. */
  async function refresh() {
    const place = access();
    if (!place) { copies = []; available = []; return; }
    const byCode = await recordings(), found: MediaCopies["copies"] = [], copied = new Set<MediaItem>(), local = new Map<MediaItem, LocalMedia>();
    for (const item of new Set(byCode.values())) { const file = await media.find(item); if (file) local.set(item, file); }
    for (const [name, { size }] of await place.folder.list("media")) {
      const item = mediaKind(name) ? byCode.get(name.slice(0, -extensionOf(name).length)) : undefined;
      // An empty file is an interrupted copy.
      if (!item?.mediaId || !size) continue;
      copied.add(item);
      found.push({ name, mediaId: item.mediaId, title: item.title, size, here: local.has(item) });
    }
    const order = (first: { title: string }, second: { title: string }) => first.title.localeCompare(second.title);
    copies = found.sort(order);
    available = [...local].flatMap(([{ mediaId, title }, { size }]) => mediaId && !copies.some(copy => copy.mediaId === mediaId) ? [{ mediaId, title, size }] : []).sort(order);
  }

  /** Removes the copies of recordings that were deleted for ever on any device. The libraries of the other devices must be read before. */
  async function removeDeleted(folder: ExchangeFolder, { deleted }: FileCodes) {
    for (const name of (await folder.list("media")).keys()) if (mediaKind(name) && deleted.has(name.slice(0, -extensionOf(name).length))) await folder.remove(`media/${name}`);
  }

  /** Writes a complete new file through `step`. The caller finishes or drops it. */
  async function transfer(source: ReadableStream<Uint8Array>, output: PendingFile, step: TransformStream<Uint8Array, Uint8Array>) {
    const reader = source.pipeThrough(step as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
    let written = 0;
    try {
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        if (cancelled) throw new Error("cancelled");
        await output.write(part.value);
        written += part.value.length;
        if (job) job.bytes = written;
      }
      if (cancelled) throw new Error("cancelled");
      return written;
    } catch (error) { await reader.cancel().catch(() => {}); await output.drop(); throw error; }
  }
  async function copyFile({ folder, key, device }: Access, mediaId: string) {
    const item = [...(await recordings()).values()].find(entry => entry.mediaId === mediaId), file = item && await media.find(item);
    if (!item || !file || file.size > maxMediaBytes) throw new Error("No file to copy");
    const target = `media/${item.code}${file.extension.toLowerCase()}`;
    if (job) job.total = file.size;
    if ((await folder.stat(target))?.size) return;
    const output = await folder.create(target, device, encryptedSize(file.size));
    await transfer(file.stream(), output, createEncryptionStream(key, context, { chunkSize }) as unknown as TransformStream<Uint8Array, Uint8Array>);
    if (!await file.unchanged()) { await output.drop(); throw new Error("The file changed"); }
    // Another device wrote the same copy in the meantime.
    if ((await folder.stat(target))?.size) await output.drop(); else await output.finish();
  }
  async function restoreFile({ folder, key }: Access, name: string) {
    const copy = copies.find(item => item.name === name), extension = extensionOf(name), code = name.slice(0, -extension.length), item = (await recordings()).get(code);
    if (!copy || !item) throw new Error("No copy to use");
    // A file recording is recognized by its name and size, so its copy gets the same name again.
    const size = item.original?.size ?? 0, target = `${item.original?.name ?? code}${extension}`;
    if (job) job.total = copy.size;
    if (!await media.has(code, target, size)) {
      const output = await media.create(code, target), written = await transfer(await folder.stream(`media/${name}`), output, createDecryptionStream(key, context) as unknown as TransformStream<Uint8Array, Uint8Array>);
      if (!written || size && written !== size) { await output.drop(); throw new Error("The copy has another size"); }
      await output.finish();
    }
    await media.attach(copy.mediaId, code, target);
  }
  /** Runs one copy. */
  async function run(direction: "copy" | "restore", title: string, action: (place: Access) => Promise<void>) {
    const place = access();
    if (!place || job) return;
    job = { direction, title, bytes: 0, total: 0 }; cancelled = false; failure = "";
    try { await action(place); }
    catch (error) { if (!cancelled) { console.error("A media copy failed", error); failure = problem[direction](title); } }
    finally { job = null; await refresh().catch(error => console.error("Cannot read the media copies", error)); }
  }
  const start = (task: () => Promise<void>) => { work = task().catch(error => console.error("Media copies stopped", error)); };

  return {
    state: (): MediaCopies => ({ auto: auto(), job: job && { ...job }, copies, available, problem: failure }),
    refresh, removeDeleted,
    /** The file of the recording on this device stays. */
    async remove(name: string) { const place = access(); if (place && copies.some(copy => copy.name === name)) { await place.folder.remove(`media/${name}`); await refresh(); } },
    copy(mediaId: string) { const item = available.find(entry => entry.mediaId === mediaId); if (item && !job) start(() => run("copy", item.title, place => copyFile(place, mediaId))); },
    restore(name: string) { const item = copies.find(entry => entry.name === name); if (item && !job) start(() => run("restore", item.title, place => restoreFile(place, name))); },
    /** In automatic mode each file without a copy is copied one time. A failed file waits for the next exchange. */
    copyMissing() {
      if (job || !auto()) return;
      start(async () => {
        const tried = new Set<string>();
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

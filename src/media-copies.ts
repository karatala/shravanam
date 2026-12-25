import { createDecryptionStream } from "@karatala/karatala-ts/encryption";
import { ContentHash, hashContent } from "./data/content-identity";
import { decryptedSize, finishReplacements, plainPath, readHead, type FileKinds } from "./folder-file";
import type { ExchangeFolder, FileCodes, LocalMedia, MediaDevice, MediaItem, PendingFile } from "./exchange-device";
import type { MediaCopies } from "./library-exchange";
import { mediaKind } from "./playback";

/** The folder while the exchange can work. Only encrypted copies of earlier versions need the key. */
export type Access = { folder: ExchangeFolder; key: CryptoKey | null; device: string };

const context = "media";
const problem = {
  copy: (title: string) => `Cannot copy "${title}" to the library folder. Check that its file opens, that the folder is available and that its disk has free space, then copy it again. / Не удалось скопировать «${title}» в папку библиотеки. Проверьте, что файл записи открывается, папка доступна и на её диске есть место, затем скопируйте снова.`,
  convert: (title: string) => `Cannot make a usual file from the encrypted copy of "${title}" in the library folder. The copy stays as it is. Check that the folder is available and that its disk has free space for one more copy, then press Sync now. / Не удалось сделать обычный файл из зашифрованной копии «${title}» в папке библиотеки. Копия осталась как была. Проверьте, что папка доступна и на её диске есть место ещё для одной копии, затем нажмите «Обменяться сейчас».`,
  restore: (title: string) => `Cannot use the copy of "${title}" from the library folder. Wait until your sync application finishes, check the free space on this computer, then try again. / Не удалось взять копию «${title}» из папки библиотеки. Дождитесь окончания синхронизации папки, проверьте свободное место на этом компьютере и повторите.`,
};
const maxMediaBytes = 20 * 1024 * 1024 * 1024;
const extensionOf = (name: string) => /\.[^.]+$/.exec(name)?.[0] ?? "";

/**
 * Copies of audio and video in `media` of the library folder: `media/<code>.<extension>`. They are usual files. Encrypted copies of earlier versions become usual files when the key is here. STORAGE_PLAN.md section 5 owns the format.
 * One file is copied at a time, beside the exchange and the playback. A copy is never replaced. It is removed when its recording was deleted for ever, or when the person asks for it.
 */
export function createMediaCopies(media: MediaDevice, { access, auto, kinds }: { access: () => Access | null; auto: () => boolean; kinds: (folder: ExchangeFolder) => FileKinds }) {
  let copies: MediaCopies["copies"] = [], available: MediaCopies["available"] = [], job: MediaCopies["job"] = null, failure = "", cancelled = false;
  let work: Promise<unknown> = Promise.resolve(), encrypted: { name: string; title: string; size: number }[] = [];

  /** The recordings by the codes of their copies, also by the old codes. */
  async function recordings() {
    const { items, renamed } = await media.recordings(), byCode = new Map(items.map(item => [item.code, item]));
    for (const [old, next] of renamed) { const item = byCode.get(next); if (item && !byCode.has(old)) byCode.set(old, item); }
    return byCode;
  }
  /** Reads the folder and the files of this device again. `idle`: no copy is being written, so interrupted replacements can be finished. */
  async function refresh(idle = !job) {
    const place = access();
    if (!place) { copies = []; available = []; encrypted = []; return; }
    const byCode = await recordings(), found: MediaCopies["copies"] = [], copied = new Set<MediaItem>(), local = new Map<MediaItem, LocalMedia>();
    for (const item of new Set(byCode.values())) { const file = await media.find(item); if (file) local.set(item, file); }
    const files = await place.folder.list("media"), kind = kinds(place.folder), coded: typeof encrypted = [];
    if (idle) await finishReplacements(place.folder, "media", files);
    for (const [name, file] of files) {
      if (!mediaKind(name)) continue;
      const { size } = file, item = byCode.get(name.slice(0, -extensionOf(name).length)), locked = await kind.encrypted(`media/${name}`, file);
      if (locked) coded.push({ name, title: item?.title ?? name, size });
      // An empty file is an interrupted copy.
      if (!item?.mediaId || !size) continue;
      copied.add(item);
      found.push({ name, mediaId: item.mediaId, title: item.title, size, here: local.has(item), locked: locked && !place.key });
    }
    const order = (first: { title: string }, second: { title: string }) => first.title.localeCompare(second.title);
    encrypted = coded;
    copies = found.sort(order);
    available = [...local].flatMap(([{ mediaId, title }, { size }]) => mediaId && !copies.some(copy => copy.mediaId === mediaId) ? [{ mediaId, title, size }] : []).sort(order);
  }

  /** Removes the copies of recordings that were deleted for ever on any device. The libraries of the other devices must be read before. */
  async function removeDeleted(folder: ExchangeFolder, { deleted }: FileCodes) {
    for (const name of (await folder.list("media")).keys()) if (mediaKind(name) && deleted.has(name.slice(0, -extensionOf(name).length))) await folder.remove(`media/${name}`);
  }

  /** Writes a complete new file through `step`. The caller finishes or drops it. */
  async function transfer(source: ReadableStream<Uint8Array>, output: PendingFile, hash?: ContentHash) {
    const reader = source.getReader();
    let written = 0;
    try {
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        if (cancelled) throw new Error("cancelled");
        await output.write(part.value);
        hash?.update(part.value);
        written += part.value.length;
        if (job) job.bytes = written;
      }
      if (cancelled) throw new Error("cancelled");
      return written;
    } catch (error) { await reader.cancel().catch(() => {}); await output.drop(); throw error; }
  }
  /** The contents of a copy, also of an encrypted one. */
  async function openCopy({ folder, key }: Access, name: string, locked: boolean) {
    const stream = await folder.stream(`media/${name}`);
    if (!locked) return stream;
    if (!key) { await stream.cancel(); throw new Error("The copy needs the password"); }
    return stream.pipeThrough(createDecryptionStream(key, context) as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  }
  /** Makes a usual file from an encrypted copy. The new file is read back before it replaces the old one. */
  async function convertFile(place: Access, name: string, size: number) {
    const { folder, device } = place, path = `media/${name}`, next = plainPath(path), plain = decryptedSize(size, await readHead(await folder.stream(path), 9)), hash = new ContentHash();
    if (job) job.total = plain * 2;
    const output = await folder.create(next, device, plain), written = await transfer(await openCopy(place, name, true), output, hash);
    if (written !== plain) { await output.drop(); throw new Error("The copy has another size"); }
    await output.finish();
    const same = await hashContent(await folder.stream(next), undefined, bytes => { if (cancelled) throw new Error("cancelled"); if (job) job.bytes = plain + bytes; }) === hash.digest();
    if (!same) throw new Error("The new file is not complete");
    kinds(folder).plain(path, await folder.move(next, path));
  }
  async function copyFile({ folder, device }: Access, mediaId: string) {
    const item = [...(await recordings()).values()].find(entry => entry.mediaId === mediaId), file = item && await media.find(item);
    if (!item || !file || file.size > maxMediaBytes) throw new Error("No file to copy");
    const target = `media/${item.code}${file.extension.toLowerCase()}`;
    if (job) job.total = file.size;
    if ((await folder.stat(target))?.size) return;
    const output = await folder.create(target, device, file.size), written = await transfer(file.stream(), output);
    if (written !== file.size || !await file.unchanged()) { await output.drop(); throw new Error("The file changed"); }
    // Another device wrote the same copy in the meantime.
    if ((await folder.stat(target))?.size) await output.drop(); else await output.finish();
  }
  async function restoreFile(place: Access, name: string) {
    const copy = copies.find(item => item.name === name), extension = extensionOf(name), code = name.slice(0, -extension.length), item = (await recordings()).get(code);
    if (!copy || !item) throw new Error("No copy to use");
    // A file recording is recognized by its name and size, so its copy gets the same name again.
    const size = item.original?.size ?? 0, target = `${item.original?.name ?? code}${extension}`;
    if (job) job.total = copy.size;
    if (!await media.has(code, target, size)) {
      const locked = encrypted.some(item => item.name === name), output = await media.create(code, target), written = await transfer(await openCopy(place, name, locked), output);
      if (!written || !locked && written !== copy.size || size && written !== size) { await output.drop(); throw new Error("The copy has another size"); }
      await output.finish();
    }
    await media.attach(copy.mediaId, code, target);
  }
  /** Runs one copy. */
  async function run(direction: NonNullable<MediaCopies["job"]>["direction"], title: string, action: (place: Access) => Promise<void>) {
    const place = access();
    if (!place || job) return;
    job = { direction, title, bytes: 0, total: 0 }; cancelled = false; failure = "";
    try { await action(place); }
    catch (error) { if (!cancelled) { console.error("A media copy failed", error); failure = problem[direction](title); } }
    // The job ends together with the new lists, so nobody sees the old lists without a job.
    finally { await refresh(true).catch(error => console.error("Cannot read the media copies", error)); job = null; }
  }
  const start = (task: () => Promise<void>) => { work = task().catch(error => console.error("Media copies stopped", error)); };

  return {
    state: (): MediaCopies => ({ auto: auto(), job: job && { ...job }, copies, available, problem: failure }),
    /** The number of encrypted copies that need the password. */
    locked: () => access()?.key ? 0 : encrypted.length,
    refresh, removeDeleted,
    /** The file of the recording on this device stays. */
    async remove(name: string) { const place = access(); if (place && copies.some(copy => copy.name === name)) { await place.folder.remove(`media/${name}`); await refresh(); } },
    copy(mediaId: string) { const item = available.find(entry => entry.mediaId === mediaId); if (item && !job) start(() => run("copy", item.title, place => copyFile(place, mediaId))); },
    restore(name: string) { const item = copies.find(entry => entry.name === name); if (item && !job) start(() => run("restore", item.title, place => restoreFile(place, name))); },
    /** Encrypted copies of earlier versions become usual files. Then, in automatic mode, each file without a copy is copied one time. A failed file waits for the next exchange. */
    copyMissing() {
      if (job || !auto() && !(encrypted.length && access()?.key)) return;
      start(async () => {
        const tried = new Set<string>();
        for (const { name, title, size } of encrypted) {
          if (!access()?.key) break;
          await run("convert", title, place => convertFile(place, name, size));
          if (cancelled) return;
        }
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

import { sourceFileId } from "../src/source-file-id.ts";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdir, open, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { downloaderArguments, findDownloader, resolveSiteFallback, youtubeSource } from "./youtube.js";
import { mediaKind } from "../src/playback.ts";
import { sourceFailure } from "../src/sources.ts";
import { checkedDownloadFacts, parseDownloadFormatFacts } from "../src/download-facts.ts";
import { downloadPreviewPrints, parseDownloadPreview } from "../src/download-preview.ts";
import { mediaCachePolicy, siteListFormat } from "../src/offline-downloads.ts";
import { contentRange, fileVersion, isSiteSource, resolveSite, siteSource } from "./site-media.js";
import { siteMediaExtension } from "../src/sites/resolve.ts";
import { keptLongEnough } from "../src/storage-policy.ts";
import { errorFacts } from "./error-facts.js";
/** @import { DownloadJob, DownloadRecord } from "./types.d.ts" */

/** A download link is a YouTube video or a recording of another site. */
const downloadSource = (/** @type {string} */ url) => { try { return youtubeSource(url); } catch (error) { if (isSiteSource(url)) return siteSource(url); throw error; } };
const maxSiteDownloadBytes = 20 * 1024 ** 3;

/** @import { DownloaderTools, DownloadMedia } from "./types.d.ts" */
/** @param {string} url @param {boolean} audioOnly @param {number} quality @param {AbortSignal} [signal] @param {DownloaderTools} [dependencies] */
export async function previewDownload(url, audioOnly, quality, signal, dependencies = {}) {
  // Site recordings have one original file and no format list, so their size stays unknown until download.
  if (isSiteSource(url)) { downloadFormat(audioOnly, quality); return { url: siteSource(url).url, audioOnly, quality }; }
  const source = youtubeSource(url), format = downloadFormat(audioOnly, quality);
  const executable = await (dependencies.findDownloader ?? findDownloader)();
  const args = [...downloaderArguments(), "--simulate", "--skip-download", "--no-color", "--no-check-formats", "-f", format, ...downloadPreviewPrints.flatMap(template => ["--print", template]), "--", source.url];
  const raw = await new Promise((resolvePreview, reject) => (dependencies.execFile ?? execFile)(executable, args, { signal, timeout: 40000, maxBuffer: 65536, killSignal: "SIGKILL", windowsHide: true, shell: false }, (/** @type {Error | null} */ error, /** @type {string} */ output) => error ? reject(new Error("Cannot read download size. You can still download the selected format. / Не удалось узнать размер. Выбранный формат всё равно можно скачать.")) : resolvePreview(output)));
  return parseDownloadPreview(raw, source.url, audioOnly, quality);
}

export function downloadFormat(/** @type {boolean} */ audioOnly, /** @type {number} */ quality) {
  if (typeof audioOnly !== "boolean" || ![480, 720, 1080].includes(quality)) throw new Error("Choose audio or video up to 480p, 720p or 1080p. / Выберите аудио или видео до 480p, 720p или 1080p.");
  return audioOnly ? mediaCachePolicy.audioFormat : `bestvideo[height<=${quality}][protocol=https]+bestaudio[protocol=https]/best[height<=${quality}][protocol=https]`;
}

export async function checkedDownloadPath(/** @type {string} */ root, /** @type {unknown} */ filename) {
  if (typeof filename !== "string" || isAbsolute(filename) || filename.includes("\0")) throw new Error("Invalid saved download");
  const rootPath = await realpath(root);
  const path = await realpath(resolve(rootPath, filename));
  const metadata = await stat(path);
  if (!path.startsWith(rootPath + sep) || !mediaKind(path) || !metadata.isFile() || metadata.size === 0) throw new Error("Invalid saved download");
  return path;
}

async function inspectDownloadFacts(/** @type {string} */ path, saved = {}, probe = true) {
  const facts = { ...checkedDownloadFacts(saved), bytes: (await stat(path)).size };
  if (!probe) return facts;
  const executable = Bun.which(process.platform === "win32" ? "ffprobe.exe" : "ffprobe");
  if (!executable) return facts;
  try {
    const contents = await new Promise((resolveProbe, reject) => execFile(executable, ["-v", "error", "-show_entries", "stream=codec_type,height,bit_rate:format=duration", "-of", "json", "-i", path], { windowsHide: true, timeout: 3000, maxBuffer: 65536 }, (error, stdout) => error ? reject(error) : resolveProbe(stdout)));
    const metadata = JSON.parse(contents);
    if (!Array.isArray(metadata.streams) || metadata.streams.length > 100) return facts;
    const height = Math.max(0, ...metadata.streams.filter((/** @type {any} */ stream) => stream.codec_type === "video").map((/** @type {any} */ stream) => Number(stream.height) || 0));
    const audioBitrateKbps = Math.max(0, ...metadata.streams.filter((/** @type {any} */ stream) => stream.codec_type === "audio").map((/** @type {any} */ stream) => Number(stream.bit_rate) / 1000 || 0));
    const duration = Number(metadata.format?.duration) || 0;
    Object.assign(facts, checkedDownloadFacts({ height, audioBitrateKbps, duration }));
  } catch { /* A missing probe or unknown track fields must not invalidate a checked copy. */ }
  return facts;
}

export async function findFfmpeg() {
  const binary = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  for (const candidate of [join(dirname(process.execPath), binary), Bun.which(binary), "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"].filter(candidate => candidate !== null)) {
    try { await access(candidate, constants.X_OK); return candidate; }
    catch { /* Try another installed copy. */ }
  }
  throw new Error("Video download needs ffmpeg to join audio and video. Install ffmpeg and add it to PATH, then retry, or choose audio. / Для объединения видео и звука нужен ffmpeg. Установите ffmpeg и добавьте его в PATH, затем повторите попытку или выберите аудио.");
}

/** @param {string} profile @param {DownloadMedia} media @param {() => import("../src/source-file-id.ts").SourceIdRule[]} [idRules] @param {{ resolveSite?: typeof resolveSite }} [dependencies] */
export async function createDownloads(profile, media, idRules = () => [], dependencies = {}) {
  const root = join(profile, "downloads");
  // The library keeps the list. A ready file of the old development profile stays in its own folder.
  const index = media.downloadIndex;
  const folderOf = (/** @type {DownloadRecord} */ record) => record.folder ?? root;
  /** @type {DownloadRecord[]} */
  let records = [];
  /** @type {DownloadJob | null} */
  let active = null;
  let closing = false;
  let factsReady = Promise.resolve();
  try {
    records = index.read().map((/** @type {DownloadRecord} */ entry) => {
      const source = downloadSource(entry.url);
      downloadFormat(entry.audioOnly, entry.quality);
      const id = createHash("sha256").update(`${source.id}\0${entry.audioOnly}\0${entry.quality}`).digest("hex");
      if (entry.id !== id || typeof entry.name !== "string" || entry.name.length > 300 || entry.filename && (isAbsolute(entry.filename) || !entry.filename.startsWith(id + "/") || entry.filename.includes(".."))) throw new Error("Invalid saved download");
      return { id, url: source.url, name: entry.name, audioOnly: entry.audioOnly, quality: entry.quality, filename: entry.filename, ...(entry.folder ? { folder: entry.folder } : {}), status: ["ready", "failed", "queued", "paused"].includes(entry.status) ? entry.status : "interrupted", ...(entry.explicit === true ? { explicit: true } : {}), ...(Number.isSafeInteger(entry.trashedAt) ? { trashedAt: entry.trashedAt } : {}), percent: entry.status === "ready" ? 100 : 0, error: typeof entry.error === "string" && entry.error.length <= 2048 ? entry.error : undefined, ...checkedDownloadFacts(entry) };
    });
  } catch (error) { throw new Error("Cannot read the list of downloads in shravanam.db. Close Shravanam and start it again. If the error stays, restore the library from a backup copy. / Не удалось прочитать список загрузок в shravanam.db. Закройте Shravanam и запустите снова. Если ошибка останется, восстановите библиотеку из резервной копии.", { cause: error }); }
  const persist = async () => index.write(records);
  let refreshedFacts = false;
  for (const record of records.filter((/** @type {DownloadRecord} */ entry) => entry.status === "ready" && entry.filename && !entry.trashedAt)) {
    try {
      const path = await checkedDownloadPath(folderOf(record), record.filename);
      try { await media.registerDownloaded?.(path, record.url, record.name); } catch (error) { console.error(error); }
      const facts = await inspectDownloadFacts(path, record, false);
      if (JSON.stringify(checkedDownloadFacts(record)) !== JSON.stringify(facts)) { Object.assign(record, facts); refreshedFacts = true; }
    } catch { /* Opening still reports a missing or changed completed file. */ }
  }
  if (refreshedFacts) await persist();
  factsReady = (async () => {
    for (const record of records.filter((/** @type {DownloadRecord} */ entry) => entry.status === "ready" && entry.filename && (!entry.audioBitrateKbps || !entry.duration || !entry.audioOnly && !entry.height))) {
      if (closing) break;
      try {
        const facts = await inspectDownloadFacts(await checkedDownloadPath(folderOf(record), record.filename), record);
        if (!closing && record.status === "ready" && JSON.stringify(checkedDownloadFacts(record)) !== JSON.stringify(facts)) { Object.assign(record, facts); await persist(); }
      } catch { /* Optional inspection does not change readiness or interrupt playback. */ }
    }
  })();
  async function run(/** @type {DownloadRecord} */ record, /** @type {DownloadJob} */ job) {
    try {
      await persist();
      const directory = join(root, record.id);
      const source = downloadSource(record.url);
      let finalPath;
      if ("site" in source) {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        finalPath = await downloadSiteFile(record, job, source, directory);
        if (job.cancelled) return;
      // Audio fills the shared stream cache, so bytes that already played are not transferred again. Without a stable cache key, or after a cache failure, yt-dlp downloads as before.
      } else if (record.audioOnly && media.cacheAudio) {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        finalPath = await media.cacheAudio(record.url, (/** @type {string} */ extension, /** @type {string | undefined} */ title) => {
          if (title) record.name = title.slice(0, 300);
          return join(directory, `${sourceFileId(record.url, idRules()) ?? "media"}.${extension}`);
        }, job.abort.signal, (/** @type {number} */ filled, /** @type {number} */ total) => { record.percent = Math.min(99, filled / total * 100); }).catch((/** @type {any} */ error) => { if (!job.cancelled) console.warn("Stream cache download failed; using yt-dlp", error.code ?? error.name); return null; });
        if (job.cancelled) return;
      }
      if (!finalPath) {
      const executable = await findDownloader();
      const ffmpeg = record.audioOnly ? null : await findFfmpeg();
      await mkdir(directory, { recursive: true, mode: 0o700 });
      if (job.cancelled) return;
      const args = [...downloaderArguments(), "--no-simulate", "--no-color", "--newline", "--progress", "--progress-delta", "0.5", "--progress-template", "download:PROGRESS:%(progress._percent_str)s", "--print", "before_dl:TITLE:%(title)j", "--print", "after_move:FILE:%(filepath)j", "--print", "after_move:FACTS:%(height)s|%(abr)s|%(duration)s", "--output", join(directory, (sourceFileId(record.url, idRules()) ?? "media") + ".%(ext)s"), "-f", "site" in source ? siteListFormat : downloadFormat(record.audioOnly, record.quality)];
      if (ffmpeg) args.push("--ffmpeg-location", ffmpeg, "--merge-output-format", "mkv");
      args.push("--", record.url);
      const child = spawn(executable, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32" });
      job.child = child;
      const readLines = (/** @type {import("node:stream").Readable} */ stream) => {
        let buffer = "";
        stream.setEncoding("utf8");
        stream.on("data", (/** @type {string} */ chunk) => {
          buffer += chunk;
          if (buffer.length > 32768) { buffer = ""; stop(job, true); return; }
          let newline;
          while ((newline = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            const progress = /^PROGRESS:\s*([\d.]+)%/.exec(line);
            if (progress) record.percent = Math.min(100, Math.max(0, Number(progress[1])));
            try {
              if (line.startsWith("TITLE:")) { const title = JSON.parse(line.slice(6)); if (typeof title === "string") record.name = title.slice(0, 300); }
              if (line.startsWith("FILE:")) finalPath = JSON.parse(line.slice(5));
              if (line.startsWith("FACTS:")) Object.assign(record, parseDownloadFormatFacts(line));
            } catch { /* Ignore unrelated extractor output. */ }
          }
        });
      };
      readLines(child.stdout);
      readLines(child.stderr);
      const code = await new Promise((resolveExit, reject) => { child.once("error", reject); child.once("close", resolveExit); });
      if (job.cancelled) return;
      if (code !== 0 || typeof finalPath !== "string") throw new Error("Download failed. Check the connection and free space, update yt-dlp, then retry. / Загрузка не завершена. Проверьте подключение и свободное место, обновите yt-dlp и повторите попытку.");
      }
      const filename = relative(root, /** @type {string} */ (finalPath)).split(sep).join("/");
      const checked = await checkedDownloadPath(root, filename);
      if (!checked.startsWith(await realpath(directory) + sep)) throw new Error("Download returned an invalid file");
      record.filename = filename;
      delete record.folder;
      try { await media.registerDownloaded?.(checked, record.url, record.name); } catch (error) { console.error(error); }
      Object.assign(record, await inspectDownloadFacts(checked, record));
      record.status = "ready";
      record.percent = 100;
    } catch (error) {
      if (!job.cancelled) {
        record.status = "failed";
        record.error = errorFacts(error).code === "missing-downloader" ? "Cannot download: yt-dlp was not found. Install yt-dlp or update IINA, then retry. / Не удалось скачать: yt-dlp не найден. Установите yt-dlp или обновите IINA и повторите попытку." : sourceFailure(error);
      }
    } finally {
      if (job.cancelled) record.status = job.next;
      clearTimeout(job.killTimer);
      try { await persist(); }
      catch { record.status = "failed"; record.error = "Cannot save the download list. Check free space and profile write access, then retry. / Не удалось сохранить список загрузок. Проверьте свободное место и доступ для записи, затем повторите попытку."; }
      finally { active = null; pump(); }
    }
  }
  function pump() {
    if (closing || active || queueWrites) return;
    const next = records.find(record => record.status === "queued");
    if (next) start(next);
  }
  function start(/** @type {DownloadRecord} */ record) {
    if (closing || active) throw new Error("Another download is active. Wait or cancel it, then retry. / Другая загрузка ещё идёт. Дождитесь её завершения или отмените её, затем повторите попытку.");
    record.status = "downloading";
    record.percent = 0;
    delete record.height; delete record.audioBitrateKbps; delete record.bytes; delete record.duration;
    delete record.error;
    /** @type {DownloadJob} */
    const job = { record, cancelled: false, next: "interrupted", child: null, done: null, killTimer: undefined, abort: new AbortController() };
    active = job;
    job.done = run(record, job);
  }
  function cancel() {
    if (!active) return;
    const job = active;
    job.cancelled = true;
    stop(job);
    job.killTimer = setTimeout(() => stop(job, true), 3000);
    job.killTimer.unref();
  }
  function stop(/** @type {DownloadJob | null} */ job, force = false) {
    job?.abort?.abort();
    const child = job?.child;
    if (!child?.pid) return;
    if (process.platform === "win32") { execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {}); return; }
    try { process.kill(-child.pid, force ? "SIGKILL" : "SIGTERM"); }
    catch (error) { if (errorFacts(error).code !== "ESRCH") child.kill(force ? "SIGKILL" : "SIGTERM"); }
  }
  let queueWrites = 0;
  /** @type {Promise<unknown>} */
  let enqueueWrites = Promise.resolve();
  // explicit marks a link that the person pasted or chose in Browser; only those may use the yt-dlp site fallback.
  function queueDownloads(/** @type {string[]} */ urls, /** @type {boolean} */ audioOnly, /** @type {number} */ quality, /** @type {boolean} */ restart, explicit = false) {
    if (closing) return Promise.reject(new Error("Download queue is closing"));
    downloadFormat(audioOnly, quality);
    const sources = [...new Set(urls)].map(downloadSource);
    queueWrites++;
    const next = enqueueWrites.then(async () => {
      const added = [];
      /** @type {[DownloadRecord, DownloadRecord["status"]][]} */
      const restarted = [];
      for (const source of sources) {
        const existing = records.find(record => record.url === source.url && record.audioOnly === audioOnly && (audioOnly || record.quality === quality));
        if (existing) {
          if (explicit) existing.explicit = true;
          // The person asks for a file that is in Trash, so it comes back.
          if (restart && existing.trashedAt) await restoreFile(existing);
          if (restart && ["failed", "interrupted", "paused"].includes(existing.status)) { restarted.push([existing, existing.status]); existing.status = "queued"; }
          continue;
        }
        const id = createHash("sha256").update(`${source.id}\0${audioOnly}\0${quality}`).digest("hex");
        /** @type {DownloadRecord} */
        const record = { id, url: source.url, name: ("videoId" in source ? source.videoId : undefined) ?? source.url.split(/[?#]/)[0].split("/").pop() ?? source.url, audioOnly, quality, percent: 0, status: "queued", ...(explicit ? { explicit: true } : {}) };
        added.push(record);
        records.push(record);
      }
      try { await persist(); }
      catch (error) {
        for (const record of added) records.splice(records.indexOf(record), 1);
        for (const [record, status] of restarted) if (record.status === "queued") record.status = status;
        throw error;
      }
    });
    enqueueWrites = next.catch(() => {});
    return next.finally(() => { queueWrites--; pump(); });
  }
  /** The file is used again. A file that is missing now must be downloaded again. */
  async function restoreFile(/** @type {DownloadRecord} */ record) {
    delete record.trashedAt;
    if (record.status !== "ready") return;
    let path;
    try { path = await checkedDownloadPath(folderOf(record), record.filename); }
    catch { record.status = "interrupted"; return; }
    await media.registerDownloaded?.(path, record.url, record.name);
  }
  /** Deletes the own folder of each download. A folder that cannot be deleted now stays in Trash. */
  async function removeFiles(/** @type {DownloadRecord[]} */ chosen) {
    const failed = [];
    for (const record of chosen) {
      try {
        const directory = await realpath(join(folderOf(record), record.id)).catch(error => { if (error.code !== "ENOENT") throw error; return null; });
        if (directory && directory !== join(await realpath(folderOf(record)), record.id)) throw new Error("Not a folder of a download");
        if (directory) await rm(directory, { recursive: true, force: true });
        records = records.filter(entry => entry !== record);
      } catch (error) { console.error("Cannot delete a downloaded file", errorFacts(error).code ?? errorFacts(error).message); record.trashedAt ??= Date.now(); failed.push(record.name); }
    }
    if (chosen.length) await persist();
    if (failed.length) throw new Error(`Cannot delete the file of "${failed[0]}". It stays in Trash. Close the programs that use it, then delete it again. / Не удалось удалить файл «${failed[0]}». Он остался в корзине. Закройте программы, которые его используют, и удалите снова.`);
  }
  /** Runs a change of the list after the earlier ones. */
  function change(/** @type {() => unknown} */ task) {
    const next = enqueueWrites.then(async () => { if (closing) throw new Error("Download queue is closing"); return task(); });
    enqueueWrites = next.catch(() => {});
    return next.finally(pump);
  }
  /** Moves ready files to Trash and back, or deletes files that are in Trash. A file stays on the disk until it is deleted there. @param {"trash" | "restore" | "purge"} action @param {string[]} ids */
  const files = (action, ids) => change(async () => {
    const chosen = records.filter(record => ids.includes(record.id) && (action === "trash" ? record.status === "ready" && !record.trashedAt : record.trashedAt));
    if (action === "purge") return removeFiles(chosen);
    try {
      for (const record of chosen) {
        if (action === "restore") { await restoreFile(record); continue; }
        const path = await checkedDownloadPath(folderOf(record), record.filename).catch(() => null);
        if (path) await media.releaseDownloaded?.(path, record.url);
        record.trashedAt = Date.now();
      }
    } finally { if (chosen.length) await persist(); }
  });
  function removeExpired() {
    const days = media.trashDays?.() ?? 0, ids = records.filter(record => record.trashedAt && keptLongEnough(record.trashedAt, days, Date.now())).map(record => record.id);
    if (ids.length) void files("purge", ids).catch(error => console.error(error.message));
  }
  const cleaning = setInterval(removeExpired, 3_600_000);
  cleaning.unref?.();
  removeExpired();
  /**
   * Downloads one site recording over HTTPS (or HTTP when the site has no working HTTPS) into its private folder. A .part file keeps finished bytes for Retry and
   * media.part.json keeps the size and version of that file, so Retry never joins parts of two different files. The
   * cookie header comes only from the shared site-session policy. The signed media address stays in memory.
   */
  async function downloadSiteFile(/** @type {DownloadRecord} */ record, /** @type {DownloadJob} */ job, /** @type {ReturnType<typeof siteSource>} */ source, /** @type {string} */ directory) {
    const stream = await (dependencies.resolveSite ?? resolveSite)(source, job.abort.signal, { typed: media.typedRecordingUrl?.(source.url) ?? true, fallback: record.explicit ? resolveSiteFallback : undefined });
    if (stream.title) record.name = stream.title.slice(0, 300);
    // yt-dlp joins the parts of such a recording into one file.
    if (stream.list) return null;
    // The site answered only over plain HTTP; the snapshot carries this so the interface can warn.
    if (stream.insecure) record.insecure = true; else delete record.insecure;
    const partPath = join(directory, "media.part"), partFactsPath = join(directory, "media.part.json");
    if ((stream.size ?? 0) > maxSiteDownloadBytes) throw new Error("Download failed: the file is larger than 20 GiB. / Загрузка не удалась: файл больше 20 ГиБ.");
    let offset = 0, saved = /** @type {{ version?: unknown, total?: number }} */ ({});
    try { offset = (await stat(partPath)).size; } catch { /* A new download starts at zero. */ }
    // Playback and this download use the same stored bytes. An older .part file, or a site without a file size, continues below.
    if (!offset && stream.size && media.fillSiteDownload) {
      const destination = join(directory, `${sourceFileId(record.url, idRules()) ?? "media"}.${stream.extension ?? (stream.mediaType === "video" ? "mp4" : "mp3")}`);
      let filled;
      try { filled = await media.fillSiteDownload(source, stream, destination, job.abort.signal, (/** @type {number} */ bytes, /** @type {number} */ total) => { record.percent = Math.min(99, bytes / total * 100); }); }
      catch (error) {
        if (job.cancelled || errorFacts(error).code === "ENOSPC" || errorFacts(error).message.includes(" / ") || String(errorFacts(error).code).startsWith("site-")) throw error;
        console.warn("Site download stopped", errorFacts(error).code ?? errorFacts(error).name);
        throw new Error("Download stopped before the end. Check the connection, then retry; finished bytes are kept. / Загрузка прервалась. Проверьте подключение и повторите; скачанная часть сохранена.");
      }
      if (filled || job.cancelled) return filled ? destination : null;
    }
    try { saved = JSON.parse(await readFile(partFactsPath, "utf8")) ?? {}; } catch { /* An older part has no saved facts. */ }
    /** @type {Record<string, string>} */
    const headers = { "user-agent": "Mozilla/5.0 Shravanam", "accept-encoding": "identity" };
    for (const line of stream.headers) { const split = line.indexOf(":"); headers[line.slice(0, split).toLowerCase()] = line.slice(split + 1).trim(); }
    // The resolver already followed redirects; a new one could carry the cookie to another host, so it fails here.
    const request = (/** @type {Record<string, string>} */ extra) => fetch(stream.url, { signal: job.abort.signal, headers: { ...headers, ...extra }, redirect: "manual" });
    const versionOf = (/** @type {Response} */ answer) => fileVersion(answer.headers);
    let response = await request(offset > 0 ? { range: `bytes=${offset}-`, ...(typeof saved.version === "string" ? { "if-range": saved.version } : {}) } : {});
    let range = response.status === 206 ? contentRange(response.headers.get("content-range")) : null;
    // Continue only when the site sends exactly the next bytes of the same file. Otherwise download it again from the start.
    if (offset > 0 && (response.status === 416 || response.status === 206 && (range?.start !== offset || saved.total && range.total && saved.total !== range.total || saved.version && versionOf(response) && saved.version !== versionOf(response)))) {
      await response.body?.cancel().catch(() => {});
      offset = 0;
      response = await request({});
      range = response.status === 206 ? contentRange(response.headers.get("content-range")) : null;
    }
    if (response.status === 200) offset = 0;
    else if (response.status !== 206 || range?.start !== offset) { await response.body?.cancel().catch(() => {}); throw new Error(`Download failed: the site answered ${response.status}. Open the page in Browser, sign in if needed, then retry. / Загрузка не удалась: сайт ответил ${response.status}. Откройте страницу в Browser, при необходимости войдите и повторите.`); }
    const extension = stream.extension ?? siteMediaExtension(stream.url, response.headers.get("content-type")) ?? (stream.mediaType === "video" ? "mp4" : "mp3");
    // The length of a packed answer is not the length of the file.
    const length = response.headers.get("content-encoding") ? 0 : Number(response.headers.get("content-length") || 0);
    // Without a length in this answer, the size that the resolver saw still shows whether the file is complete.
    const total = range?.total ?? (length ? offset + length : stream.size ?? 0);
    if (total > maxSiteDownloadBytes) { await response.body?.cancel().catch(() => {}); throw new Error("Download failed: the file is larger than 20 GiB. / Загрузка не удалась: файл больше 20 ГиБ."); }
    const version = versionOf(response);
    const output = await open(partPath, offset > 0 ? "a" : "w", 0o600);
    let written = offset;
    try {
      await writeFile(partFactsPath, JSON.stringify({ ...(total ? { total } : {}), ...(version ? { version } : {}) }), { mode: 0o600 });
      for await (const chunk of response.body ?? []) {
        if (job.cancelled) break;
        written += chunk.byteLength;
        if (written > maxSiteDownloadBytes) throw new Error("Download failed: the file is larger than 20 GiB. / Загрузка не удалась: файл больше 20 ГиБ.");
        await output.write(chunk);
        if (total > offset) record.percent = Math.min(99, written / total * 100);
      }
    } finally { await output.close(); }
    if (job.cancelled) return null;
    if (total && written !== total) throw new Error("Download stopped before the end. Check the connection, then retry; finished bytes are kept. / Загрузка прервалась. Проверьте подключение и повторите; скачанная часть сохранена.");
    const finalPath = join(directory, `${sourceFileId(record.url, idRules()) ?? "media"}.${extension}`);
    await rename(partPath, finalPath);
    await rm(partFactsPath, { force: true });
    return finalPath;
  }
  pump();
  return {
    snapshot: () => records.map(({ filename, folder, ...record }) => ({ ...record })),
    async enqueueFeed(/** @type {{ url: string, audioOnly: boolean, quality: number }} */ { url, audioOnly, quality }) { await queueDownloads([url], audioOnly, quality, false); return true; },
    download(/** @type {string} */ url, /** @type {boolean} */ audioOnly, /** @type {number} */ quality) { return queueDownloads([url], audioOnly, quality, true, true); },
    /** The person asked for the whole playlist, so its stopped downloads start again. */
    playlist(/** @type {string[]} */ urls, /** @type {boolean} */ audioOnly, /** @type {number} */ quality) { return queueDownloads(urls, audioOnly, quality, true); },
    /** Changes the order or the state of several downloads as one saved change. */
    control(/** @type {string} */ action, /** @type {string[]} */ ids, beforeId = /** @type {string | null} */ (null)) {
      const next = enqueueWrites.then(async () => {
        if (closing) throw new Error("Download queue is closing");
        const previous = records.map(record => /** @type {const} */ ([record, record.status]));
        const chosen = records.filter(record => ids.includes(record.id));
        if (action === "move") {
          const moving = chosen.filter(record => ["queued", "paused"].includes(record.status) && record.id !== beforeId);
          const rest = records.filter(record => !moving.includes(record));
          const place = beforeId === null ? rest.length : rest.findIndex(record => record.id === beforeId);
          if (place < 0) return;
          records = [...rest.slice(0, place), ...moving, ...rest.slice(place)];
        } else for (const record of chosen) {
          const stopping = action === "pause" || action === "cancel";
          // A download that is still stopping takes the last choice of the person when it ends.
          if (active?.record === record) { if (stopping) { active.next = action === "pause" ? "paused" : "interrupted"; cancel(); } else if (active.cancelled) active.next = "queued"; }
          else if (action === "pause" && record.status === "queued") record.status = "paused";
          else if (action === "cancel" && ["queued", "paused"].includes(record.status)) record.status = "interrupted";
          else if (action === "resume" && ["paused", "failed", "interrupted"].includes(record.status)) record.status = "queued";
        }
        try { await persist(); }
        catch (error) {
          const added = records.filter(record => !previous.some(([entry]) => entry === record));
          records = [...previous.map(([record]) => record), ...added];
          for (const [record, status] of previous) if (active?.record !== record) record.status = status;
          throw error;
        }
      });
      enqueueWrites = next.catch(() => {});
      return next.finally(pump);
    },
    files,
    /** This recording has a download that is not finished, so its stored part must stay. @param {string} sourceId */
    unfinished: sourceId => records.some(record => !record.trashedAt && record.status !== "ready" && downloadSource(record.url).id === sourceId),
    /** The recordings of these addresses were deleted for ever, so their files go too. @param {string[]} urls */
    removeRecordings: urls => change(async () => {
      const ids = new Set(urls.map(url => downloadSource(url).id)), chosen = records.filter(record => ids.has(downloadSource(record.url).id)), job = active;
      if (job && chosen.includes(job.record)) { cancel(); await job.done; }
      await removeFiles(chosen);
    }),
    async retry(/** @type {string} */ id) {
      const record = records.find(entry => entry.id === id);
      if (record && ["interrupted", "failed"].includes(record.status)) await queueDownloads([record.url], record.audioOnly, record.quality, true);
    },
    async cancel(/** @type {string} */ id) {
      const record = records.find(entry => entry.id === id);
      if (record?.status === "downloading" && active) cancel();
      else if (record?.status === "queued" || record?.status === "paused") { record.status = "interrupted"; await persist(); }
    },
    async open(/** @type {string} */ id) {
      const record = records.find(entry => entry.id === id && entry.status === "ready" && !entry.trashedAt);
      if (!record) throw new Error("This download is not ready. Complete or retry it first. / Загрузка ещё не готова. Дождитесь завершения или повторите её.");
      let path;
      try { path = await checkedDownloadPath(folderOf(record), record.filename); }
      catch {
        record.status = "failed";
        record.error = "Cannot find the downloaded file. Restore it in the downloads folder, or retry the download. / Скачанный файл не найден. Верните его в папку downloads или повторите загрузку.";
        await persist();
        throw new Error(record.error);
      }
      await media.openDownloaded(path, record.url, record.audioOnly, record.name);
    },
    /** The checked path of a ready download of this address (audio or video), for transcription. @param {string} url */
    async localCopy(url) {
      const id = downloadSource(url).id;
      for (const record of records.filter(entry => entry.status === "ready" && !entry.trashedAt && downloadSource(entry.url).id === id)) {
        const path = await checkedDownloadPath(folderOf(record), record.filename).catch(() => null);
        if (path) return path;
      }
      return null;
    },
    /** A ready copy for playback of this address. Watch needs a video file; Listen takes the audio file first. @param {string} url @param {boolean} audioOnly */
    async playableCopy(url, audioOnly) {
      const id = downloadSource(url).id, ready = records.filter(entry => entry.status === "ready" && !entry.trashedAt && downloadSource(entry.url).id === id && (audioOnly || !entry.audioOnly));
      for (const record of ready.sort((left, right) => Number(right.audioOnly) - Number(left.audioOnly))) {
        const path = await checkedDownloadPath(folderOf(record), record.filename).catch(() => null);
        if (path) return { path, title: record.name };
      }
      return null;
    },
    /** The downloads of this address in the shape of the shared transfer queue, for transcriptionWaitStep of src/transcription.ts. @param {string} url */
    jobsOf(url) {
      const id = downloadSource(url).id;
      return records.filter(entry => downloadSource(entry.url).id === id).map(entry => ({ status: entry.trashedAt || entry.status === "interrupted" ? "cancelled" : entry.status, request: { type: "download", url }, bytes: Math.round(entry.percent ?? 0), total: 100 }));
    },
    async close() { closing = true; clearInterval(cleaning); const job = active; cancel(); await enqueueWrites; await job?.done; await factsReady; },
    terminate() { stop(active, true); },
  };
}

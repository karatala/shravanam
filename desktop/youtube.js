import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { metadataOptions, validSubtitleLanguage, commentExtractorArguments, validCoverQuality } from "../src/youtube-library.ts";
import { validImageDataUrl } from "../src/data/model.ts";
import { feedArguments } from "../src/source-feeds.ts";
import { redactLog } from "../src/local-log.ts";
import { mediaCachePolicy, siteListFormat } from "../src/offline-downloads.ts";
import { youtubeAddress } from "../src/youtube-address.ts";
import { errorFacts } from "./error-facts.js";
/** @import { DownloaderTools, YouTubeSource } from "./types.d.ts" */

/** One YouTube video with its private playback key. The shared parser in src/youtube-address.ts owns the accepted link forms. */
export function youtubeSource(/** @type {unknown} */ input) {
  const address = youtubeAddress(input);
  if (!address) throw Object.assign(new Error("Invalid YouTube link"), { code: "youtube-link", mediaName: String(input).slice(0, 200) });
  return { id: createHash("sha256").update(`youtube\0${address.videoId}`).digest("hex"), videoId: address.videoId, url: address.url, start: address.start };
}

export async function findDownloader() {
  const binary = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
  const candidates = [];
  if (process.platform === "darwin") candidates.push("/Applications/IINA.app/Contents/MacOS/youtube-dl", join(homedir(), "Applications/IINA.app/Contents/MacOS/youtube-dl"));
  candidates.push(join(dirname(process.execPath), binary), Bun.which(binary));
  if (process.platform === "darwin") candidates.push("/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp", "/opt/local/bin/yt-dlp");
  for (const candidate of candidates.filter(candidate => candidate !== null)) {
    try { await access(candidate, constants.X_OK); return candidate; }
    catch { /* Try the next installed downloader. */ }
  }
  throw Object.assign(new Error("yt-dlp was not found"), { code: "missing-downloader" });
}

function streamInfo(/** @type {any} */ format, /** @type {Record<string, unknown> | undefined} */ fallbackHeaders) {
  const url = new URL(format.url);
  if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.endsWith(".googlevideo.com") || format.protocol !== "https") throw new Error("Unsupported stream address");
  const headers = Object.entries(format.http_headers ?? fallbackHeaders ?? {}).map(([name, value]) => {
    if (!/^[A-Za-z0-9-]+$/.test(name) || typeof value !== "string" || /[\r\n\0]/.test(value)) throw new Error("Invalid stream headers");
    return `${name}: ${value}`;
  });
  // formatId, size and extension name and type the shared stream cache entry (media-cache.js); each stays absent when yt-dlp does not report it.
  const formatId = typeof format.format_id === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(format.format_id) ? format.format_id : undefined;
  const size = Number.isSafeInteger(format.filesize) && format.filesize > 0 ? format.filesize : undefined;
  const extension = typeof format.ext === "string" && /^[a-z0-9]{2,5}$/.test(format.ext) ? format.ext : undefined;
  return { url: url.href, headers, ...(formatId ? { formatId } : {}), ...(size ? { size } : {}), ...(extension ? { extension } : {}) };
}

function installedRuntimeArguments() {
  const args = [];
  // Enable installed runtimes only. Never download a runtime or helper code.
  for (const runtime of ["node", "bun"]) {
    const executablePath = Bun.which(runtime);
    if (executablePath) args.push("--js-runtimes", `${runtime}:${executablePath}`);
  }
  return args;
}

export function downloaderArguments() {
  return ["--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-playlist", "--socket-timeout", "15", "--retries", "1", "--extractor-retries", "1", ...installedRuntimeArguments()];
}

/** @param {string} url @param {number} offset @param {AbortSignal} [signal] @param {DownloaderTools} [dependencies] @returns {Promise<string>} */
export async function extractFeed(url, offset, signal, dependencies = {}) {
  const options = feedArguments(url, offset, dependencies.titleLanguage);
  const executable = await (dependencies.findDownloader ?? findDownloader)();
  const args = [...(dependencies.runtimeArguments ?? installedRuntimeArguments)(), ...options];
  return new Promise((resolveFeed, reject) => (dependencies.execFile ?? execFile)(executable, args, { signal, timeout: 60000, killSignal: "SIGKILL", maxBuffer: 2 * 1024 * 1024, windowsHide: true, shell: false }, (/** @type {Error | null} */ error, /** @type {string} */ output) => error ? reject(error) : resolveFeed(output)));
}

/** @param {YouTubeSource} source @param {boolean} audioOnly @param {AbortSignal} [signal] */
export function resolveYouTube(source, audioOnly, signal) { return resolveStreams(source, audioOnly ? "audio" : "watch", signal); }

/** @param {YouTubeSource} source @param {AbortSignal} [signal] */
export function resolveYouTubeVideo(source, signal) { return resolveStreams(source, "video", signal); }

/** Tries the sizes of the chosen quality from the largest; a missing, wrong or too large reply goes to the next size. One 8-second deadline covers all tries. @param {string} videoId @param {AbortSignal} [signal] */
export async function fetchYouTubeCover(videoId, signal, fetchImage = fetch, quality = "normal") {
  if (!/^[\w-]{11}$/.test(videoId)) return null;
  const abort = signal ? AbortSignal.any([signal, AbortSignal.timeout(metadataOptions.artwork.timeoutMs)]) : AbortSignal.timeout(metadataOptions.artwork.timeoutMs);
  for (const template of metadataOptions.artwork.urlTemplates[validCoverQuality(quality) ? quality : "normal"]) {
    if (abort.aborted) return null;
    const found = await fetchCoverOnce(template.replace("{id}", videoId), abort, fetchImage);
    if (found) return found;
  }
  return null;
}

/** @param {string} address @param {AbortSignal} abort @param {typeof fetch} fetchImage */
async function fetchCoverOnce(address, abort, fetchImage) {
  let reader;
  try {
    const response = await fetchImage(address, { signal: abort, redirect: "error" });
    if (!response.body) return null;
    reader = response.body.getReader();
    if (!response.ok || Number(response.headers.get("content-length")) > metadataOptions.artwork.maxBytes) return null;
    const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return null;
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > metadataOptions.artwork.maxBytes) return null;
      chunks.push(value);
    }
    const dataUrl = `data:${type};base64,${Buffer.concat(chunks).toString("base64")}`;
    return validImageDataUrl(dataUrl) ? dataUrl : null;
  } catch { return null; }
  finally { if (reader) await reader.cancel().catch(() => {}); }
}

/** @param {string} url @param {string} language @param {AbortSignal} [signal] @param {{ comments?: boolean, limit?: number }} [request] @param {DownloaderTools} [dependencies] */
export async function extractLibraryMetadata(url, language, signal, request = {}, dependencies = {}) {
  const source = youtubeSource(url);
  if (!validSubtitleLanguage(language)) throw new Error("Enter a subtitle language such as ru or en. / Укажите язык субтитров, например ru или en.");
  const executable = await (dependencies.findDownloader ?? findDownloader)();
  const directory = await mkdtemp(join(dependencies.temporaryRoot ?? tmpdir(), "shravanam-subs-"));
  const diagnostics = [];
  try {
    const values = { ...metadataOptions.values, ...(request.comments ? { "--print": metadataOptions.comments.print } : {}) };
    const comments = request.comments ? [...metadataOptions.comments.flags, "--extractor-args", commentExtractorArguments(request.limit ?? 50)] : [];
    const options = (/** @type {boolean} */ caption) => [...metadataOptions.flags, ...Object.entries(values).flat(), ...installedRuntimeArguments(), ...comments, ...(caption ? metadataOptions.captionFlags : []), "--sub-langs", language.toLowerCase() === "en" ? language : language + ",en", "-P", directory, "--", source.url];
    const execute = (/** @type {boolean} */ caption) => new Promise((resolveMetadata, reject) => (dependencies.execFile ?? execFile)(executable, options(caption), { signal, timeout: caption ? 15000 : 40000, killSignal: "SIGKILL", maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (/** @type {Error | null} */ problem, /** @type {string} */ output, /** @type {string} */ stderr) => {
      if (problem) reject(Object.assign(new Error("Cannot load YouTube materials. / Не удалось загрузить материалы YouTube."), {diagnostic: redactLog(stderr || problem.message)}));
      else resolveMetadata(output);
    }));
    const result = JSON.parse(await execute(false));
    if (result.id !== source.videoId) throw new Error("Unexpected YouTube source");
    if (request.comments) return { videoId: result.id, chapters: [], subtitles: null, comments: Array.isArray(result.comments) ? result.comments.slice(0, request.limit ?? 50) : [] };
    let captionFailed = false;
    try { await execute(true); } catch (problem) { if (signal?.aborted) throw problem; captionFailed = true; diagnostics.push("Subtitles: " + (problem instanceof Error && "diagnostic" in problem && problem.diagnostic || errorFacts(problem).message)); }
    let subtitles = null, subtitleLanguage = language;
    for (const [candidate, extension] of [...new Set([language, "en"])].flatMap(code => [[code, "srt"], [code, "vtt"]])) {
      const path = join(directory, "track." + candidate + "." + extension);
      try {
        if ((await stat(path)).size > 1000000) throw new Error("Subtitles exceed the 1 MB limit");
        subtitles = await readFile(path, "utf8"); subtitleLanguage = candidate; break;
      } catch (problem) { if (errorFacts(problem).code !== "ENOENT") { captionFailed = true; diagnostics.push("Subtitles: " + redactLog(errorFacts(problem).message)); } }
    }
    const thumbnail = await (dependencies.fetchCover ?? fetchYouTubeCover)(source.videoId, signal);
    return { videoId: result.id, chapters: result.chapters ?? [], duration: result.duration, description: typeof result.description === "string" ? result.description.slice(0, 1000000) : "", subtitles, subtitleLanguage, thumbnail, acquisition: {subtitles: subtitles !== null ? "ready" : captionFailed ? "failed" : "missing", cover: thumbnail ? "ready" : "missing"}, diagnostics };
  } finally { await rm(directory, { recursive: true, force: true }); }
}

/** A usual file first. Some sites, for example SoundCloud, give only a list of parts (HLS): the player reads it, and yt-dlp joins the parts of a download. */
const siteStreamFormat = "bestaudio[protocol=https]/best[protocol=https]/" + siteListFormat;

/**
 * Last attempt for a page of an unknown site that the person pasted or chose to download themselves, after the site
 * parsers, RSS, JSON-LD and audio tags found no media. Never call it for subscriptions or other automatic work.
 * yt-dlp gets no cookies; the stream address and headers stay in memory.
 * @param {string} url @param {AbortSignal} [signal] @param {DownloaderTools} [dependencies]
 */
export async function resolveSiteFallback(url, signal, dependencies = {}) {
  if (typeof url !== "string" || url.length > 2048 || !/^https:\/\/[A-Za-z0-9.-]+\/[^\s#]*$/.test(url)) throw new Error("Invalid site link");
  const executable = await (dependencies.findDownloader ?? findDownloader)();
  const args = [...(dependencies.arguments ?? downloaderArguments)(), "--skip-download", "--dump-single-json", "-f", siteStreamFormat, "--", url];
  const stdout = await new Promise((resolveOutput, reject) => (dependencies.execFile ?? execFile)(executable, args, { signal, timeout: 60000, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024, windowsHide: true, shell: false }, (/** @type {(Error & { code?: unknown }) | null} */ error, /** @type {string} */ output) => error ? reject(Object.assign(new Error("Site extraction failed"), { code: error.code === "missing-downloader" ? error.code : undefined })) : resolveOutput(output)));
  const info = JSON.parse(stdout);
  if (!info || info._type === "playlist" || info.is_live || info.live_status === "is_upcoming") throw new Error("Unsupported site media");
  const format = info.requested_formats?.find((/** @type {any} */ entry) => entry.acodec && entry.acodec !== "none") ?? info;
  const address = new URL(format.url);
  if (address.protocol !== "https:" || address.username || address.password) throw new Error("Unsupported stream address");
  const headers = Object.entries(format.http_headers ?? info.http_headers ?? {}).filter(([name]) => name.toLowerCase() !== "cookie").map(([name, value]) => {
    if (!/^[A-Za-z0-9-]+$/.test(name) || typeof value !== "string" || /[\r\n\0]/.test(value)) throw new Error("Invalid stream headers");
    return `${name}: ${value}`;
  });
  const hasVideo = Boolean(format.vcodec && format.vcodec !== "none");
  return { url: address.href, headers, title: typeof info.title === "string" ? info.title.slice(0, 300) : "", duration: Number.isFinite(info.duration) ? info.duration : undefined, mediaType: hasVideo ? "video" : "audio", extension: typeof format.ext === "string" && /^[a-z0-9]{2,5}$/.test(format.ext) ? format.ext : null, ...(String(format.protocol).startsWith("m3u8") ? { list: true } : {}) };
}

async function resolveStreams(/** @type {YouTubeSource} */ source, /** @type {"audio" | "video" | "watch"} */ mode, /** @type {AbortSignal | undefined} */ signal) {
  const audioOnly = mode === "audio";
  const videoOnly = mode === "video";
  const executable = await findDownloader();
  // Metadata can contain streams that already return 403. Check selected formats before handing them to mpv.
  const format = audioOnly ? mediaCachePolicy.audioFormat : videoOnly ? "bestvideo[protocol=https]/best[protocol=https]" : "bestvideo[protocol=https]+bestaudio[protocol=https]/best[protocol=https]";
  const args = [...downloaderArguments(), "--check-formats", "--skip-download", "--dump-single-json", "-f", format, "-S", "res:1080,vcodec:h264", "--", source.url];
  try {
    const stdout = await new Promise((resolve, reject) => {
      execFile(executable, args, { signal, timeout: 60000, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (error, output) => {
        // Do not log signed stream URLs or the full metadata response.
        if (error) reject(new Error("YouTube extraction failed")); else resolve(output);
      });
    });
    const info = JSON.parse(stdout);
    if (info.id !== source.videoId || info._type === "playlist") throw new Error("Unexpected source");
    if (info.is_live || info.live_status === "is_upcoming") throw Object.assign(new Error("Live streams are not supported yet"), { code: "youtube-live" });
    const formats = info.requested_formats ?? [info];
    const primary = audioOnly ? formats.find((/** @type {any} */ format) => format.acodec && format.acodec !== "none") : formats.find((/** @type {any} */ format) => format.vcodec && format.vcodec !== "none");
    if (!primary) throw new Error("No usable media stream");
    const audio = !audioOnly && !videoOnly && primary.acodec === "none" ? formats.find((/** @type {any} */ format) => format.acodec && format.acodec !== "none") : null;
    if (!audioOnly && !videoOnly && primary.acodec === "none" && !audio) throw new Error("No audio stream");
    return { ...streamInfo(primary, info.http_headers), hasVideo: Boolean(primary.vcodec && primary.vcodec !== "none"), audio: audio ? streamInfo(audio, info.http_headers) : null, title: typeof info.title === "string" ? info.title.slice(0, 300) : source.videoId, chapters: Array.isArray(info.chapters) ? info.chapters.slice(0, 2000) : [], description: typeof info.description === "string" ? info.description.slice(0, 1000000) : "" };
  } catch (error) {
    throw Object.assign(new Error("Cannot open YouTube media"), { code: errorFacts(error).code === "youtube-live" ? errorFacts(error).code : "youtube", mediaName: source.url });
  }
}

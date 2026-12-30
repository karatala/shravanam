import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { expiredCache } from "../src/storage-policy.ts";
import { contentRange } from "./site-media.js";
import { errorFacts } from "./error-facts.js";
/** @import { ByteRange, CacheEntry, OpenEntry, CachedStream, RenewStream } from "./types.d.ts" */

/**
 * One private byte store per recording and format (YouTube and other sites), shared by playback and audio downloads (FEATURE_PLAN "Unified streaming, cache and downloads").
 * mpv reads a loopback address of this owner; missing ranges come from the signed stream address in 10 MiB requests and are written to the store
 * while they play. An audio download fills the same entry and copies it out, so bytes that already played are not transferred again. Signed
 * addresses and headers stay in memory; the private index keeps keys, lengths, filled ranges and the facts that playback without a network needs.
 */
export const mediaCacheBounds = { chunkBytes: 10 * 1024 * 1024, readBytes: 1024 * 1024, headBytes: 64 * 1024, maxEntryBytes: 20 * 1024 ** 3, maxLimitBytes: 256 * 1024 ** 3, refreshes: 2 };
/** @type {Record<string, string>} */
const contentTypes = { m4a: "audio/mp4", mp4: "audio/mp4", webm: "audio/webm", opus: "audio/ogg", ogg: "audio/ogg", mp3: "audio/mpeg" };

/** The key of a stored stream. The recording ID is a YouTube video ID or the private 64-character ID of a site recording. @param {string} recordingId @param {string} formatId @param {number} length */
export function mediaCacheKey(recordingId, formatId, length) {
  const kind = /^[\w-]{11}$/.test(recordingId) ? "yt" : /^[a-f0-9]{64}$/.test(recordingId) ? "site" : null;
  if (!kind || !/^[A-Za-z0-9_-]{1,32}$/.test(formatId) || !Number.isSafeInteger(length) || length <= 0) return null;
  return `${kind}:${recordingId}:${formatId}:${length}`;
}
/** Facts of a recording that has no fresh address: enough to open it from the store. Never an address of the media or a header. */
function storedFacts(/** @type {any} */ value) {
  return {
    title: typeof value.title === "string" ? value.title.slice(0, 300) : "",
    ...(typeof value.page === "string" && /^https:\/\/\S{1,2048}$/.test(value.page) ? { page: value.page } : {}),
    ...(["audio", "video"].includes(value.mediaType) ? { mediaType: value.mediaType } : {}),
    ...(value.hasVideo === true ? { hasVideo: true } : {}),
  };
}

/** Adds [start, end) to sorted, merged ranges. */
export function addRange(/** @type {ByteRange[]} */ ranges, /** @type {number} */ start, /** @type {number} */ end) {
  /** @type {ByteRange[]} */
  const result = [];
  let next = [start, end];
  for (const range of ranges) {
    if (range[1] < next[0] || range[0] > next[1]) result.push(range);
    else next = [Math.min(range[0], next[0]), Math.max(range[1], next[1])];
  }
  result.push(next);
  return result.sort((first, second) => first[0] - second[0]);
}

/** The filled end of the range that contains position, or position when it is not filled. */
export function filledEnd(/** @type {ByteRange[]} */ ranges, /** @type {number} */ position) { return ranges.find((/** @type {ByteRange} */ range) => range[0] <= position && position < range[1])?.[1] ?? position; }
/** The start of the next filled range after position, or length. */
export function nextFilled(/** @type {ByteRange[]} */ ranges, /** @type {number} */ position, /** @type {number} */ length) { return ranges.find((/** @type {ByteRange} */ range) => range[0] > position)?.[0] ?? length; }
const filledBytes = (/** @type {ByteRange[]} */ ranges) => ranges.reduce((/** @type {number} */ sum, /** @type {ByteRange} */ range) => sum + range[1] - range[0], 0);
/** The filled ranges as shares of the file (0 to 1) for the timeline. Gaps under half a percent are joined, so the list stays short. @param {number[][]} ranges @param {number} length */
export function savedShares(ranges, length) {
  /** @type {[number, number][]} */
  const shares = [];
  for (const [start, end] of ranges) {
    const last = shares.at(-1), from = Math.round(start / length * 1000) / 1000, to = Math.round(end / length * 1000) / 1000;
    if (last && from - last[1] <= 0.005) last[1] = Math.max(last[1], to); else shares.push([from, to]);
  }
  return shares;
}

/** @param {string} profile @param {{ fetch?: (url: string, options: RequestInit) => Promise<Response>, limitBytes?: number, keepDays?: number, inUse?: (recordingId: string) => boolean, retryWaits?: number[], saveLimit?: (bytes: number) => unknown }} [options] */
export async function createMediaCache(profile, options = {}) {
  const root = join(profile, "media-cache");
  const indexPath = join(root, "index.json");
  const fetchMedia = options.fetch ?? fetch;
  let limitBytes = options.limitBytes ?? 0, keepDays = options.keepDays ?? 0;
  /** An entry of the recording that is open now stays also when nothing reads it at this moment. */
  const inUse = options.inUse ?? ((/** @type {string} */ recordingId) => false), recordingIdOf = (/** @type {CacheEntry} */ entry) => entry.key.split(":")[1], busy = (/** @type {CacheEntry} */ entry) => Boolean(entry.readers || entry.fills || inUse(recordingIdOf(entry)));
  /** Parts of a download that the person has not finished stay until the person clears the cache. @type {(recordingId: string) => boolean} */
  let unfinished = recordingId => false;
  /** The entries by the name of their folder. @type {Map<string, CacheEntry>} */
  const entries = new Map();
  let saving = Promise.resolve();
  let closing = false;
  await mkdir(root, { recursive: true, mode: 0o700 });
  try {
    const saved = JSON.parse(await readFile(indexPath, "utf8"));
    for (const item of Array.isArray(saved) ? saved : []) {
      const dir = directoryName(item.key);
      if (!dir || !Array.isArray(item.ranges) || !Number.isSafeInteger(item.length)) continue;
      const ranges = item.ranges.filter((/** @type {any} */ range) => Array.isArray(range) && Number.isSafeInteger(range[0]) && Number.isSafeInteger(range[1]) && 0 <= range[0] && range[0] < range[1] && range[1] <= item.length).reduce((/** @type {ByteRange[]} */ merged, /** @type {any} */ range) => addRange(merged, range[0], range[1]), []);
      try { if ((await stat(join(root, dir, "data"))).size !== item.length) continue; } catch { continue; }
      entries.set(dir, { key: item.key, length: item.length, extension: typeof item.extension === "string" && /^[a-z0-9]{2,5}$/.test(item.extension) ? item.extension : null, facts: storedFacts(item), ranges, lastUsed: Number(item.lastUsed) || 0, readers: 0, fills: 0, transfers: new Set(), broken: false });
    }
  } catch { /* A missing or damaged index starts an empty store; old data files are replaced on use. */ }
  const retryWaits = options.retryWaits ?? [1000, 3000];
  const token = randomBytes(24).toString("hex");
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 0, fetch: request => serve(request) });

  function directoryName(/** @type {unknown} */ key) { return typeof key === "string" && /^(?:yt:[\w-]{11}|site:[a-f0-9]{64}):[A-Za-z0-9_-]{1,32}:[1-9][0-9]*$/.test(key) ? createHash("sha256").update(key).digest("hex").slice(0, 32) : null; }
  function persist() {
    const contents = JSON.stringify([...entries.values()].map(({ key, length, extension, facts, ranges, lastUsed }) => ({ key, length, extension, ...facts, ranges, lastUsed })));
    const next = saving.then(() => writeFileAtomic(indexPath, contents));
    saving = next.catch(error => console.error("Cannot save the stream cache index", error.code ?? ""));
    return saving;
  }
  const usedBytes = () => [...entries.values()].reduce((sum, entry) => sum + filledBytes(entry.ranges), 0);
  // A new entry waits for the end of a removal, because it can have the same folder.
  let removing = Promise.resolve();
  /** @param {string[]} dirs */
  async function removeEntries(dirs) {
    if (!dirs.length) return;
    for (const dir of dirs) entries.delete(dir);
    const next = removing.then(async () => { for (const dir of dirs) await rm(join(root, dir), { recursive: true, force: true }); });
    removing = next.catch(() => {});
    await next;
    await persist();
  }
  /** Removes the entries that are too old or over the limit. */
  function evict() {
    const files = [...entries].map(([dir, entry]) => ({ dir, bytes: filledBytes(entry.ranges), used: entry.lastUsed, busy: busy(entry) || unfinished(recordingIdOf(entry)) }));
    return removeEntries(expiredCache(files, { keepDays, limitBytes, now: Date.now() }).map(({ dir }) => dir));
  }
  const cleanup = () => { void evict().catch(error => console.error("Cannot clean the stream cache", error.code ?? "")); };
  const cleaning = setInterval(cleanup, 3_600_000);
  cleaning.unref?.();
  cleanup();

  /** Prepares the entry of a resolved stream. refresh returns a new { url, headers } for the same format after the address expired. */
  async function register(/** @type {string} */ key, /** @type {number} */ length, /** @type {CachedStream} */ stream, /** @type {RenewStream} */ refresh, /** @type {string | undefined} */ page) {
    const dir = directoryName(key);
    if (!dir || length > mediaCacheBounds.maxEntryBytes) throw new Error("Invalid stream cache key");
    await removing;
    let entry = entries.get(dir);
    if (!entry || entry.length !== length) {
      await mkdir(join(root, dir), { recursive: true, mode: 0o700 });
      const file = await open(join(root, dir, "data"), "w", 0o600);
      try { await file.truncate(length); } finally { await file.close(); }
      entry = { key, length, extension: stream.extension ?? null, facts: storedFacts({}), ranges: [], lastUsed: Date.now(), readers: 0, fills: 0, transfers: new Set(), broken: false };
      entries.set(dir, entry);
    }
    entry.facts = storedFacts({ ...stream, page });
    await persist();
    entry.source = { url: stream.url, headers: stream.headers ?? [], refresh };
    entry.lastUsed = Date.now();
    return dir;
  }

  /**
   * Reads [start, end) from the upstream address into the store and returns the bytes. A refused (expired) address is renewed at most twice.
   * onPart receives each part as it arrives, so mpv does not wait for the whole request on a slow network.
   */
  async function fetchRange(/** @type {OpenEntry} */ entry, /** @type {string} */ dir, /** @type {number} */ start, /** @type {number} */ end, /** @type {AbortSignal | undefined} */ signal, onPart = /** @type {((part: Uint8Array) => void) | null} */ (null)) {
    const transfer = { start, bytes: 0 };
    entry.transfers.add(transfer);
    try { return await requestRange(entry, dir, start, end, signal, transfer, onPart); } finally { entry.transfers.delete(transfer); }
  }
  /** Asks for a new address of the same stored file. Another version of the file must not continue this one. */
  async function renew(/** @type {OpenEntry} */ entry, /** @type {AbortSignal | undefined} */ signal) {
    const renewed = await /** @type {RenewStream} */ (entry.source.refresh)(signal);
    if (renewed.formatId && renewed.formatId !== entry.key.split(":")[2]) throw Object.assign(new Error("The stream has another format now"), { code: "stream-cache" });
    entry.source = { ...entry.source, url: renewed.url, headers: renewed.headers ?? [] };
  }
  async function requestRange(/** @type {OpenEntry} */ entry, /** @type {string} */ dir, /** @type {number} */ start, /** @type {number} */ end, /** @type {AbortSignal | undefined} */ signal, /** @type {{ start: number, bytes: number }} */ transfer, /** @type {((part: Uint8Array) => void) | null} */ onPart) {
    const isSite = entry.key.startsWith("site:");
    // A site address can also expire with "sign in", "not found" or a redirect to a page.
    const expired = (/** @type {number} */ status) => status === 403 || status === 410 || isSite && (status === 401 || status === 404 || status >= 300 && status < 400);
    for (let attempt = 0; ; attempt++) {
      // A recording that was opened from the store has no address until the first missing range.
      if (!entry.source.url) await renew(entry, signal);
      /** @type {Record<string, string>} */
      const headers = { "accept-encoding": "identity", ...(isSite ? { "user-agent": "Mozilla/5.0 Shravanam" } : {}), range: `bytes=${start}-${end - 1}` };
      for (const line of entry.source.headers) { const split = line.indexOf(":"); if (split > 0) headers[line.slice(0, split).trim().toLowerCase()] = line.slice(split + 1).trim(); }
      // The resolver already followed the redirects of a site; a new one could carry its cookie to another host.
      const response = await fetchMedia(/** @type {string} */ (entry.source.url), { headers, signal, ...(isSite ? { redirect: "manual" } : {}) });
      if (expired(response.status) && attempt < mediaCacheBounds.refreshes && entry.source.refresh) {
        await response.body?.cancel().catch(() => {});
        await renew(entry, signal);
        continue;
      }
      const range = response.status === 206 ? contentRange(response.headers.get("content-range")) : null;
      if (response.status !== 206 && !(response.status === 200 && start === 0) || range && (range.start !== start || range.total && range.total !== entry.length)) { await response.body?.cancel().catch(() => {}); throw Object.assign(new Error(`Stream answered ${response.status}`), { code: "stream-cache" }); }
      const bytes = new Uint8Array(end - start);
      let written = 0;
      const reader = /** @type {ReadableStream<Uint8Array>} */ (response.body).getReader();
      try {
        while (written < bytes.length) {
          const { done, value } = await reader.read();
          if (done) break;
          const part = value.subarray(0, bytes.length - written);
          bytes.set(part, written);
          written += part.length;
          transfer.bytes = written;
          onPart?.(part);
        }
      } catch (error) { if (!written) throw error; /* The bytes that came before the network was lost, or before a jump, stay in the store. */ }
      finally { await reader.cancel().catch(() => {}); }
      if (written === 0) throw Object.assign(new Error("Stream returned no bytes"), { code: "stream-cache" });
      try {
        const file = await open(join(root, dir, "data"), "r+");
        try { await file.write(bytes, 0, written, start); } finally { await file.close(); }
      } catch (error) {
        // Playback already has these bytes, so a full disk must not stop it. A download needs the file.
        if (!onPart) throw error;
        console.warn("Cannot write to the stream cache", errorFacts(error).code ?? "");
        return bytes.subarray(0, written);
      }
      entry.ranges = addRange(entry.ranges, start, start + written);
      entry.lastUsed = Date.now();
      void persist();
      return bytes.subarray(0, written);
    }
  }

  async function readStored(/** @type {string} */ dir, /** @type {number} */ start, /** @type {number} */ end) {
    const bytes = new Uint8Array(end - start);
    const file = await open(join(root, dir, "data"), "r");
    try { const { bytesRead } = await file.read(bytes, 0, bytes.length, start); return bytes.subarray(0, bytesRead); } finally { await file.close(); }
  }

  /** Reads the next missing range for playback. A short loss of the network gets two more attempts. */
  async function fetchMissing(/** @type {OpenEntry} */ entry, /** @type {string} */ dir, /** @type {number} */ start, /** @type {AbortSignal} */ signal, /** @type {(part: Uint8Array) => void} */ onPart) {
    for (let attempt = 0; ; attempt++) {
      try { return await fetchRange(entry, dir, start, Math.min(nextFilled(entry.ranges, start, entry.length), start + mediaCacheBounds.chunkBytes, entry.length), signal, onPart); }
      catch (error) {
        if (signal.aborted || closing || attempt >= retryWaits.length || !entry.source.url || errorFacts(error).code === "stream-cache") throw error;
        await Bun.sleep(retryWaits[attempt]);
      }
    }
  }

  /** Answers mpv's range requests from the store, filling gaps from the stream. */
  async function serve(/** @type {Request} */ request) {
    const path = new URL(request.url).pathname.split("/");
    const entry = /** @type {OpenEntry | undefined} */ (path[1] === token ? entries.get(path[2] ?? "") : undefined);
    if (!entry?.source || path.length !== 3 || !["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 404 });
    const dir = path[2];
    const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "bytes=0-");
    const start = match ? Number(match[1]) : 0;
    const end = match?.[2] ? Math.min(Number(match[2]) + 1, entry.length) : entry.length;
    if (!match || start >= entry.length || end <= start) return new Response(null, { status: 416, headers: { "content-range": `bytes */${entry.length}` } });
    const headers = { "accept-ranges": "bytes", "content-type": contentTypes[entry.extension ?? ""] ?? "application/octet-stream", "content-length": String(end - start), "content-range": `bytes ${start}-${end - 1}/${entry.length}` };
    if (request.method === "HEAD") return new Response(null, { status: 206, headers });
    const abort = new AbortController();
    let position = start;
    entry.readers++;
    entry.broken = false;
    let released = false;
    const release = () => { if (released) return; released = true; entry.readers--; abort.abort(); cleanup(); };
    const body = new ReadableStream({
      async pull(controller) {
        try {
          if (position >= end || closing) { release(); controller.close(); return; }
          const send = (/** @type {Uint8Array} */ bytes) => { const part = bytes.subarray(0, Math.max(0, end - position)); if (!part.length) return; position += part.length; controller.enqueue(part); };
          const stored = filledEnd(entry.ranges, position);
          if (stored > position) send(await readStored(dir, position, Math.min(stored, end, position + mediaCacheBounds.readBytes)));
          else await fetchMissing(entry, dir, position, abort.signal, (/** @type {Uint8Array} */ part) => send(part.slice()));
        } catch (error) { if (!abort.signal.aborted) entry.broken = true; release(); controller.error(error); }
      },
      cancel() { release(); },
    });
    return new Response(body, { status: 206, headers });
  }

  return {
    /** Turns a resolved YouTube audio stream into a loopback address of the store, or returns the stream unchanged when the cache is off or the stream has no stable key. @template {CachedStream} Stream @param {string} recordingId @param {Stream} stream @param {RenewStream} refresh @returns {Promise<Stream | (Stream & { url: string, headers: string[], cacheKey: string })>} */
    async playable(recordingId, stream, refresh, page = youtubePage(recordingId)) {
      if (closing || limitBytes <= 0 || !stream?.formatId) return stream;
      const length = stream.size ?? await probeLength(stream);
      const key = length && mediaCacheKey(recordingId, stream.formatId, length);
      if (!key) return stream;
      const dir = await register(key, length, stream, refresh, page);
      return { ...stream, url: loopback(dir), headers: [], cacheKey: key };
    },
    /**
     * Opens a recording from the store without asking its site. share is the start position as a part of the whole (0 to 1); without it only a complete copy is given.
     * refresh gets an address when playback reaches a range that is not stored. Null: this device does not have enough of the recording.
     */
    stored(/** @type {string} */ recordingId, /** @type {RenewStream} */ refresh, share = /** @type {number | null} */ (null)) {
      if (closing || limitBytes <= 0) return null;
      const enough = (/** @type {CacheEntry} */ entry) => {
        if (filledBytes(entry.ranges) === entry.length) return true;
        // The place in the file is close to the place in the time, but not equal to it.
        const start = Math.min(entry.length - 1, Math.floor(entry.length * (share ?? 0)));
        return share !== null && filledEnd(entry.ranges, 0) >= Math.min(entry.length, mediaCacheBounds.headBytes) && filledEnd(entry.ranges, start) > start;
      };
      const [dir, entry] = [...entries].filter(([, item]) => recordingIdOf(item) === recordingId && item.facts.title && enough(item)).sort(([, first], [, second]) => filledBytes(second.ranges) / second.length - filledBytes(first.ranges) / first.length)[0] ?? [];
      if (!dir || !entry) return null;
      entry.source = { url: null, headers: [], refresh };
      entry.lastUsed = Date.now();
      const { page, ...facts } = entry.facts;
      return { ...facts, url: loopback(dir), headers: [], audio: null, extension: entry.extension, cacheKey: entry.key };
    },
    /** The last missing range of this stream did not arrive, so its end in the player is not the end of the recording. @param {string | undefined} key */
    broken: key => [...entries.values()].some(entry => entry.key === key && entry.broken),
    /** @param {(recordingId: string) => boolean} callback */
    keepUnfinished(callback) { unfinished = callback; },
    /** Fills every missing byte of the stream (an audio download) and copies the complete entry to destination. onProgress receives filled and total bytes. @param {string} recordingId @param {CachedStream} stream @param {RenewStream} refresh @param {string} destination @param {AbortSignal} [signal] @param {(filled: number, total: number) => void} [onProgress] */
    async fill(recordingId, stream, refresh, destination, signal, onProgress = () => {}, page = youtubePage(recordingId)) {
      const length = stream.size ?? await probeLength(stream, signal);
      const key = stream.formatId && length ? mediaCacheKey(recordingId, stream.formatId, length) : null;
      if (!length || !key) return false;
      const dir = await register(key, length, stream, refresh, page);
      const entry = /** @type {OpenEntry} */ (entries.get(dir));
      entry.fills++;
      try {
        let position = 0;
        while (position < length) {
          if (signal?.aborted) throw Object.assign(new Error("Download cancelled"), { name: "AbortError" });
          const stored = filledEnd(entry.ranges, position);
          if (stored > position) { position = stored; onProgress(filledBytes(entry.ranges), length); continue; }
          await fetchRange(entry, dir, position, Math.min(nextFilled(entry.ranges, position, length), position + mediaCacheBounds.chunkBytes, length), signal);
          onProgress(filledBytes(entry.ranges), length);
        }
        await saving;
        // The download is the copy to keep now. Without a reader the file moves, so a large recording does not need its size twice; an open file on Windows does not move and is copied.
        if (!entry.readers && entry.fills === 1 && !inUse(recordingId)) {
          entries.delete(dir);
          try { await rename(join(root, dir, "data"), destination); await removeEntries([dir]); return true; }
          catch (error) { entries.set(dir, entry); if (errorFacts(error).code === "ENOENT") throw error; }
        }
        await copyFile(join(root, dir, "data"), `${destination}.pending`);
        await rename(`${destination}.pending`, destination);
      } finally { entry.fills--; }
      // The cache keeps the entry only while playback uses it.
      if (!busy(entry)) await removeEntries([dir]);
      return true;
    },
    state: () => ({ limitBytes, usedBytes: usedBytes(), keepDays }),
    /** Stored bytes of each recording, with the bytes of requests that run now, for the cache icon on recording cards. The open and the next recording also have the filled parts of the file for the timeline. */
    streams: () => [...entries.values()].map(entry => ({ url: entry.facts.page ?? youtubePage(recordingIdOf(entry)), bytes: Math.min(entry.length, filledBytes(entry.ranges) + [...entry.transfers].reduce((sum, transfer) => sum + transfer.bytes, 0)), total: entry.length, active: entry.transfers.size > 0, ...(inUse(recordingIdOf(entry)) ? { ranges: savedShares([...entry.transfers].reduce((ranges, transfer) => transfer.bytes ? addRange(ranges, transfer.start, transfer.start + transfer.bytes) : ranges, entry.ranges), entry.length) } : {}) })),
    async setLimit(/** @type {number} */ bytes) {
      if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > mediaCacheBounds.maxLimitBytes) throw new Error("Choose a stream cache size from 0 to 256 GiB. / Выберите размер кэша от 0 до 256 ГиБ.");
      await options.saveLimit?.(bytes);
      limitBytes = bytes;
      await evict();
    },
    /** Entries that were not used for this number of days are removed. 0: no limit of time. @param {number} days */
    async setKeepDays(days) { keepDays = days; await evict(); },
    /** Removes everything except the open recording. */
    clear: () => removeEntries([...entries].flatMap(([dir, entry]) => busy(entry) ? [] : [dir])),
    /** @param {string[]} recordingIds */
    remove: recordingIds => removeEntries([...entries].flatMap(([dir, entry]) => recordingIds.includes(recordingIdOf(entry)) && !busy(entry) ? [dir] : [])),
    async close() { closing = true; clearInterval(cleaning); server.stop(true); await saving; },
  };

  function loopback(/** @type {string} */ dir) { return `http://127.0.0.1:${server.port}/${token}/${dir}`; }
  function youtubePage(/** @type {string} */ recordingId) { return `https://www.youtube.com/watch?v=${recordingId}`; }
  /** @param {CachedStream} stream @param {AbortSignal} [signal] */
  async function probeLength(stream, signal) {
    /** @type {Record<string, string>} */
    const headers = { range: "bytes=0-0" };
    for (const line of stream.headers ?? []) { const split = line.indexOf(":"); if (split > 0) headers[line.slice(0, split).trim().toLowerCase()] = line.slice(split + 1).trim(); }
    try {
      const response = await fetchMedia(stream.url, { headers, signal });
      await response.body?.cancel().catch(() => {});
      const total = Number(/\/(\d+)$/.exec(response.headers.get("content-range") ?? "")?.[1]);
      return response.status === 206 && Number.isSafeInteger(total) && total > 0 ? total : null;
    } catch { return null; }
  }
}

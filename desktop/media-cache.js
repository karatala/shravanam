import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expiredCache } from "../src/storage-policy.ts";

/**
 * One private byte store per YouTube source and format, shared by playback and audio downloads (FEATURE_PLAN "Unified streaming, cache and downloads").
 * mpv reads a loopback address of this owner; missing ranges come from the signed stream address in 10 MiB requests and are written to the store
 * while they play. An audio download fills the same entry and copies it out, so bytes that already played are not transferred again. Signed
 * addresses and headers stay in memory; the private index keeps only keys, lengths and filled ranges.
 */
export const mediaCacheBounds = { chunkBytes: 10 * 1024 * 1024, readBytes: 1024 * 1024, maxEntryBytes: 20 * 1024 ** 3, maxLimitBytes: 256 * 1024 ** 3, refreshes: 2 };
const contentTypes = { m4a: "audio/mp4", mp4: "audio/mp4", webm: "audio/webm", opus: "audio/ogg", ogg: "audio/ogg", mp3: "audio/mpeg" };

export function mediaCacheKey(videoId, formatId, length) {
  if (!/^[\w-]{11}$/.test(videoId) || !/^[A-Za-z0-9_-]{1,32}$/.test(formatId) || !Number.isSafeInteger(length) || length <= 0) return null;
  return `yt:${videoId}:${formatId}:${length}`;
}

/** Adds [start, end) to sorted, merged ranges. */
export function addRange(ranges, start, end) {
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
export function filledEnd(ranges, position) { return ranges.find(range => range[0] <= position && position < range[1])?.[1] ?? position; }
/** The start of the next filled range after position, or length. */
export function nextFilled(ranges, position, length) { return ranges.find(range => range[0] > position)?.[0] ?? length; }
const filledBytes = ranges => ranges.reduce((sum, range) => sum + range[1] - range[0], 0);

export async function createMediaCache(profile, options = {}) {
  const root = join(profile, "media-cache");
  const indexPath = join(root, "index.json");
  const settingsPath = join(root, "settings.json");
  const fetchMedia = options.fetch ?? fetch;
  let limitBytes = options.limitBytes ?? 0, keepDays = options.keepDays ?? 0;
  /** An entry of the recording that is open now stays also when nothing reads it at this moment. */
  const inUse = options.inUse ?? (videoId => false), videoIdOf = entry => entry.key.split(":")[1], busy = entry => Boolean(entry.readers || entry.fills || inUse(videoIdOf(entry)));
  /** dir -> { key, length, extension, ranges, lastUsed, readers, fills, transfers, source? }. transfers holds { bytes } of each request that runs now. */
  const entries = new Map();
  let saving = Promise.resolve();
  let closing = false;
  await mkdir(root, { recursive: true, mode: 0o700 });
  try {
    const saved = JSON.parse(await readFile(indexPath, "utf8"));
    for (const item of Array.isArray(saved) ? saved : []) {
      const dir = directoryName(item.key);
      if (!dir || !Array.isArray(item.ranges) || !Number.isSafeInteger(item.length)) continue;
      const ranges = item.ranges.filter(range => Array.isArray(range) && Number.isSafeInteger(range[0]) && Number.isSafeInteger(range[1]) && 0 <= range[0] && range[0] < range[1] && range[1] <= item.length).reduce((merged, range) => addRange(merged, range[0], range[1]), []);
      try { if ((await stat(join(root, dir, "data"))).size !== item.length) continue; } catch { continue; }
      entries.set(dir, { key: item.key, length: item.length, extension: typeof item.extension === "string" && /^[a-z0-9]{2,5}$/.test(item.extension) ? item.extension : null, ranges, lastUsed: Number(item.lastUsed) || 0, readers: 0, fills: 0, transfers: new Set() });
    }
  } catch { /* A missing or damaged index starts an empty store; old data files are replaced on use. */ }
  // With saveLimit another owner keeps the limit (config.ini), and settings.json is not used.
  if (!options.saveLimit) try {
    const saved = JSON.parse(await readFile(settingsPath, "utf8")).limitBytes;
    if (Number.isSafeInteger(saved) && saved >= 0 && saved <= mediaCacheBounds.maxLimitBytes) limitBytes = saved;
  } catch { /* The default limit applies until the person changes it. */ }
  const token = randomBytes(24).toString("hex");
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 0, fetch: request => serve(request) });

  function directoryName(key) { return typeof key === "string" && /^yt:[\w-]{11}:[A-Za-z0-9_-]{1,32}:[1-9][0-9]*$/.test(key) ? createHash("sha256").update(key).digest("hex").slice(0, 32) : null; }
  function persist() {
    const contents = JSON.stringify([...entries.values()].map(({ key, length, extension, ranges, lastUsed }) => ({ key, length, extension, ranges, lastUsed })));
    const next = saving.then(async () => { await writeFile(`${indexPath}.pending`, contents, { mode: 0o600 }); await rename(`${indexPath}.pending`, indexPath); });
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
    const files = [...entries].map(([dir, entry]) => ({ dir, bytes: filledBytes(entry.ranges), used: entry.lastUsed, busy: busy(entry) }));
    return removeEntries(expiredCache(files, { keepDays, limitBytes, now: Date.now() }).map(({ dir }) => dir));
  }
  const cleanup = () => { void evict().catch(error => console.error("Cannot clean the stream cache", error.code ?? "")); };
  const cleaning = setInterval(cleanup, 3_600_000);
  cleaning.unref?.();
  cleanup();

  /** Prepares the entry of a resolved stream. refresh returns a new { url, headers } for the same format after the address expired. */
  async function register(key, length, stream, refresh) {
    const dir = directoryName(key);
    if (!dir || length > mediaCacheBounds.maxEntryBytes) throw new Error("Invalid stream cache key");
    await removing;
    let entry = entries.get(dir);
    if (!entry || entry.length !== length) {
      await mkdir(join(root, dir), { recursive: true, mode: 0o700 });
      const file = await open(join(root, dir, "data"), "w", 0o600);
      try { await file.truncate(length); } finally { await file.close(); }
      entry = { key, length, extension: stream.extension ?? null, ranges: [], lastUsed: Date.now(), readers: 0, fills: 0, transfers: new Set() };
      entries.set(dir, entry);
      await persist();
    }
    entry.source = { url: stream.url, headers: stream.headers ?? [], refresh };
    entry.lastUsed = Date.now();
    return dir;
  }

  /** Reads [start, end) from the upstream address into the store and returns the bytes. A refused (expired) address is renewed at most twice. */
  async function fetchRange(entry, dir, start, end, signal) {
    const transfer = { bytes: 0 };
    entry.transfers.add(transfer);
    try { return await requestRange(entry, dir, start, end, signal, transfer); } finally { entry.transfers.delete(transfer); }
  }
  async function requestRange(entry, dir, start, end, signal, transfer) {
    for (let attempt = 0; ; attempt++) {
      const headers = { range: `bytes=${start}-${end - 1}` };
      for (const line of entry.source.headers) { const split = line.indexOf(":"); if (split > 0) headers[line.slice(0, split).trim().toLowerCase()] = line.slice(split + 1).trim(); }
      const response = await fetchMedia(entry.source.url, { headers, signal });
      if ((response.status === 403 || response.status === 410) && attempt < mediaCacheBounds.refreshes && entry.source.refresh) {
        await response.body?.cancel().catch(() => {});
        const renewed = await entry.source.refresh(signal);
        entry.source = { ...entry.source, url: renewed.url, headers: renewed.headers ?? [] };
        continue;
      }
      if (response.status !== 206 && !(response.status === 200 && start === 0)) { await response.body?.cancel().catch(() => {}); throw Object.assign(new Error(`Stream answered ${response.status}`), { code: "stream-cache" }); }
      const bytes = new Uint8Array(end - start);
      let written = 0;
      const reader = response.body.getReader();
      try {
        while (written < bytes.length) {
          const { done, value } = await reader.read();
          if (done) break;
          const part = value.subarray(0, bytes.length - written);
          bytes.set(part, written);
          written += part.length;
          transfer.bytes = written;
        }
      } finally { await reader.cancel().catch(() => {}); }
      if (written === 0) throw Object.assign(new Error("Stream returned no bytes"), { code: "stream-cache" });
      const file = await open(join(root, dir, "data"), "r+");
      try { await file.write(bytes, 0, written, start); } finally { await file.close(); }
      entry.ranges = addRange(entry.ranges, start, start + written);
      entry.lastUsed = Date.now();
      void persist();
      return bytes.subarray(0, written);
    }
  }

  async function readStored(dir, start, end) {
    const bytes = new Uint8Array(end - start);
    const file = await open(join(root, dir, "data"), "r");
    try { const { bytesRead } = await file.read(bytes, 0, bytes.length, start); return bytes.subarray(0, bytesRead); } finally { await file.close(); }
  }

  /** Answers mpv's range requests from the store, filling gaps from the stream. */
  async function serve(request) {
    const path = new URL(request.url).pathname.split("/");
    const entry = path[1] === token ? entries.get(path[2] ?? "") : undefined;
    if (!entry?.source || path.length !== 3 || !["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 404 });
    const dir = path[2];
    const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "bytes=0-");
    const start = match ? Number(match[1]) : 0;
    const end = match?.[2] ? Math.min(Number(match[2]) + 1, entry.length) : entry.length;
    if (!match || start >= entry.length || end <= start) return new Response(null, { status: 416, headers: { "content-range": `bytes */${entry.length}` } });
    const headers = { "accept-ranges": "bytes", "content-type": contentTypes[entry.extension] ?? "application/octet-stream", "content-length": String(end - start), "content-range": `bytes ${start}-${end - 1}/${entry.length}` };
    if (request.method === "HEAD") return new Response(null, { status: 206, headers });
    const abort = new AbortController();
    let position = start;
    entry.readers++;
    let released = false;
    const release = () => { if (released) return; released = true; entry.readers--; abort.abort(); cleanup(); };
    const body = new ReadableStream({
      async pull(controller) {
        try {
          if (position >= end || closing) { release(); controller.close(); return; }
          const stored = filledEnd(entry.ranges, position);
          const bytes = stored > position ? await readStored(dir, position, Math.min(stored, end, position + mediaCacheBounds.readBytes))
            : await fetchRange(entry, dir, position, Math.min(nextFilled(entry.ranges, position, entry.length), position + mediaCacheBounds.chunkBytes, entry.length), abort.signal);
          const part = bytes.subarray(0, Math.min(bytes.length, end - position));
          position += part.length;
          controller.enqueue(part);
        } catch (error) { release(); controller.error(error); }
      },
      cancel() { release(); },
    });
    return new Response(body, { status: 206, headers });
  }

  return {
    /** Turns a resolved YouTube audio stream into a loopback address of the store, or returns the stream unchanged when the cache is off or the stream has no stable key. */
    async playable(videoId, stream, refresh) {
      if (closing || limitBytes <= 0 || !stream?.formatId) return stream;
      const length = stream.size ?? await probeLength(stream);
      const key = length && mediaCacheKey(videoId, stream.formatId, length);
      if (!key) return stream;
      const dir = await register(key, length, stream, refresh);
      return { ...stream, url: `http://127.0.0.1:${server.port}/${token}/${dir}`, headers: [], cacheKey: key };
    },
    /** Fills every missing byte of the stream (an audio download) and copies the complete entry to destination. onProgress receives filled and total bytes. */
    async fill(videoId, stream, refresh, destination, signal, onProgress = (filled, total) => {}) {
      const length = stream.size ?? await probeLength(stream, signal);
      const key = stream.formatId && length ? mediaCacheKey(videoId, stream.formatId, length) : null;
      if (!key) return false;
      const dir = await register(key, length, stream, refresh);
      const entry = entries.get(dir);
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
        await copyFile(join(root, dir, "data"), `${destination}.pending`);
        await rename(`${destination}.pending`, destination);
      } finally { entry.fills--; }
      // The download is the copy to keep now; the cache keeps the entry only while playback reads it.
      if (!entry.readers && !entry.fills) { entries.delete(dir); await rm(join(root, dir), { recursive: true, force: true }); await persist(); }
      return true;
    },
    state: () => ({ limitBytes, usedBytes: usedBytes(), keepDays }),
    /** Stored bytes of each recording, with the bytes of requests that run now, for the cache icon on recording cards. */
    streams: () => [...entries.values()].map(entry => ({ url: `https://www.youtube.com/watch?v=${entry.key.split(":")[1]}`, bytes: Math.min(entry.length, filledBytes(entry.ranges) + [...entry.transfers].reduce((sum, transfer) => sum + transfer.bytes, 0)), total: entry.length, active: entry.transfers.size > 0 })),
    async setLimit(bytes) {
      if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > mediaCacheBounds.maxLimitBytes) throw new Error("Choose a stream cache size from 0 to 256 GiB. / Выберите размер кэша от 0 до 256 ГиБ.");
      if (options.saveLimit) await options.saveLimit(bytes);
      else {
        await writeFile(`${settingsPath}.pending`, JSON.stringify({ limitBytes: bytes }), { mode: 0o600 });
        await rename(`${settingsPath}.pending`, settingsPath);
      }
      limitBytes = bytes;
      await evict();
    },
    /** Entries that were not used for this number of days are removed. 0: no limit of time. @param {number} days */
    async setKeepDays(days) { keepDays = days; await evict(); },
    /** Removes everything except the open recording. */
    clear: () => removeEntries([...entries].flatMap(([dir, entry]) => busy(entry) ? [] : [dir])),
    /** @param {string[]} videoIds */
    remove: videoIds => removeEntries([...entries].flatMap(([dir, entry]) => videoIds.includes(videoIdOf(entry)) && !busy(entry) ? [dir] : [])),
    async close() { closing = true; clearInterval(cleaning); server.stop(true); await saving; },
  };

  async function probeLength(stream, signal) {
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

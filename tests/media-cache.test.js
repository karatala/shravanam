import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addRange, createMediaCache, filledEnd, mediaCacheBounds, mediaCacheKey, nextFilled, savedShares } from "../desktop/media-cache.js";

const cleanup = [];
afterEach(async () => { while (cleanup.length) await cleanup.pop()(); });

/** A stream server like googlevideo: range requests only, and an address that can expire. */
function upstream(bytes) {
  const requests = [];
  let expired = false;
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const url = new URL(request.url);
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get("range") ?? "");
    requests.push({ path: url.pathname, range: range ? [Number(range[1]), Number(range[2])] : null });
    if (expired && url.pathname === "/old") return new Response(null, { status: 403 });
    if (!range) return new Response(bytes);
    const start = Number(range[1]), end = Math.min(Number(range[2]), bytes.length - 1);
    return new Response(bytes.slice(start, end + 1), { status: 206, headers: { "content-range": `bytes ${start}-${end}/${bytes.length}` } });
  } });
  cleanup.push(async () => server.stop(true));
  return { requests, base: `http://127.0.0.1:${server.port}`, expire() { expired = true; } };
}

async function store(limitBytes = 1024 ** 3) {
  const profile = await mkdtemp(join(tmpdir(), "shravanam-cache-"));
  const cache = await createMediaCache(profile, { limitBytes, retryWaits: [10, 10] });
  cleanup.push(async () => { await cache.close(); await rm(profile, { recursive: true, force: true }); });
  return { cache, profile };
}

const content = length => Uint8Array.from({ length }, (_, idx) => (idx * 7 + 3) % 251);

test("range helpers merge filled parts and find gaps", () => {
  let ranges = addRange([], 10, 20);
  ranges = addRange(ranges, 30, 40);
  ranges = addRange(ranges, 20, 30);
  expect(ranges).toEqual([[10, 40]]);
  expect(filledEnd(ranges, 15)).toBe(40);
  expect(filledEnd(ranges, 5)).toBe(5);
  expect(nextFilled(ranges, 0, 100)).toBe(10);
  expect(nextFilled(ranges, 50, 100)).toBe(100);
  expect(mediaCacheKey("abcdefghijk", "251", 10)).toBe("yt:abcdefghijk:251:10");
  expect(mediaCacheKey("bad", "251", 10)).toBeNull();
});

test("the timeline gets the filled parts as shares and small gaps are joined", () => {
  expect(savedShares([[0, 100], [103, 250], [900, 1000]], 1000)).toEqual([[0, 0.25], [0.9, 1]]);
  expect(savedShares([], 1000)).toEqual([]);
});

test("playback reads through the store and a replay does not transfer the bytes again", async () => {
  const bytes = content(300_000);
  const source = upstream(bytes);
  const { cache } = await store();
  const stream = await cache.playable("abcdefghijk", { url: `${source.base}/old`, headers: [], formatId: "251", size: bytes.length, extension: "webm" }, async () => ({ url: `${source.base}/new`, headers: [] }));
  expect(stream.url.startsWith("http://127.0.0.1:")).toBe(true);
  expect(stream.headers).toEqual([]);
  const first = new Uint8Array(await (await fetch(stream.url, { headers: { range: "bytes=1000-" } })).arrayBuffer());
  expect(first).toEqual(bytes.slice(1000));
  const fetched = source.requests.length;
  const second = await fetch(stream.url, { headers: { range: "bytes=2000-2999" } });
  expect(second.status).toBe(206);
  expect(second.headers.get("content-range")).toBe(`bytes 2000-2999/${bytes.length}`);
  expect(new Uint8Array(await second.arrayBuffer())).toEqual(bytes.slice(2000, 3000));
  expect(source.requests.length).toBe(fetched);
  expect(cache.state().usedBytes).toBe(bytes.length - 1000);
});

test("an audio download reuses played bytes, renews an expired address and keeps no cache copy", async () => {
  const bytes = content(mediaCacheBounds.chunkBytes + 50_000);
  const source = upstream(bytes);
  const { cache, profile } = await store();
  const stream = { url: `${source.base}/old`, headers: [], formatId: "140", size: bytes.length, extension: "m4a" };
  const playable = await cache.playable("abcdefghijk", stream, async () => ({ url: `${source.base}/new`, headers: [] }));
  await (await fetch(playable.url, { headers: { range: "bytes=0-99999" } })).arrayBuffer();
  source.expire();
  source.requests.length = 0;
  const destination = join(profile, "out.m4a");
  const progress = [];
  // The reader of the played part has ended, so the cache copy goes away after the export.
  expect(await cache.fill("abcdefghijk", stream, async () => ({ url: `${source.base}/new`, headers: [] }), destination, undefined, (filled, total) => progress.push([filled, total]))).toBe(true);
  expect(new Uint8Array(await readFile(destination))).toEqual(bytes);
  // Played bytes 0-99999 were not requested again; the expired address was renewed once.
  expect(source.requests.some(request => request.range && request.range[0] < 100_000)).toBe(false);
  expect(source.requests.filter(request => request.path === "/old").length).toBe(1);
  expect(progress.at(-1)).toEqual([bytes.length, bytes.length]);
  expect(cache.state().usedBytes).toBe(0);
});

test("a stored part plays without its site after a restart, and a missing part is reported as a gap", async () => {
  const chunk = mediaCacheBounds.chunkBytes, bytes = content(chunk + 400_000), siteId = "a".repeat(64), page = "https://example.org/talk";
  const source = upstream(bytes);
  const { cache, profile } = await store();
  const file = { url: `${source.base}/old`, headers: ["Cookie: secret=1"], formatId: "0123456789abcdef", size: bytes.length, extension: "mp3", title: "Talk", mediaType: "audio" };
  const stream = await cache.playable(siteId, file, async () => file, page);
  await (await fetch(stream.url, { headers: { range: "bytes=0-299999" } })).arrayBuffer();
  expect(cache.streams()).toMatchObject([{ url: page, bytes: chunk, total: bytes.length }]);
  await cache.close();
  const index = await readFile(join(profile, "media-cache", "index.json"), "utf8");
  expect(index).not.toContain("secret");
  expect(index).not.toContain(source.base);
  const later = await createMediaCache(profile, { limitBytes: 1024 ** 3, retryWaits: [] });
  cleanup.push(() => later.close());
  const offline = async () => { throw new Error("No network"); };
  expect(later.stored(siteId, offline)).toBeNull();
  expect(later.stored(siteId, offline, 0.99)).toBeNull();
  const saved = later.stored(siteId, offline, 0.5);
  expect(saved).toMatchObject({ title: "Talk", mediaType: "audio", extension: "mp3", headers: [] });
  expect(new Uint8Array(await (await fetch(saved.url, { headers: { range: "bytes=1000-99999" } })).arrayBuffer())).toEqual(bytes.slice(1000, 100_000));
  expect(later.broken(saved.cacheKey)).toBe(false);
  await expect((async () => (await fetch(saved.url, { headers: { range: `bytes=${chunk - 1000}-` } })).arrayBuffer())()).rejects.toThrow();
  expect(later.broken(saved.cacheKey)).toBe(true);
  // The network is back: only the missing part is transferred, and then the copy is complete.
  source.requests.length = 0;
  const again = later.stored(siteId, async () => file, 0.5);
  expect(new Uint8Array(await (await fetch(again.url, { headers: { range: `bytes=${chunk - 1000}-` } })).arrayBuffer())).toEqual(bytes.slice(chunk - 1000));
  expect(source.requests.map(request => request.range)).toEqual([[chunk, bytes.length - 1]]);
  expect(later.stored(siteId, offline)).toMatchObject({ title: "Talk" });
});

test("a new version of a site file never continues the stored one, and an unfinished download stays in the store", async () => {
  const chunk = mediaCacheBounds.chunkBytes, bytes = content(chunk + 50_000), siteId = "b".repeat(64);
  const source = upstream(bytes);
  const { cache } = await store(1);
  cache.keepUnfinished(id => id === siteId);
  const file = { url: `${source.base}/old`, headers: [], formatId: "0123456789abcdef", size: bytes.length, title: "Talk" };
  const stream = await cache.playable(siteId, file, async () => ({ ...file, url: `${source.base}/new`, formatId: "fedcba9876543210" }), "https://example.org/talk");
  await (await fetch(stream.url, { headers: { range: "bytes=0-49999" } })).arrayBuffer();
  await Bun.sleep(20);
  expect(cache.state().usedBytes).toBe(chunk);
  source.expire();
  await expect((async () => (await fetch(stream.url)).arrayBuffer())()).rejects.toThrow();
  expect(source.requests.some(request => request.path === "/new")).toBe(false);
});

test("the limit removes the oldest unused entries, and 0 turns the cache off", async () => {
  const bytes = content(100_000);
  const source = upstream(bytes);
  const { cache } = await store(150_000);
  for (const videoId of ["aaaaaaaaaaa", "bbbbbbbbbbb"]) {
    const stream = await cache.playable(videoId, { url: `${source.base}/old`, headers: [], formatId: "251", size: bytes.length }, async () => ({ url: `${source.base}/old`, headers: [] }));
    await (await fetch(stream.url)).arrayBuffer();
    await Bun.sleep(5);
  }
  await Bun.sleep(20);
  expect(cache.state().usedBytes).toBe(100_000);
  await cache.setLimit(0);
  expect(cache.state()).toEqual({ limitBytes: 0, usedBytes: 0, keepDays: 0 });
  const direct = { url: `${source.base}/old`, headers: [], formatId: "251", size: bytes.length };
  expect(await cache.playable("ccccccccccc", direct, async () => direct)).toBe(direct);
  await expect(cache.setLimit(-1)).rejects.toThrow("0 to 256 GiB");
});

test("playback gets the first bytes of a missing range before the whole request arrives", async () => {
  const bytes = content(200_000);
  let finish = () => {};
  const held = new Promise(resolve => { finish = resolve; });
  // A slow stream: it sends the first part at once and the rest only later.
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get("range") ?? "");
    const start = Number(range?.[1] ?? 0), end = Math.min(Number(range?.[2] ?? bytes.length - 1), bytes.length - 1);
    const body = new ReadableStream({ async start(controller) { controller.enqueue(bytes.slice(start, start + 1000)); await held; controller.enqueue(bytes.slice(start + 1000, end + 1)); controller.close(); } });
    return new Response(body, { status: 206, headers: { "content-range": `bytes ${start}-${end}/${bytes.length}` } });
  } });
  cleanup.push(async () => server.stop(true));
  const { cache } = await store();
  const stream = await cache.playable("abcdefghijk", { url: `http://127.0.0.1:${server.port}/slow`, headers: [], formatId: "251", size: bytes.length, extension: "webm" }, async () => ({ url: "", headers: [] }));
  const reader = (await fetch(stream.url, { headers: { range: "bytes=0-" } })).body.getReader();
  const first = await reader.read();
  expect(first.value?.length).toBeGreaterThan(0);
  expect(first.value).toEqual(bytes.slice(0, first.value?.length));
  finish();
  const parts = [first.value];
  for (let part = await reader.read(); !part.done; part = await reader.read()) parts.push(part.value);
  expect(new Uint8Array(await new Blob(parts).arrayBuffer())).toEqual(bytes);
});
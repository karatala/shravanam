import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { createSourceFeeds } from "../desktop/source-feeds.js";
import { createLibraryStore } from "../desktop/library-store.js";
import { createDownloads } from "../desktop/downloads.js";
import { createMediaPlayer } from "../desktop/media.js";
import { extractFeed, youtubeSource } from "../desktop/youtube.js";
import { defaultFeedSubscription } from "../src/source-feed-types.ts";

const url = "https://www.youtube.com/playlist?list=PL1234567890";
const page = (ids = ["jNQXAC9IVRw"]) => ({ id: "PL1234567890", title: "A channel list", playlist_count: ids.length, entries: ids.map(id => ({ id, title: `Recording ${id}` })) });
async function profile() { await mkdir(resolve("tmp"), { recursive: true }); return mkdtemp(join(resolve("tmp"), "feed-host-")); }
function clock() {
  let time = 100000, scheduled = null;
  return { now: () => time, setTimer(callback, delay) { scheduled = { callback, delay }; return scheduled; }, clearTimer(timer) { if (scheduled === timer) scheduled = null; }, async fire(advance = 0) { time += advance; const current = scheduled; scheduled = null; current?.callback(); await new Promise(done => setTimeout(done, 1)); }, delay: () => scheduled?.delay };
}
async function until(check) { for (let idx = 0; idx < 150; idx++) { const value = await check(); if (value) return value; await new Promise(done => setTimeout(done, 2)); } throw new Error("Fixture state did not settle"); }
async function fixture(options = {}) { const path = await profile(), library = await createLibraryStore(path), time = clock(); const manager = await createSourceFeeds({ library, ...time, ...options }); return { path, library, time, manager }; }
const importing = subscription => ({ type: "import", url, subscription: { ...defaultFeedSubscription, ...subscription } });

test("desktop extraction uses shared bounded flat-playlist flags and only installed runtimes", async () => {
  const signal = new AbortController().signal;
  let called = false;
  const output = await extractFeed(url, 100, signal, { titleLanguage: "ru", findDownloader: async () => "installed-yt-dlp", runtimeArguments: () => ["--js-runtimes", "bun:/installed/bun"], execFile(executable, args, options, done) {
    expect(args).toContain("youtube:lang=ru");
    called = true; expect(executable).toBe("installed-yt-dlp"); expect(args).toContain("--no-remote-components"); expect(args).toContain("--no-plugin-dirs"); expect(args).toContain("--flat-playlist"); expect(args).toContain("--skip-download"); expect(args).not.toContain("--no-playlist"); expect(args.slice(-5)).toEqual(["--playlist-start", "101", "--playlist-end", "200", url]);
    expect(options).toMatchObject({ signal, timeout: 60000, maxBuffer: 2097152, killSignal: "SIGKILL", windowsHide: true, shell: false }); done(null, "{}", "");
  } });
  expect(called).toBe(true); expect(output).toBe("{}");
  await expect(extractFeed("file:///private", 0, signal, { findDownloader: () => { throw new Error("Must validate first"); } })).rejects.toMatchObject({ code: "format" });
});

test("desktop feed claims persist before extraction and late cancelled output cannot create records", async () => {
  const extraction = Promise.withResolvers(); let signal, claims;
  const item = await fixture({ extract: async (source, offset, abort) => { signal = abort; claims = JSON.parse(await readFile(join(item.path, "library.json"), "utf8")).sourceFeeds.operation; return extraction.promise; } });
  try {
    expect((await item.manager.command(importing())).operation.status).toBe("queued");
    await item.time.fire(); await until(() => claims);
    expect(claims.status).toBe("running"); expect(claims.attempts).toBe(1);
    expect((await item.manager.command({ type: "cancel" })).operation.status).toBe("cancelled"); expect(signal.aborted).toBe(true);
    extraction.resolve(page()); await until(async () => (await item.manager.snapshot()).operation.status === "cancelled");
    expect(item.library.snapshot().records.filter(record => record.kind === "media")).toHaveLength(0);
  } finally { extraction.resolve(page()); await item.manager.close(); }
});

test("subscription metadata imports dedupe, auto downloads stay durable while the existing owner is busy", async () => {
  let ids = ["jNQXAC9IVRw"], available = false; const enqueued = [];
  const item = await fixture({ extract: async () => page(ids), enqueueDownload: async download => { if (!available) return false; enqueued.push(download); return true; } });
  try {
    await item.manager.command(importing({ autoDownload: "audio" })); await item.time.fire();
    let state = await until(async () => { const state = await item.manager.snapshot(); return state.operation?.status === "complete" && state; });
    const sourceId = state.feeds[0].sourceId;
    expect(enqueued).toHaveLength(0); expect(item.library.generation()).toBe(0);
    const binding = await item.library.bindSource({ key: "opened-video", url: "https://www.youtube.com/watch?v=jNQXAC9IVRw", title: "Название от плеера", kind: "video" });
    expect(item.library.snapshot().records.find(record => record.id === binding.mediaId).value.title).toBe("Recording jNQXAC9IVRw");
    ids = ["jNQXAC9IVRw", "dQw4w9WgXcQ"];
    await item.manager.command({ type: "refresh", sourceId }); await item.time.fire();
    await until(async () => (await item.manager.snapshot()).operation.status === "complete");
    let saved = JSON.parse(await readFile(join(item.path, "library.json"), "utf8"));
    expect(saved.sourceFeeds.pending).toHaveLength(1); expect(saved.sourceFeeds.pending[0].url).toEndWith("dQw4w9WgXcQ");
    expect(item.library.snapshot().records.filter(record => record.kind === "media")).toHaveLength(2);
    available = true; await item.time.fire(1000);
    await until(async () => JSON.parse(await readFile(join(item.path, "library.json"), "utf8")).sourceFeeds.pending.length === 0);
    expect(enqueued).toHaveLength(1);
    await item.manager.command({ type: "refresh", sourceId }); await item.time.fire();
    await until(async () => (await item.manager.snapshot()).operation.status === "complete");
    expect(enqueued).toHaveLength(1);
    await item.manager.close();
    const reopened = await createLibraryStore(item.path);
    const restarted = await createSourceFeeds({ library: reopened, ...clock(), extract: async () => { throw new Error("Not due"); } });
    expect((await restarted.snapshot()).feeds[0].imported).toBe(2); await restarted.close();
  } finally { await item.manager.close(); }
});

test("feed retries use shared 5/10 second backoff and stop after three attempts", async () => {
  let attempts = 0;
  const item = await fixture({ extract: async () => { attempts++; throw Object.assign(new Error("Network failed"), { code: "ETIMEDOUT" }); } });
  try {
    await item.manager.command(importing()); await item.time.fire();
    await until(async () => (await item.manager.snapshot()).operation.status === "queued");
    expect(attempts).toBe(1); expect((await item.manager.snapshot()).operation.retryAt).toBe(item.time.now() + 5000);
    await item.time.fire(4999); expect(attempts).toBe(1);
    await item.time.fire(1); await until(async () => (await item.manager.snapshot()).operation.attempts === 2 && (await item.manager.snapshot()).operation.status === "queued");
    expect((await item.manager.snapshot()).operation.retryAt).toBe(item.time.now() + 10000);
    await item.time.fire(10000); await until(async () => (await item.manager.snapshot()).operation.status === "failed");
    expect(attempts).toBe(3); expect((await item.manager.snapshot()).operation.error).toBe("network");
  } finally { await item.manager.close(); }
});

test("host follows each persisted page through imports and refreshes larger than 100 videos", async () => {
  let size = 175; const calls = [];
  const item = await fixture({ extract: async (source, offset) => { calls.push(offset); return { id: "PL1234567890", title: "Long list", playlist_count: size, entries: Array.from({ length: Math.min(100, size - offset) }, (unused, idx) => ({ id: `video-${String(idx + offset).padStart(5, "0")}`, title: `Recording ${idx + offset}` })) }; } });
  try {
    await item.manager.command(importing());
    let state = await until(async () => { await item.time.fire(); const state = await item.manager.snapshot(); return state.operation.status === "complete" && state; });
    expect(calls).toEqual([0, 100]); expect(state.feeds[0].imported).toBe(175);
    expect(item.library.snapshot().records.find(record => record.kind === "playlist").value.mediaIds).toHaveLength(175);
    size = 190; await item.manager.command({ type: "refresh", sourceId: state.feeds[0].sourceId });
    state = await until(async () => { await item.time.fire(); const state = await item.manager.snapshot(); return state.operation.status === "complete" && state; });
    expect(calls).toEqual([0, 100, 0, 100]); expect(state.feeds[0].imported).toBe(190);
    expect(item.library.snapshot().records.filter(record => record.kind === "media")).toHaveLength(190);
  } finally { await item.manager.close(); }
});

test("closed and cold recovered feed work resumes persisted claims without playback", async () => {
  const item = await fixture({ extract: (source, offset, signal) => new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(new Error("Interrupted")), { once: true })) });
  await item.manager.command(importing()); await item.time.fire();
  await until(async () => (await item.manager.snapshot()).operation.status === "running"); await item.manager.close();
  const saved = JSON.parse(await readFile(join(item.path, "library.json"), "utf8")); expect(saved.sourceFeeds.operation.status).toBe("queued");
  saved.sourceFeeds.operation.status = "running"; saved.sourceFeeds.operation.attempts = 1; await writeFile(join(item.path, "library.json"), JSON.stringify(saved));
  const library = await createLibraryStore(item.path), manager = await createSourceFeeds({ library, ...clock(), extract: async () => page() });
  try { await until(async () => (await manager.snapshot()).operation.status === "complete"); expect(library.snapshot().records.filter(record => record.kind === "media")).toHaveLength(1); }
  finally { await manager.close(); }
});

test("due subscriptions run in the host while missing tools fail without a network retry", async () => {
  let calls = 0, missing = false;
  const item = await fixture({ extract: async () => { calls++; if (missing) throw Object.assign(new Error("Not installed"), { code: "missing-downloader" }); return page(); } });
  try {
    await item.manager.command(importing({ intervalHours: 1 })); await item.time.fire();
    await until(async () => (await item.manager.snapshot()).operation.status === "complete");
    expect(calls).toBe(1); await item.time.fire(3600000);
    await until(async () => (await item.manager.snapshot()).operation.id === 2 && (await item.manager.snapshot()).operation.status === "complete");
    expect(calls).toBe(2); missing = true; await item.time.fire(3600000);
    await until(async () => (await item.manager.snapshot()).operation.status === "failed");
    expect((await item.manager.snapshot()).operation.error).toBe("format"); await item.time.fire(10000); expect(calls).toBe(3);
  } finally { await item.manager.close(); }
});

test("auto feed intent acknowledges an existing failed download without restarting it", async () => {
  const path = await profile(), source = youtubeSource("https://youtu.be/jNQXAC9IVRw"), quality = 720, audioOnly = true;
  const id = createHash("sha256").update(`${source.id}\0${audioOnly}\0${quality}`).digest("hex");
  await writeFile(join(path, "downloads.json"), JSON.stringify([{ id, url: source.url, name: "Existing", quality, audioOnly, status: "failed", percent: 0 }]));
  const downloads = await createDownloads(path, {});
  try { expect(await downloads.enqueueFeed({ url: source.url, audioOnly, quality: 1080 })).toBe(true); expect(downloads.snapshot()[0].status).toBe("failed"); expect(downloads.snapshot()).toHaveLength(1); }
  finally { await downloads.close(); }
});

test("media feed bridge stays outside playback commands and never starts playback", async () => {
  const resolved = [];
  class Player {
    constructor() { this.state = { time: 0, duration: 0, paused: true, speed: 1, volume: 80, loading: false }; this.audioOnly = true; this.loaded = false; }
    async setAudioOnly(value) { this.audioOnly = value; }
    async load(path, speed, position, autoplay) { this.loaded = true; Object.assign(this.state, { time: position, speed, paused: !autoplay, duration: 120 }); }
    async request() {}
    async close() {}
  }
  const time = clock(), media = await createMediaPlayer(await profile(), { Player, sourceFeeds: { ...time, extract: async () => page() }, resolveYouTube: async source => { resolved.push(source.url); return { title: "Fresh stream title", url: "https://example.invalid/fixture", headers: [] }; } });
  try {
    expect((await media.libraryRequest({ type: "feeds", command: importing() })).operation.status).toBe("queued"); await time.fire();
    await until(async () => (await media.libraryRequest({ type: "feeds", command: { type: "state" } })).operation.status === "complete");
    expect(media.snapshot().currentId).toBeNull(); expect(media.snapshot().paused).toBe(true);
    const record = (await media.libraryRequest({ type: "state" })).library.records.find(record => record.kind === "media");
    await media.libraryRequest({ type: "command", command: { type: "play", mediaId: record.id, time: 12 } });
    expect(resolved).toEqual(["https://www.youtube.com/watch?v=jNQXAC9IVRw"]); expect(media.snapshot().libraryMediaId).toBe(record.id); expect(media.snapshot().time).toBe(12); expect(media.snapshot().paused).toBe(false);
  } finally { await media.close(); }
});

test("a malformed private feed journal does not prevent local playback or overwrite recovery data", async () => {
  const path = await profile(); await createLibraryStore(path);
  const filename = join(path, "library.json"), saved = JSON.parse(await readFile(filename, "utf8"));
  const damaged = { version: 1, sequence: 7, operation: "damaged operation", checks: {}, pending: [] };
  saved.sourceFeeds = damaged; await writeFile(filename, JSON.stringify(saved));
  const file = join(path, "Local recording.wav"); await writeFile(file, "fixture");
  class Player {
    constructor() { this.state = { time: 0, duration: 120, paused: true, speed: 1, volume: 80, loading: false }; this.audioOnly = true; this.loaded = false; }
    async load(path, speed, position, autoplay) { this.loaded = true; Object.assign(this.state, { time: position, speed, paused: !autoplay }); }
    async request() {} async close() {}
  }
  const media = await createMediaPlayer(path, { Player });
  try {
    media.attachFeedDownloads(async () => true);
    await expect(media.libraryRequest({ type: "feeds", command: { type: "state" } })).rejects.toMatchObject({ code: "feeds-unavailable", message: expect.stringContaining("Воспроизведение доступно") });
    await media.openPaths([file]);
    expect(media.snapshot().currentId).not.toBeNull(); expect(media.snapshot().paused).toBe(false); expect(media.snapshot().libraryMediaId).not.toBeNull();
    expect((await media.libraryRequest({ type: "state" })).library.records.some(record => record.kind === "media")).toBe(true);
  } finally { await media.close(); }
  expect(JSON.parse(await readFile(filename, "utf8")).sourceFeeds).toEqual(damaged);
});

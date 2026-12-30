import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLibraryTables } from "../desktop/library-tables.js";
import { createMediaPlayer } from "../desktop/media.js";
import { systemActionCommand } from "../src/system-controls.ts";

const first = "dQw4w9WgXcQ", second = "vejUfsSFYaM", third = "jNQXAC9IVRw";
const address = id => `https://youtu.be/${id}`;
async function until(check) { for (let attempt = 0; attempt < 200; attempt++) { if (check()) return; await Bun.sleep(20); } throw new Error("The expected state did not appear"); }

async function fixture(check, dependencies = {}) {
  const profile = await mkdtemp(join(tmpdir(), "shravanam-open-link-"));
  const requests = [];
  let engine;
  class Player {
    constructor() { engine = this; this.state = { time: 0, duration: 600, paused: true, speed: 1, loading: false, volume: 100 }; this.loaded = false; this.ended = false; this.audioOnly = true; this.loads = []; }
    async load(url, speed, position, autoplay) { this.loads.push({ url, position, autoplay }); this.loaded = true; this.ended = false; Object.assign(this.state, { time: position, speed, paused: !autoplay }); }
    async setAudioRate() {}
    async setAudioOnly(value) { this.audioOnly = value; }
    async addVideo() {}
    async request(command) { if (command[0] === "set_property" && command[1] === "pause") this.state.paused = command[2]; if (command[0] === "seek") this.state.time = command[1]; }
    async close() {}
  }
  const media = await createMediaPlayer(profile, { ...dependencies, Player, resolveYouTubeVideo: async () => ({ url: "https://video.example.test/track", headers: [] }), resolveYouTube: (source, audioOnly, signal) => new Promise((resolve, reject) => {
    const stream = { url: `https://audio.example.test/${source.videoId}`, headers: [], audio: null, title: source.videoId, chapters: [] };
    requests.push({ id: source.videoId, signal, finish: () => resolve(stream), fail: () => reject(Object.assign(new Error("No stream"), { code: "youtube" })) });
  }) });
  const open = id => media.command({ type: "open-youtube", url: address(id) });
  const start = async id => { const count = requests.length, done = open(id); await until(() => requests.length > count); return { request: requests.at(-1), done }; };
  const play = async id => { const { request, done } = await start(id); request.finish(); return done; };
  try { await check({ profile, media, requests, open, start, play, get engine() { return engine; } }); }
  finally { await media.close(); await rm(profile, { recursive: true, force: true }); }
}

test("a link, a card and the next recording use the cache, and the off switch stops it", async () => {
  const cached = [], mediaCache = { state: () => ({ bytes: 0, limitBytes: 1 }), stored: () => null, streams: () => [], remove: async () => {}, close: async () => {}, playable: async (videoId, stream) => { cached.push(videoId); return stream; } };
  const home = await mkdtemp(join(tmpdir(), "shravanam-open-link-")), tables = await openLibraryTables(home);
  try {
    await fixture(async ({ media, engine, requests, play }) => {
      await play(first);
      await play(second);
      expect(cached).toEqual([first, second]);
      const mediaIds = (await media.libraryRequest({ type: "state" })).library.records.filter(record => record.kind === "media").map(record => record.id);
      const answer = async (count, done) => { await until(() => requests.length > count); requests.at(-1).finish(); await done; await until(() => !media.snapshot().loading); };
      const saved = await media.libraryRequest({ type: "command", command: { type: "save", kind: "playlist", value: { title: "Queue", mediaIds } } }), playlistId = saved.library.records.find(record => record.kind === "playlist").id;
      const card = () => media.libraryRequest({ type: "command", command: { type: "play", mediaId: mediaIds[0], playlistId, time: 0 } });
      await answer(requests.length, card());
      expect(cached).toHaveLength(3);
      const count = requests.length;
      Object.assign(engine.state, { time: 600, paused: true }); engine.ended = true;
      await answer(count);
      expect(cached).toHaveLength(4);
      expect(new Set(cached.slice(2))).toEqual(new Set([first, second]));
      await tables.config.save({ Downloads: { AudioCache: false } });
      await answer(requests.length, card());
      expect(cached).toHaveLength(4);
    }, { mediaCache, tables });
  } finally { await tables.close?.(); await rm(home, { recursive: true, force: true }); }
});

test("pause and seek reach the current recording while a new link opens", () => fixture(async ({ media, engine, start, play }) => {
  const old = await play(first);
  const { request, done } = await start(second);
  const seeked = await media.command({ type: "seek", time: 90 });
  expect(seeked).toMatchObject({ currentId: old.currentId, time: 90, paused: false, loading: true, opening: true });
  expect(systemActionCommand("pause", seeked)).toEqual({ type: "pause", value: true });
  const paused = await media.command({ type: "pause", value: true });
  expect(paused).toMatchObject({ currentId: old.currentId, paused: true, loading: true });
  request.finish();
  const opened = await done;
  expect(opened).toMatchObject({ loading: false, opening: false, paused: true, time: 0, error: null });
  expect(opened.currentId).not.toBe(old.currentId);
  expect(engine.loads.at(-1)).toEqual({ url: `https://audio.example.test/${second}`, position: 0, autoplay: false });
}));

test("a newer link wins and the result of the old one is dropped", () => fixture(async ({ engine, start, play }) => {
  await play(first);
  const slow = await start(second), fresh = await start(third);
  expect(slow.request.signal.aborted).toBe(true);
  await slow.done;
  fresh.request.finish();
  const opened = await fresh.done;
  slow.request.finish();
  await Bun.sleep(20);
  expect(opened.error).toBeNull();
  expect(engine.loads.map(load => load.url.split("/").at(-1))).toEqual([first, third]);
}));

test("a late failure of a replaced link is not shown, a failure of the current one is", () => fixture(async ({ profile, media, engine, start, play }) => {
  await play(first);
  const replaced = await start(second);
  const path = join(profile, "local.mp3");
  await writeFile(path, "fixture");
  const local = await media.openPaths([path]);
  replaced.request.fail();
  expect((await replaced.done).error).toBeNull();
  expect(media.snapshot()).toMatchObject({ currentId: local.currentId, loading: false, error: null });
  const failed = await start(third);
  failed.request.fail();
  expect(await failed.done).toMatchObject({ currentId: local.currentId, loading: false, error: { code: "youtube" } });
  expect(engine.loads).toHaveLength(2);
}));

test("pause before the first link has loaded gives a paused start and no second request", () => fixture(async ({ media, requests, start }) => {
  const { request, done } = await start(first);
  expect((await media.command({ type: "pause", value: true })).loading).toBe(true);
  request.finish();
  expect((await done).paused).toBe(true);
  expect(requests).toHaveLength(1);
}));

test("Listen or Watch chosen while a link opens applies to that link", () => fixture(async ({ media, start, play }) => {
  await play(first);
  const { request, done } = await start(second);
  await media.command({ type: "audio-only", value: false });
  request.finish();
  expect((await done).audioOnly).toBe(false);
}));

test("closing does not wait for a link that never answers", () => fixture(async ({ media, engine, start }) => {
  const { request, done } = await start(first);
  await media.close();
  await done;
  expect(request.signal.aborted).toBe(true);
  expect(engine.loads).toHaveLength(0);
}));

async function playlist({ media, play }) {
  const ids = [];
  for (const id of [second, first]) ids.unshift((await play(id)).libraryMediaId);
  await media.libraryRequest({ type: "command", command: { type: "queue", mediaIds: [ids[1]], afterCurrent: false } });
  return ids;
}

test("queue advance reads the next address once and keeps commands available", () => fixture(async context => {
  const { media, engine, requests } = context;
  const ids = await playlist(context);
  const count = requests.length;
  Object.assign(engine.state, { time: 600, paused: true });
  engine.ended = true;
  await until(() => requests.length > count);
  await media.command({ type: "intervals", backward: 5, forward: 5 });
  await Bun.sleep(600);
  expect(requests).toHaveLength(count + 1);
  requests.at(-1).finish();
  await until(() => media.snapshot().libraryMediaId === ids[1] && !media.snapshot().loading);
  expect(media.snapshot()).toMatchObject({ paused: false, loading: false });
}));

test("a step back in the finished recording cancels queue advance", () => fixture(async context => {
  const { media, engine, requests } = context;
  const ids = await playlist(context);
  const count = requests.length, queue = media.snapshot().playlistQueue;
  Object.assign(engine.state, { time: 600, paused: true });
  engine.ended = true;
  await until(() => requests.length > count);
  const state = await media.command({ type: "seek", time: 500 });
  expect(state).toMatchObject({ libraryMediaId: ids[0], time: 500, loading: false });
  expect(state.playlistQueue).toEqual(queue);
  expect(requests.at(-1).signal.aborted).toBe(true);
}));

test("a failed queue Play keeps the previous queue position and reports the error", () => fixture(async context => {
  const { media, requests } = context;
  const ids = await playlist(context);
  const count = requests.length, queue = media.snapshot().playlistQueue;
  const index = queue.mediaIds.indexOf(ids[1]);
  const result = media.libraryRequest({ type: "command", command: { type: "queue-play", mediaId: ids[1], index } }).then(() => null, error => error);
  await until(() => requests.length > count);
  requests.at(-1).fail();
  expect((await result)?.code).toBe("youtube");
  expect(media.snapshot().playlistQueue).toEqual(queue);
  expect(media.snapshot().libraryMediaId).toBe(ids[0]);
}));

test("the next recording is resolved near the end of the current one and starts without a second request", () => fixture(async context => {
  const { media, requests } = context;
  const ids = await playlist(context), before = requests.length, engine = context.engine;
  const next = requests.at(-1).id === second ? first : second;
  await Bun.sleep(600);
  expect(requests).toHaveLength(before);
  engine.state.time = 500;
  await until(() => requests.length === before + 1);
  expect(requests.at(-1).id).toBe(next);
  expect(media.snapshot()).toMatchObject({ libraryMediaId: ids[0], loading: false, openingMediaId: null, preloadNext: true });
  requests.at(-1).finish();
  engine.state.time = 600; engine.ended = true;
  await until(() => media.snapshot().libraryMediaId === ids[1]);
  expect(requests).toHaveLength(before + 1);
}));

test("a switched off preload leaves the next recording alone, and the opening one is named", () => fixture(async context => {
  const { media, requests } = context;
  const ids = await playlist(context), before = requests.length, engine = context.engine;
  expect((await media.command({ type: "preload-next", value: false })).preloadNext).toBe(false);
  engine.state.time = 500;
  await Bun.sleep(600);
  expect(requests).toHaveLength(before);
  engine.ended = true;
  await until(() => requests.length === before + 1);
  expect(media.snapshot()).toMatchObject({ libraryMediaId: ids[0], openingMediaId: ids[1] });
  requests.at(-1).finish();
  await until(() => media.snapshot().libraryMediaId === ids[1]);
  await until(() => media.snapshot().openingMediaId === null);
}));

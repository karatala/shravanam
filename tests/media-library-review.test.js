import { expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createMediaPlayer } from "../desktop/media.js";
import { encodeArchive } from "../src/data/archive.ts";
import { trashRecordingCommand, trashTargets } from "../src/recording-trash.ts";

async function fixture(check) {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "media-library-review-"));
  let engine;
  class Player {
    constructor(directory, onChange) { engine = this; this.onChange = onChange; this.state = { time: 0, duration: 120, paused: true, speed: 1, loading: false, volume: 80 }; this.loaded = false; this.ended = false; this.audioOnly = true; this.loads = []; }
    async load(path, speed, position, autoplay) { this.loads.push({ path, position }); this.loaded = true; this.ended = false; Object.assign(this.state, { time: position, speed, paused: !autoplay, duration: 120 }); }
    async request(command) { if (command[0] === "get_property") return command[1] === "chapter-list" ? [] : undefined; if (command[0] === "set_property") this.state[command[1] === "pause" ? "paused" : command[1]] = command[2]; if (command[0] === "seek") this.state.time = command[1]; }
    async setAudioOnly(value) { this.audioOnly = value; }
    async close() {}
  }
  const paths = [join(profile, "first.wav"), join(profile, "second.wav"), join(profile, "download.wav")];
  for (const path of paths) await writeFile(path, "fixture");
  const media = await createMediaPlayer(profile, { Player });
  try { await check({ profile, paths, media, engine }); }
  finally { await media.close(); }
}

test("opening a download leaves the previous playlist before handling its EOF", () => fixture(async ({ media, paths, engine }) => {
  await media.openPaths(paths.slice(0, 2));
  let state = await media.libraryRequest({ type: "state" });
  const mediaIds = state.library.records.filter(record => record.kind === "media").map(record => record.id);
  state = await media.libraryRequest({ type: "command", command: { type: "save", kind: "playlist", value: { title: "Original queue", mediaIds } } });
  const playlistId = state.library.records.find(record => record.kind === "playlist").id;
  await media.libraryRequest({ type: "command", command: { type: "play", mediaId: mediaIds[0], playlistId } });
  await media.openDownloaded(paths[2], "https://www.youtube.com/watch?v=jNQXAC9IVRw", true, "Download");
  expect((await media.libraryRequest({ type: "state" })).playlistId).toBeNull();
  const count = engine.loads.length;
  engine.ended = true;
  engine.state.time = engine.state.duration;
  engine.state.paused = true;
  await new Promise(done => setTimeout(done, 400));
  await media.libraryRequest({ type: "state" });
  expect(engine.loads).toHaveLength(count);
  expect(engine.loads.at(-1).path).toBe(paths[2]);
}));

test("playlist EOF advances in order from zero and a newly downloaded item is editable without playback", () => fixture(async ({ media, paths, engine }) => {
  await media.openPaths(paths.slice(0, 2));
  await media.registerDownloaded(paths[2], "https://youtu.be/jNQXAC9IVRw", "Download");
  expect(engine.loads.map(load => load.path)).not.toContain(paths[2]);
  let state = await media.libraryRequest({type:"state"});
  const items = state.library.records.filter(record => record.kind === "media");
  const order = [items[0].id, items[1].id, items.find(record => record.value.title === "Download").id];
  state = await media.libraryRequest({type:"command",command:{type:"save",kind:"playlist",value:{title:"Queue",mediaIds:order}}});
  const playlistId = state.library.records.find(record => record.kind === "playlist").id;
  await media.libraryRequest({type:"command",command:{type:"play",mediaId:order[1],playlistId,time:37}});
  await media.libraryRequest({type:"command",command:{type:"play",mediaId:order[0],playlistId,time:0}});
  engine.ended = true;
  engine.state.time = engine.state.duration;
  engine.state.paused = true;
  const deadline = Date.now() + 2000;
  while (media.snapshot().playlistQueue?.idx !== 1 || engine.loads.at(-1)?.path !== paths[1]) {
    if (Date.now() > deadline) throw new Error("The queue did not advance");
    await Bun.sleep(20);
  }
  expect(engine.loads.at(-1)).toEqual({path:paths[1],position:0});
  expect(media.snapshot().playlistQueue).toEqual({id:playlistId,mediaIds:order,idx:1});
}));

test("queued recordings can be inserted or appended without starting playback, and EOF skips Trash", () => fixture(async ({ media, paths, engine }) => {
  await media.openPaths(paths);
  const items = (await media.libraryRequest({ type: "state" })).library.records.filter(record => record.kind === "media");
  const current = media.snapshot().libraryMediaId, first = items.find(item => item.id !== current), last = items.find(item => item.id !== current && item.id !== first.id);
  const action = command => media.libraryRequest({ type: "command", command });
  await media.command({ type: "pause", value: true });
  await media.command({ type: "seek", time: 37 });
  const loads = engine.loads.length;
  await action({ type: "queue", mediaIds: [last.id], afterCurrent: false });
  await action({ type: "queue", mediaIds: [first.id], afterCurrent: true });
  expect(media.snapshot()).toMatchObject({ libraryMediaId: current, paused: true, time: 37, playlistQueue: { idx: -1, mediaIds: [first.id, last.id] } });
  expect(engine.loads).toHaveLength(loads);
  await expect(action({ type: "queue-play", mediaId: last.id, index: 0 })).rejects.toThrow("queue changed");
  expect(engine.loads).toHaveLength(loads);
  await action({ type: "queue-play", mediaId: first.id, index: 0 });
  expect(media.snapshot()).toMatchObject({ libraryMediaId: first.id, paused: false, time: 0, playlistQueue: { idx: 0 } });
  await action({ type: "queue", mediaIds: [current], afterCurrent: false });
  await action(trashRecordingCommand(last.id, true));
  engine.ended = true;
  engine.state.time = engine.state.duration;
  engine.state.paused = true;
  const deadline = Date.now() + 2000;
  while (media.snapshot().playlistQueue?.idx !== 2 || engine.loads.at(-1)?.path !== paths[0]) {
    if (Date.now() > deadline) throw new Error("The queue did not skip the trashed recording");
    await Bun.sleep(20);
  }
  expect(media.snapshot()).toMatchObject({ libraryMediaId: current, paused: false, time: 0, playlistQueue: { idx: 2 } });
}));

test("queue edits reorder and remove upcoming tracks without changing playback or the saved playlist", () => fixture(async ({ media, paths, engine }) => {
  await media.openPaths(paths);
  const action = command => media.libraryRequest({ type: "command", command });
  const mediaIds = (await media.libraryRequest({ type: "state" })).library.records.filter(record => record.kind === "media").map(record => record.id);
  const [current, first, last] = mediaIds;
  const state = await action({ type: "save", kind: "playlist", value: { title: "Test", mediaIds } });
  const queueId = state.library.records.find(record => record.kind === "playlist").id;
  await action({ type: "play", mediaId: current, playlistId: queueId });
  await media.command({ type: "pause", value: true });
  await media.command({ type: "seek", time: 37 });
  const loads = engine.loads.length;
  const edit = { type: "queue-edit", queueId, index: 1, mediaId: first, destination: { index: 2, mediaId: last } };
  await action(edit);
  await expect(action(edit)).rejects.toThrow("queue changed");
  await expect(action({ type: "queue-edit", queueId, index: 0, mediaId: current })).rejects.toThrow("queue changed");
  await action({ type: "queue-edit", queueId, index: 1, mediaId: last });
  expect(media.snapshot()).toMatchObject({ libraryMediaId: current, paused: true, time: 37, playlistQueue: { idx: 0, mediaIds: [current, first] } });
  expect(engine.loads).toHaveLength(loads);
  const playlist = (await media.libraryRequest({ type: "state" })).library.records.find(record => record.id === queueId);
  expect(playlist.value.mediaIds).toEqual(mediaIds);
}));

test("emptying reviewed Trash removes queued references while current playback and original bytes stay available", () => fixture(async ({ media, paths, engine }) => {
  await media.openPaths(paths);
  const action = command => media.libraryRequest({ type: "command", command });
  const ids = (await media.libraryRequest({ type: "state" })).library.records.filter(record => record.kind === "media").map(record => record.id);
  const current = media.snapshot().libraryMediaId, remaining = ids.filter(id => id !== current);
  await action({ type: "queue", mediaIds: remaining, afterCurrent: false });
  await action(trashRecordingCommand(remaining[0], true));
  const stale = trashTargets((await media.libraryRequest({ type: "state" })).library);
  await action(trashRecordingCommand(remaining[0], false));
  await expect(action({ type: "purge-recordings", targets: stale })).rejects.toThrow("changed");
  for (const id of remaining) await action(trashRecordingCommand(id, true));
  const before = await media.libraryRequest({ type: "state" });
  const loads = engine.loads.length;
  await action({ type: "purge-recordings", targets: trashTargets(before.library) });
  expect(media.snapshot()).toMatchObject({ libraryMediaId: current, playlistQueue: null });
  expect(engine.loads).toHaveLength(loads);
  const after = await media.libraryRequest({ type: "state" });
  expect(after.library.records.filter(record => record.kind === "media").map(record => record.id)).toEqual([current]);
  expect(after.library.tombstones.filter(marker => marker.kind === "media").map(marker => marker.id).sort()).toEqual([...remaining].sort());
  for (const path of paths) expect(await readFile(path, "utf8")).toBe("fixture");
}));

test("adding after EOF stays stopped until explicit playback, then advances on the next EOF", () => fixture(async ({ media, paths, engine }) => {
  await media.openPaths(paths.slice(0, 2));
  const current = media.snapshot().libraryMediaId, next = (await media.libraryRequest({ type: "state" })).library.records.find(record => record.kind === "media" && record.id !== current).id;
  engine.ended = true;
  engine.state.time = engine.state.duration;
  engine.state.paused = true;
  const loads = engine.loads.length;
  await media.libraryRequest({ type: "command", command: { type: "queue", mediaIds: [next], afterCurrent: true } });
  await Bun.sleep(300);
  expect(engine.loads).toHaveLength(loads);
  await media.command({ type: "toggle" });
  expect(media.snapshot()).toMatchObject({ libraryMediaId: current, paused: false, time: 0, playlistQueue: { idx: -1 } });
  engine.ended = true;
  engine.state.time = engine.state.duration;
  engine.state.paused = true;
  const deadline = Date.now() + 2000;
  while (media.snapshot().libraryMediaId !== next) {
    if (Date.now() > deadline) throw new Error("The queue did not start after another natural end");
    await Bun.sleep(20);
  }
  expect(engine.loads.at(-1)).toEqual({ path: paths[1], position: 0 });
}));

test("closing the native engine saves its latest stable time to the authoritative library before reopening", () => fixture(async ({ media, paths, engine }) => {
  await media.openPaths(paths.slice(0, 1));
  const mediaId = media.snapshot().libraryMediaId;
  engine.state.time = 37;
  engine.onChange();
  engine.loaded = false;
  engine.state.paused = true;
  engine.onChange("player-closed");
  const state = await media.libraryRequest({ type: "state" });
  const progress = state.library.records.find(record => record.kind === "progress" && record.value.mediaId === mediaId);
  expect(progress.value.position).toBe(37);
  await media.command({ type: "toggle" });
  expect(engine.loads.at(-1).position).toBe(37);
}));

const permissionTest = process.platform === "win32" || process.getuid?.() === 0 ? test.skip : test;
permissionTest("a failed progress flush blocks export and data replacement without losing the active binding", () => fixture(async ({ profile, media, paths, engine }) => {
  await media.openPaths(paths.slice(0, 1));
  const currentId = media.snapshot().currentId;
  const state = await media.libraryRequest({ type: "state" });
  const incoming = structuredClone(state.library);
  incoming.records.find(record => record.kind === "progress").value.position = 10;
  delete incoming.records.find(record => record.kind === "progress").revision;
  const preview = await media.libraryRequest({ type: "preview-import", archive: await encodeArchive(incoming) });
  engine.state.time = 37;
  engine.onChange();
  await chmod(profile, 0o500);
  try {
    await expect(media.libraryRequest({ type: "export" })).rejects.toMatchObject({ code: "storage" });
    await expect(media.libraryRequest({ type: "import", preferIncoming: true, token: preview.token })).rejects.toMatchObject({ code: "storage" });
    expect(media.snapshot().currentId).toBe(currentId);
  } finally { await chmod(profile, 0o700); }
  await media.command({ type: "seek", time: 37 });
  const saved = await media.libraryRequest({ type: "state" });
  expect(saved.library.records.find(record => record.kind === "progress").value.position).toBe(37);
  engine.loaded = false;
  engine.onChange("player-closed");
  await media.command({ type: "toggle" });
  expect(engine.loads.at(-1).position).toBe(37);
}));

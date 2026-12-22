import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createMediaPlayer } from "../desktop/media.js";
import { decodeArchive, encodeArchive } from "../src/data/archive.ts";
import { youtubeCommentRecord } from "../src/youtube-library.ts";
import { hashText } from "../src/data/archive.ts";
import { canonical } from "../src/data/model.ts";

async function fixture(check, dependencies = {}) {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "media-library-"));
  let engine;
  class Player {
    constructor() { engine = this; this.state = { time: 0, duration: 120, paused: true, speed: 1, loading: false, volume: 80 }; this.loaded = false; this.ended = false; this.audioOnly = true; this.loads = []; }
    async load(path, speed, position, autoplay) { this.loads.push(path); this.loaded = true; this.ended = false; Object.assign(this.state, { time: position, speed, paused: !autoplay, duration: 120 }); }
    async request(command) { if (command[0] === "get_property") return command[1] === "chapter-list" ? [{ time: 0, title: "First" }, { time: 60, title: "Second" }] : undefined; if (command[0] === "set_property") this.state[command[1] === "pause" ? "paused" : command[1]] = command[2]; if (command[0] === "seek") this.state.time = command[1]; }
    async setAudioOnly(value) { this.audioOnly = value; }
    async close() {}
  }
  const paths = [join(profile, "one.wav"), join(profile, "two.wav")];
  for (const path of paths) await writeFile(path, "fixture");
  const media = await createMediaPlayer(profile, { Player, ...dependencies });
  try { await check({ profile, paths, media, engine }); }
  finally { await media.close(); }
}

test("comment browsing does not save text until selection and retains the public source link", async () => {
  const videoId = "jNQXAC9IVRw", url = `https://www.youtube.com/watch?v=${videoId}`;
  await fixture(async ({ media, paths }) => {
    await media.openDownloaded(paths[0], url, true, "Comments source");
    const mediaId = media.snapshot().libraryMediaId;
    const preview = await media.libraryRequest({ type: "youtube-comments", mediaId, limit: 50 });
    let state = await media.libraryRequest({ type: "state" });
    expect(state.library.records.filter(record => record.kind === "text" && record.value.role === "comment")).toHaveLength(0);
    const selected = youtubeCommentRecord(mediaId, preview.comments[0], state.library);
    state = await media.libraryRequest({ type: "command", command: { type: "save", id: selected.id, kind: "text", value: selected.value } });
    expect(state.library.records.filter(record => record.kind === "text" && record.value.role === "comment")).toHaveLength(1);
    expect(state.library.records.find(record => record.id === selected.id).value.original).toContain(`${url}&lc=comment-a`);
    expect(youtubeCommentRecord(mediaId, preview.comments[0], state.library)).toBeNull();
  }, { extractLibraryMetadata: async (source, language, signal, options) => {
    expect(source).toBe(url); expect(options).toEqual({ comments: true, limit: 50 });
    return { videoId, chapters: [], subtitles: null, comments: [{ id: "comment-a", author: "Author", text: "Keep only this" }, { id: "comment-b", author: "Other", text: "Not selected" }] };
  } });
});

test("renaming a bookmark does not create another automatic bookmark marker", () => fixture(async ({ media, paths }) => {
  await media.openPaths([paths[0]]);
  const mediaId = media.snapshot().libraryMediaId;
  let state = await media.libraryRequest({ type: "command", command: { type: "save", kind: "bookmark", value: { mediaId, time: 20, label: "" } } });
  const bookmark = state.library.records.find(record => record.kind === "bookmark");
  const count = media.snapshot().sleep.timeline.filter(marker => marker.kind === "bookmark").length;
  state = await media.libraryRequest({ type: "command", command: { type: "save", kind: "bookmark", id: bookmark.id, value: { ...bookmark.value, label: "Named place" } } });
  expect(media.snapshot().sleep.timeline.filter(marker => marker.kind === "bookmark")).toHaveLength(count);
  expect(state.library.records.find(record => record.id === bookmark.id).value.label).toBe("Named place");
}));

test("the desktop edit command saves an album and can restore automatic detection", () => fixture(async ({ media, paths }) => {
  await media.openPaths([paths[0]]);
  const mediaId = media.snapshot().libraryMediaId;
  const initial = await media.libraryRequest({ type: "state" });
  const recording = initial.library.records.find(record => record.id === mediaId);
  const save = value => media.libraryRequest({ type: "command", command: { type: "save", id: mediaId, kind: "media", value } });
  const edited = await save({ ...recording.value, album: "My album" });
  expect(edited.library.records.find(record => record.id === mediaId).value).toEqual({ ...recording.value, album: "My album" });
  const reset = await save(recording.value);
  expect(reset.library.records.find(record => record.id === mediaId).value).toEqual(recording.value);
}));

test("a pending YouTube library import does not block playback or attach subtitles to a newer selection", async () => {
  const videoId = "jNQXAC9IVRw";
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const extraction = Promise.withResolvers();
  await fixture(async ({ media, paths }) => {
    await media.openDownloaded(paths[0], url, true, "Original video");
    const mediaId = media.snapshot().libraryMediaId;
    const importing = media.libraryRequest({ type: "command", command: { type: "import-youtube", mediaId, language: "ru" } });
    await media.openPaths([paths[1]]);
    expect(media.snapshot().libraryMediaId).not.toBe(mediaId);
    extraction.resolve({ videoId, chapters: [], subtitles: "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n" });
    const state = await importing;
    expect(state.library.records.find(record => record.kind === "text")?.value.targetId).toBe(mediaId);
    await media.libraryRequest({ type: "command", command: { type: "play", mediaId, time: 1.25 } });
    expect(media.snapshot().time).toBe(1.25);
  }, { extractLibraryMetadata: (source, language) => { expect(source).toBe(url); expect(language).toBe("ru"); return extraction.promise; } });
});

test("native chapters and playlist order survive data export and advance once on EOF", () => fixture(async ({ media, paths, engine }) => {
  await media.openPaths(paths);
  let state = await media.libraryRequest({ type: "state" });
  const firstId = media.snapshot().libraryMediaId;
  expect(state.library.records.filter(record => record.kind === "chapter")).toHaveLength(2);
  const mediaIds = state.library.records.filter(record => record.kind === "media").map(record => record.id);
  state = await media.libraryRequest({ type: "command", command: { type: "save", kind: "playlist", value: { title: "Book", mediaIds } } });
  const playlistId = state.library.records.find(record => record.kind === "playlist").id;
  await media.libraryRequest({ type: "command", command: { type: "play", mediaId: firstId, playlistId } });
  const count = engine.loads.length;
  engine.ended = true;
  engine.state.time = 120;
  engine.state.paused = true;
  for (let idx = 0; idx < 30 && engine.loads.length === count; idx++) await new Promise(done => setTimeout(done, 25));
  expect(engine.loads).toHaveLength(count + 1);
  expect(engine.loads.at(-1)).toBe(paths[1]);
  expect(media.snapshot().libraryMediaId).toBe(mediaIds[1]);
  const exported = await media.libraryRequest({ type: "export" });
  expect(exported.archive).not.toContain(paths[0]);
  const archive = await decodeArchive(exported.archive);
  expect(archive.payload.records.find(record => record.kind === "playlist").value.mediaIds).toEqual(mediaIds);
}));

test("repeat, shuffle and the A-B loop follow the shared rules on EOF and after a restart", () => fixture(async ({ profile, media, paths, engine }) => {
  const settle = async done => { for (let idx = 0; idx < 40 && !done(); idx++) await new Promise(next => setTimeout(next, 25)); expect(done()).toBe(true); };
  const finish = () => { engine.state.time = 120; engine.state.paused = true; engine.ended = true; };
  const loops = [];
  engine.setAudioLoop = async loop => { loops.push(loop); };
  await media.openPaths(paths);
  const firstId = media.snapshot().libraryMediaId;
  // Without a queue, repeat starts the same recording again without a reload.
  const loads = engine.loads.length;
  await media.command({ type: "repeat", value: "queue" });
  finish();
  await settle(() => engine.state.time === 0 && !engine.state.paused);
  expect(engine.loads).toHaveLength(loads);
  let state = await media.libraryRequest({ type: "state" });
  const mediaIds = state.library.records.filter(record => record.kind === "media").map(record => record.id);
  state = await media.libraryRequest({ type: "command", command: { type: "save", kind: "playlist", value: { title: "Book", mediaIds } } });
  const playlistId = state.library.records.find(record => record.kind === "playlist").id;
  await media.command({ type: "shuffle", value: true });
  await media.libraryRequest({ type: "command", command: { type: "play", mediaId: firstId, playlistId } });
  expect(media.snapshot().playlistQueue).toMatchObject({ mediaIds, idx: 0, order: [0, 1] });
  finish();
  await settle(() => media.snapshot().libraryMediaId === mediaIds[1]);
  // The whole queue repeats: after the last entry the first one plays.
  finish();
  await settle(() => media.snapshot().libraryMediaId === mediaIds[0]);
  await media.command({ type: "repeat", value: "one" });
  finish();
  await settle(() => engine.state.time === 0 && !engine.state.paused);
  expect(media.snapshot().libraryMediaId).toBe(mediaIds[0]);
  const saved = JSON.parse(await readFile(join(profile, "playback.json"), "utf8"));
  expect(saved).toMatchObject({ repeat: "one", shuffle: true, queue: { mediaIds, idx: 0, order: [0, 1] } });
  await media.command({ type: "shuffle", value: false });
  expect(media.snapshot().playlistQueue).toEqual({ id: playlistId, mediaIds, idx: 0 });
  const id = media.snapshot().currentId, rewinds = () => media.snapshot().sleep.timeline.filter(marker => marker.kind === "rewind").length;
  engine.state.time = 10;
  await media.command({ type: "ab-loop", id });
  engine.state.time = 10.8;
  await media.command({ type: "ab-loop", id });
  expect(media.snapshot().abLoop).toEqual({ start: 10, end: 10.8 });
  expect(loops.at(-1)).toEqual({ start: 10, end: 10.8 });
  expect(engine.state.time).toBe(10);
  // The jump from B to A is not a rewind by the person.
  engine.state.time = 10.7;
  await new Promise(done => setTimeout(done, 700));
  engine.state.time = 10.1;
  await new Promise(done => setTimeout(done, 700));
  expect(rewinds()).toBe(0);
  await media.openPaths([paths[1]]);
  expect(media.snapshot().abLoop).toBeNull();
}), 20000);

test("native data replacement pauses playback and cannot overwrite imported progress or settings", () => fixture(async ({ media, paths, engine }) => {
  await media.openPaths(paths);
  await media.command({ type: "seek", time: 40 });
  const exported = await media.libraryRequest({ type: "export" });
  const archive = await decodeArchive(exported.archive);
  const incoming = structuredClone(archive.payload);
  const progress = incoming.records.find(record => record.kind === "progress" && record.value.mediaId === media.snapshot().libraryMediaId);
  progress.value.position = 10;
  progress.updatedAt++;
  delete progress.revision; // Simulate an edited legacy archive without causal metadata.
  const settings = incoming.records.find(record => record.kind === "settings");
  settings.value.speed = 1.5;
  settings.updatedAt++;
  delete settings.revision;
  const preview = await media.libraryRequest({ type: "preview-import", archive: await encodeArchive(incoming) });
  await media.libraryRequest({ type: "import", preferIncoming: true, token: preview.token });
  expect(engine.state.paused).toBe(true);
  expect(media.snapshot().currentId).toBeNull();
  expect(media.snapshot().speed).toBe(1.5);
  await media.libraryRequest({ type: "export" });
  const state = await media.libraryRequest({ type: "state" });
  expect(state.library.records.find(record => record.id === progress.id).value.position).toBe(10);
  expect(state.recovery).not.toBeNull();
  await media.command({ type: "select", id: media.snapshot().items[0].id });
  expect(engine.state.time).toBe(10);
}));

test("a different window cannot replace an archive that is already being reviewed", () => fixture(async ({ media, paths }) => {
  await media.openPaths(paths);
  const exported = await media.libraryRequest({ type: "export" });
  const first = await media.libraryRequest({ type: "preview-import", archive: exported.archive });
  const secondLibrary = (await decodeArchive(exported.archive)).payload;
  secondLibrary.records.find(record => record.kind === "settings").value.speed = 2;
  delete secondLibrary.records.find(record => record.kind === "settings").revision;
  const second = await media.libraryRequest({ type: "preview-import", archive: await encodeArchive(secondLibrary) });
  const currentId = media.snapshot().currentId;
  await expect(media.libraryRequest({ type: "import", preferIncoming: true, token: first.token })).rejects.toMatchObject({ code: "changed" });
  expect(media.snapshot().currentId).toBe(currentId);
  await media.libraryRequest({ type: "import", preferIncoming: true, token: second.token });
  expect(media.snapshot().speed).toBe(2);
}));

test("folder merge keeps a paused loaded recording and refreshes its progress binding", () => fixture(async ({ media, paths, engine }) => {
  await media.openPaths(paths);
  const currentId = media.snapshot().currentId;
  let current = await media.libraryRequest({ type: "state" });
  const incoming = structuredClone(current.library);
  incoming.records.push({ id: "folder-note", kind: "note", updatedAt: 1, value: { targetId: current.mediaId, time: null, text: "From another device" } });
  await expect(media.libraryRequest({ type: "folder-merge", expected: await hashText(canonical(current.library)), archive: await encodeArchive(incoming) })).rejects.toMatchObject({ code: "changed" });
  await media.command({ type: "toggle" });
  await media.command({ type: "seek", time: 40 });
  current = await media.libraryRequest({ type: "state" });
  const result = await media.libraryRequest({ type: "folder-merge", expected: await hashText(canonical(current.library)), archive: await encodeArchive(incoming) });
  expect(result.library.records.some(record => record.id === "folder-note")).toBe(true);
  expect(media.snapshot().currentId).toBe(currentId); expect(engine.state.paused).toBe(true); expect(engine.state.time).toBe(40);
  await media.command({ type: "seek", time: 30 });
  const exported = await media.libraryRequest({ type: "export" });
  expect((await decodeArchive(exported.archive)).payload.records.some(record => record.kind === "progress" && record.value.position === 30)).toBe(true);
}));

test("local transcription continues independently of playback and captures its source", async () => {
  const recognition = Promise.withResolvers();
  let entered = false;
  await fixture(async ({ media, profile, paths }) => {
    const model = join(profile, "model.bin"); await writeFile(model, "local model");
    await media.openPaths(paths);
    const sourceId = media.snapshot().libraryMediaId;
    await media.libraryRequest({ type: "transcription", command: { type: "configure", config: { executable: process.execPath, ffmpeg: process.execPath, model, language: "en" } } });
    await media.libraryRequest({ type: "transcription", command: { type: "start", mediaId: sourceId } });
    for (let idx = 0; idx < 100 && !entered; idx++) await Bun.sleep(5);
    expect(entered).toBe(true);
    await media.command({ type: "speed", value: 1.5 });
    await media.openPaths([paths[1]]);
    expect(media.snapshot().libraryMediaId).not.toBe(sourceId);
    recognition.resolve();
    let job;
    for (let idx = 0; idx < 100; idx++) { job = (await media.libraryRequest({ type: "transcription", command: { type: "state" } })).job; if (job.phase === "complete") break; await Bun.sleep(5); }
    expect(job.phase).toBe("complete");
    const result = await media.libraryRequest({ type: "state" });
    expect(result.library.records.find(record => record.id === job.recordId).value).toMatchObject({ targetId: sourceId, role: "transcript" });
  }, { transcription: { run: async (executable, args, options) => {
    if (args.includes("-i")) { await writeFile(args.at(-1), "PCM"); return; }
    entered = true; await recognition.promise;
    await writeFile(args[args.indexOf("-of") + 1] + ".vtt", "WEBVTT\n\n00:01.000 --> 00:03.000\nCaptured text\n");
  } } });
});

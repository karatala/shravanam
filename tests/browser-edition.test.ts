import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import wasmFile from "@sqlite.org/sqlite-wasm/sqlite3.wasm" with { type: "file" };
import { createBrowserPlayer } from "../src/browser-player";
import { browserSleepVoice, createBrowserSleep, type SleepSounds, type SleepVoice } from "../src/browser-sleep";
import { loadBrowserSqlite } from "../src/data/browser-database";
import { connectBrowserLibrary } from "../src/data/browser-store";
import type { PlaybackState } from "../src/playback";
import { memoryIndexedDb, memoryLocalStorage } from "./browser-storage";

const names = ["indexedDB", "localStorage", "window", "document"], originals = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name)), sqlite = loadBrowserSqlite(async () => await readFile(wasmFile));
beforeEach(() => {
  const values = [memoryIndexedDb().indexedDB, memoryLocalStorage({}), new EventTarget(), Object.assign(new EventTarget(), { hidden: false })];
  names.forEach((name, idx) => Object.defineProperty(globalThis, name, { configurable: true, value: values[idx] }));
});
const players: Awaited<ReturnType<typeof createBrowserPlayer>>[] = [];
afterEach(async () => { for (const player of players.splice(0)) await player.dispose(); });
afterAll(() => { names.forEach((name, idx) => { if (originals[idx]) Object.defineProperty(globalThis, name, originals[idx]!); else Reflect.deleteProperty(globalThis, name); }); });

/** A media element. `refuses`: the site does not let a page process its sound. */
class Media extends EventTarget {
  paused = true; currentTime = 0; duration = 240; readyState = 1; ended = false; error: unknown = null; volume = 1; refuses = false; tries: (string | null)[] = [];
  src = ""; crossOrigin: string | null = null; preservesPitch = true; defaultPlaybackRate = 1; playbackRate = 1;
  async play() { this.paused = false; this.dispatchEvent(new Event("play")); }
  pause() { if (this.paused) return; this.paused = true; this.dispatchEvent(new Event("pause")); }
  removeAttribute(name: string) { if (name === "src") this.src = ""; }
  load() { if (!this.src) return; this.tries.push(this.crossOrigin); this.dispatchEvent(new Event(this.refuses && this.crossOrigin ? "error" : "loadedmetadata")); }
}
async function start(media: Media, library: Awaited<ReturnType<typeof connectBrowserLibrary>>) {
  let state!: PlaybackState;
  const player = await createBrowserPlayer(media as unknown as HTMLVideoElement, value => { state = value; }, library, null);
  players.push(player);
  return { player, state: () => state };
}
const address = "https://example.com/books/Chapter%201.mp3?key=1";

test("a direct link becomes a recording, plays without effects when its site refuses them, and opens paused after a restart", async () => {
  const library = await connectBrowserLibrary(() => sqlite), media = new Media();
  media.refuses = true;
  const { player, state } = await start(media, library);
  await player.command({ type: "open-youtube", url: address });
  expect(media.src).toBe(address);
  expect(media.tries).toEqual(["anonymous", null]);
  expect(state()).toMatchObject({ error: null, loading: false, paused: false, audioEffectsSupported: false });
  const records = (await library.snapshot()).records, recording = records.find(record => record.kind === "media")!;
  expect(recording).toMatchObject({ value: { title: "Chapter 1", mediaType: "audio", file: null } });
  expect(records.find(record => record.kind === "source")).toMatchObject({ value: { url: address, sourceType: "site" } });
  media.currentTime = 30; await player.command({ type: "pause", value: true });
  await player.dispose(); players.length = 0;

  const next = new Media(), again = await start(next, library);
  await again.player.restoreLast();
  expect(again.state()).toMatchObject({ currentId: recording.id, paused: true, time: 30 });
  expect((await library.snapshot()).records.filter(record => record.kind === "media")).toHaveLength(1);
  // A jump exactly to the end of a file from the network breaks it in Chromium, so a finished link opens just before the end.
  await again.player.command({ type: "seek", id: recording.id, time: 240 });
  expect(next.currentTime).toBeCloseTo(239.9);
});

test("a page of a site is refused with its own message and keeps the open recording", async () => {
  const { player, state } = await start(new Media(), await connectBrowserLibrary(() => sqlite));
  await player.command({ type: "open-youtube", url: address });
  const id = state().currentId;
  await player.command({ type: "open-youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
  expect(state()).toMatchObject({ currentId: id, error: { code: "browser-link" } });
});

test("edits of a recording are saved, removed and found by another tab", async () => {
  const library = await connectBrowserLibrary(() => sqlite), { mediaId } = await library.openLink(address, "Chapter 1", "audio", 0);
  await library.saveRecords({ type: "save", kind: "note", value: { targetId: mediaId, text: "A note", time: null } });
  await library.saveRecords({ type: "save-marks", marks: [{ kind: "bookmark", value: { mediaId, time: 5, label: "Here" } }, { kind: "chapter", value: { mediaId, start: 0, end: 60, title: "One" } }] });
  const other = await connectBrowserLibrary(() => sqlite), kinds = async () => (await other.snapshot()).records.flatMap(record => ["note", "bookmark", "chapter"].includes(record.kind) ? [record.kind] : []).sort();
  expect(await kinds()).toEqual(["bookmark", "chapter", "note"]);
  const bookmark = (await other.snapshot()).records.find(record => record.kind === "bookmark")!;
  await library.saveRecords({ type: "save", kind: "bookmark", id: bookmark.id, value: { mediaId, time: 5, label: "Renamed" } });
  expect((await other.snapshot()).records.find(record => record.kind === "bookmark")).toMatchObject({ value: { label: "Renamed" } });
  await library.saveRecords({ type: "remove-bookmarks", ids: [bookmark.id] });
  expect(await kinds()).toEqual(["chapter", "note"]);
  expect((await other.recovery())?.library.records.some(record => record.id === bookmark.id)).toBe(true);
});

function sleepFixture() {
  const media = new Media(), played: string[] = [];
  let locked: boolean | undefined, clock = 0;
  const now = performance.now;
  performance.now = () => clock;
  const voice: SleepVoice = { voices: () => [{ id: "one", name: "One", language: "en-US" }], speak: effect => { played.push(`speech ${effect.text}`); }, stop() {} };
  const sounds: SleepSounds = { play: effect => { played.push(effect.type); }, stop() {}, prepare() {}, dispose() {} };
  const create = () => createBrowserSleep({ element: media, mediaId: () => "m-1", play: () => media.play(), changed() {}, storage: localStorage, lock: { locked: () => locked, async request() {}, dispose() {} }, sounds, voice });
  return { media, played, create, sleep: create(), lock: (value: boolean | undefined) => { locked = value; }, async pass(timer: ReturnType<typeof create>, seconds: number) { for (let second = 0; second < seconds; second++) { clock += 1000; if (!media.paused) media.currentTime++; await timer.tick(); } }, end() { performance.now = now; } };
}

test("the browser timer counts only with a locked screen, starts again after unlock and then pauses", async () => {
  const { media, played, create, sleep, lock, pass, end } = sleepFixture();
  try {
    const { settings, speech } = sleep.state();
    await sleep.command({ type: "configure", settings: { ...settings, firstMinutes: 1, repeats: 0, signalSeconds: 5 }, speech });
    media.paused = false;
    await sleep.command({ type: "start" });
    await pass(sleep, 120);
    expect(sleep.state()).toMatchObject({ phase: "countdown", remainingSeconds: 60, waitingFor: "screen-state", voices: [{ id: "one" }] });
    lock(true); await pass(sleep, 31); lock(false); await pass(sleep, 2);
    expect(sleep.state()).toMatchObject({ phase: "countdown", remainingSeconds: 60, waitingFor: "lock" });
    lock(true); await pass(sleep, 62);
    expect(sleep.state().phase).toBe("signal");
    expect(played).toContain("signal-start");
    // The countdown says the remaining minutes, as on the computer and on the phone.
    expect(played.some(item => /^speech .*1/.test(item))).toBe(true);
    await pass(sleep, 6);
    expect(sleep.state().phase).toBe("paused");
    expect(media.paused).toBe(true);
    // The settings and the sleep marks are there after a reload of the page.
    const reloaded = create(); await reloaded.tick();
    expect(reloaded.state()).toMatchObject({ settings: { firstMinutes: 1, repeats: 0 }, phase: "idle" });
    expect(reloaded.state().timeline.map(marker => marker.kind)).toContain("sleep");
  } finally { end(); }
});

test("the page speaks only with the voices of the computer and tells when there is none", () => {
  const spoken: unknown[] = [], failed: string[] = [], voices = [{ voiceURI: "net", name: "Net", lang: "en-US", localService: false }, { voiceURI: "own", name: "Own", lang: "en-GB", localService: true }];
  const speech = { getVoices: () => voices, cancel() {}, speak: (phrase: unknown) => { spoken.push(phrase); } } as unknown as SpeechSynthesis;
  Object.defineProperty(globalThis, "SpeechSynthesisUtterance", { configurable: true, value: class { voice = null; lang = ""; constructor(public text: string) {} } });
  try {
    const voice = browserSleepVoice(speech), effect = { type: "speech" as const, text: "10:30", voice: "system-default", language: "en" };
    expect(voice.voices().map(item => item.id)).toEqual(["own"]);
    voice.speak(effect, message => failed.push(message));
    expect(spoken).toMatchObject([{ text: "10:30", lang: "en-GB", voice: { voiceURI: "own" } }]);
    voices.pop(); voice.speak(effect, message => failed.push(message));
    expect(spoken).toHaveLength(1); expect(failed[0]).toContain("Установите системный голос");
  } finally { Reflect.deleteProperty(globalThis, "SpeechSynthesisUtterance"); }
});

test("a refused screen permission leaves the timer off and tells what to allow", async () => {
  const media = new Media(); media.paused = false;
  const sleep = createBrowserSleep({ element: media, mediaId: () => "m-1", play: () => media.play(), changed() {}, storage: localStorage, lock: { locked: () => undefined, request: () => Promise.reject(new Error("Allow it. / Разрешите.")), dispose() {} }, sounds: { play() {}, stop() {}, prepare() {}, dispose() {} }, voice: browserSleepVoice(undefined) });
  await sleep.command({ type: "start" });
  expect(sleep.state()).toMatchObject({ phase: "idle", error: "Allow it. / Разрешите." });
});

import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createConfigFile } from "../desktop/config-file.js";
import { createMediaPlayer } from "../desktop/media.js";
import { stateFile } from "./open-library";
import { createBrowserPlayer } from "../src/browser-player";
import { defaultSettings } from "../src/data/model";
import type { BrowserRecent, browserLibrary } from "../src/data/browser-store";
import type { PlaybackState } from "../src/playback";
import { defaultSleepSettings, defaultSpeechSettings } from "../src/sleep";

class DesktopPlayer {
  state = { time: 0, duration: 120, paused: true, speed: 1, loading: false, volume: 80 };
  loaded = false; ended = false; audioOnly = true; loads: { path: string; position: number; autoplay: boolean }[] = [];
  async load(path: string, speed: number, position: number, autoplay: boolean) { this.loaded = true; this.loads.push({ path, position, autoplay }); Object.assign(this.state, { time: position, speed, paused: !autoplay }); }
  async request(command: unknown[]) { if (command[0] === "get_property") return []; if (command[0] === "set_property") this.state[command[1] === "pause" ? "paused" : String(command[1]) as keyof typeof this.state] = command[2] as never; if (command[0] === "seek") this.state.time = Number(command[1]); }
  async setAudioOnly(value: boolean) { this.audioOnly = value; }
  async close() {}
}
const desktopPlayers: Awaited<ReturnType<typeof createMediaPlayer>>[] = [];
const browserPlayers: Awaited<ReturnType<typeof createBrowserPlayer>>[] = [];
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window"), originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
afterEach(async () => {
  for (const player of desktopPlayers.splice(0)) await player.close();
  for (const player of browserPlayers.splice(0)) await player.dispose();
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow); else Reflect.deleteProperty(globalThis, "window");
  if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument); else Reflect.deleteProperty(globalThis, "document");
});
async function desktopFixture() {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "startup-resume-")), file = join(profile, "book.wav");
  await writeFile(file, "local fixture");
  let resolutions = 0, engine: DesktopPlayer;
  class Player extends DesktopPlayer { constructor() { super(); engine = this; } }
  const dependencies = { Player, resolveYouTube: async () => { resolutions++; return { url: "https://fixture.invalid/stream", title: "Last YouTube recording", headers: [], chapters: [] }; } };
  const open = async () => { const player = await createMediaPlayer(profile, dependencies); desktopPlayers.push(player); return player; };
  return { profile, file, open, engine: () => engine!, resolutions: () => resolutions };
}
test("startup restores the last YouTube recording paused at a deliberate rewind without extraction", async () => {
  const fixture = await desktopFixture(), first = await fixture.open();
  await first.openPaths([fixture.file]); await first.command({ type: "seek", time: 70 });
  await first.command({ type: "open-youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
  await first.command({ type: "seek", time: 80 }); await first.command({ type: "seek", time: 18.5 });
  const id = first.snapshot().currentId, libraryMediaId = first.snapshot().libraryMediaId;
  await first.close(); desktopPlayers.splice(desktopPlayers.indexOf(first), 1);
  const second = await fixture.open(), resolved = fixture.resolutions(); await second.restoreLast();
  expect(second.snapshot()).toMatchObject({ currentId: id, libraryMediaId, time: 18.5, paused: true, loading: false, duration: 120, audioAuditionReady: false });
  expect(second.snapshot().items.find(item => item.id === id)?.libraryMediaId).toBe(libraryMediaId);
  expect(second.snapshot().recentLinks?.find(item => item.id === id)?.libraryMediaId).toBe(libraryMediaId);
  expect(second.snapshot().recent[0]?.libraryMediaId).toBeTruthy();
  expect(second.snapshot().items[0].name).toBe("Last YouTube recording"); expect(fixture.engine().loads).toHaveLength(0); expect(fixture.resolutions()).toBe(resolved);
  await second.restoreLast(); expect(fixture.engine().loads).toHaveLength(0);
  await second.command({ type: "seek", time: 11.5 }); expect(second.snapshot().time).toBe(11.5); expect(fixture.resolutions()).toBe(resolved);
  await second.command({ type: "toggle" }); expect(fixture.resolutions()).toBe(resolved + 1); expect(fixture.engine().loads.at(-1)).toMatchObject({ position: 11.5, autoplay: true });
  expect(second.snapshot().audioAuditionReady).toBe(true);
});
test("startup keeps a completed local recording at the end, while Play restarts it", async () => {
  const fixture = await desktopFixture(), first = await fixture.open(); await first.openPaths([fixture.file]);
  await first.command({ type: "seek", time: 120 }); await first.command({ type: "pause", value: true });
  const id = first.snapshot().currentId; await first.close(); desktopPlayers.splice(desktopPlayers.indexOf(first), 1);
  const second = await fixture.open(); await second.restoreLast();
  expect(second.snapshot()).toMatchObject({ currentId: id, time: 120, paused: true }); expect(fixture.engine().loads).toEqual([{ path: fixture.file, position: 120, autoplay: false }]);
  await second.command({ type: "toggle" }); expect(second.snapshot()).toMatchObject({ time: 0, paused: false });
});
test("a newer explicit file request wins over startup restoration", async () => {
  const fixture = await desktopFixture(), first = await fixture.open(); await first.command({ type: "open-youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
  await first.close(); desktopPlayers.splice(desktopPlayers.indexOf(first), 1);
  const second = await fixture.open(); const restore = second.restoreLast(), explicit = second.openPaths([fixture.file]); await Promise.all([restore, explicit]);
  expect(fixture.engine().loads).toEqual([{ path: fixture.file, position: 0, autoplay: true }]); expect(second.snapshot().items.find(item => item.id === second.snapshot().currentId)?.name).toBe("book.wav");
});

test("desktop paused startup keeps the saved stop and Play applies sleep grace without replacing an explicit seek", async () => {
  for (const scenario of [{ secondsAgo: 65, seek: undefined, expected: 20 }, { secondsAgo: 5, seek: undefined, expected: 60 }, { secondsAgo: 65, seek: 60, expected: 60 }, { secondsAgo: 65, seek: 15, expected: 15 }]) {
    const fixture = await desktopFixture(), first = await fixture.open();
    await first.openPaths([fixture.file]); await first.command({ type: "seek", time: 60 }); await first.command({ type: "pause", value: true });
    const mediaId = first.snapshot().libraryMediaId!;
    await first.close(); desktopPlayers.splice(desktopPlayers.indexOf(first), 1);
    const stop = { id: "e-sleep-1", kind: "sleep", time: 60, from: 20, createdAt: Date.now() - scenario.secondsAgo * 1000 };
    await createConfigFile(fixture.profile).save({ Sleep: { FirstDelayMin: 1 } });
    await writeFile(stateFile(fixture.profile, "sleep.json"), JSON.stringify({ defaultsVersion: 1, settings: { ...defaultSleepSettings, firstMinutes: 1 }, speech: defaultSpeechSettings, markers: { [mediaId]: { mediaId, time: 20, pausedAt: 60, resumePending: true } }, timelineMarkers: { [mediaId]: [stop] } }));
    const second = await fixture.open(); await second.restoreLast();
    expect(second.snapshot()).toMatchObject({ time: 60, paused: true });
    if (scenario.seek !== undefined) await second.command({ type: "seek", time: scenario.seek });
    await second.command({ type: "toggle" });
    expect(second.snapshot()).toMatchObject({ time: scenario.expected, paused: false });
    expect(JSON.parse(await readFile(stateFile(fixture.profile, "sleep.json"), "utf8")).timelineMarkers[mediaId]).toContainEqual(stop);
    await second.close(); desktopPlayers.splice(desktopPlayers.indexOf(second), 1);
  }
});

test("a cold YouTube Play restores the sleep start through one fresh extraction while metadata startup stays paused", async () => {
  const fixture = await desktopFixture(), first = await fixture.open();
  await first.command({ type: "open-youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
  await first.command({ type: "seek", time: 60 }); await first.command({ type: "pause", value: true });
  const mediaId = first.snapshot().libraryMediaId!;
  await first.close(); desktopPlayers.splice(desktopPlayers.indexOf(first), 1);
  await createConfigFile(fixture.profile).save({ Sleep: { FirstDelayMin: 1 } });
  await writeFile(stateFile(fixture.profile, "sleep.json"), JSON.stringify({ defaultsVersion: 1, settings: { ...defaultSleepSettings, firstMinutes: 1 }, speech: defaultSpeechSettings, markers: { [mediaId]: { mediaId, time: 20, pausedAt: 60, resumePending: true } }, timelineMarkers: { [mediaId]: [{ id: "e-sleep-1", kind: "sleep", time: 60, from: 20, createdAt: Date.now() - 65_000 }] } }));
  const second = await fixture.open(), resolutions = fixture.resolutions(); await second.restoreLast();
  expect(second.snapshot()).toMatchObject({ time: 60, paused: true, audioAuditionReady: false }); expect(fixture.resolutions()).toBe(resolutions);
  await second.command({ type: "toggle" });
  expect(fixture.engine().loads.at(-1)).toMatchObject({ position: 20, autoplay: true }); expect(fixture.resolutions()).toBe(resolutions + 1);
});

class BrowserElement extends EventTarget {
  paused = true; currentTime = 0; duration = 120; readyState = 1; ended = false; error = null; src = ""; plays = 0;
  preservesPitch = true; defaultPlaybackRate = 1; playbackRate = 1;
  async play() { this.plays++; this.paused = false; this.dispatchEvent(new Event("play")); }
  pause() { this.paused = true; }
  removeAttribute(name: string) { if (name === "src") this.src = ""; }
  load() { if (this.src) this.dispatchEvent(new Event("loadedmetadata")); }
}
async function browserFixture(position: number, permission = "granted") {
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  Object.defineProperty(globalThis, "document", { configurable: true, value: Object.assign(new EventTarget(), { hidden: false }) });
  const file = new File(["book"], "book.mp3", { lastModified: 12 }); let queries = 0, requests = 0, reads = 0, state: PlaybackState;
  const handle = { async queryPermission() { queries++; return permission; }, async requestPermission() { requests++; return "granted"; }, async getFile() { reads++; return file; } };
  let recent = [{ id: "media", file: { name: file.name, size: file.size, lastModified: file.lastModified }, kind: "audio", handle }] as BrowserRecent[];
  const binding = { mediaId: "media", progressId: "progress", generation: 0 };
  const library = { async playbackDefaults() { return { settings: { ...defaultSettings }, generation: 0 }; }, async recentFiles() { return recent; }, async rememberRecent(entries: BrowserRecent[]) { recent = entries; }, async openMedia() { return binding; }, async position(_binding: unknown, pausedStartup: boolean) { return position === 120 ? pausedStartup ? 120 : 0 : position; }, async tapeRate() { return 100; }, async audioEffects() { return undefined; }, async saveProgress() {} };
  const element = new BrowserElement(), player = await createBrowserPlayer(element as unknown as HTMLVideoElement, next => state = next, library as unknown as Awaited<ReturnType<typeof browserLibrary>>); browserPlayers.push(player);
  return { player, element, state: () => state!, access: () => ({ queries, requests, reads }) };
}
test("browser startup reuses only an existing read grant and preserves the exact paused position", async () => {
  const fixture = await browserFixture(35.75); expect(fixture.state().audioAuditionReady).toBe(false); await fixture.player.restoreLast();
  expect(fixture.state()).toMatchObject({ currentId: "media", time: 35.75, paused: true, audioAuditionReady: true }); expect(fixture.element.plays).toBe(0); expect(fixture.access()).toEqual({ queries: 1, requests: 0, reads: 1 });
  expect(fixture.state().items[0].libraryMediaId).toBe("media"); expect(fixture.state().recent[0].libraryMediaId).toBe("media");
  await fixture.player.restoreLast(); expect(fixture.access().queries).toBe(1);
});
test("browser startup retains a completed recording's end and does not prompt for revoked access", async () => {
  const ended = await browserFixture(120); await ended.player.restoreLast(); expect(ended.state()).toMatchObject({ time: 120, paused: true }); expect(ended.element.plays).toBe(0);
  const denied = await browserFixture(35, "prompt"); await denied.player.restoreLast(); expect(denied.access()).toEqual({ queries: 1, requests: 0, reads: 0 }); expect(denied.state().error?.code).toBe("recent-access"); expect(denied.element.plays).toBe(0);
});

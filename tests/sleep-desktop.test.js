import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { createMediaPlayer } from "../desktop/media.js";
import { openSleepController, stateFile } from "./open-library.ts";
import { defaultSleepSettings, defaultSpeechSettings } from "../src/sleep.ts";

async function fixture(check) {
  await mkdir("tmp", { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "sleep-desktop-"));
  const path = join(profile, "book.wav");
  await writeFile(path, "fixture");
  let engine;
  const alerts = [];
  function spawnSound() {
    const child = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.end = input => { alerts.push(Buffer.from(input, "base64")); setImmediate(() => child.emit("exit", 0)); };
    child.kill = () => child.emit("exit", null, "SIGTERM");
    return child;
  }
  class Player {
    constructor() { engine = this; this.state = { time: 0, duration: 900, paused: true, speed: 1, loading: false, volume: 80 }; this.loaded = false; this.audioOnly = true; this.ended = false; }
    async load(path, speed, time, autoplay) { this.loaded = true; Object.assign(this.state, { speed, time, paused: !autoplay }); }
    async request(command) {
      if (command[0] === "get_property") return [];
      if (command[0] === "set_property") this.state[command[1] === "pause" ? "paused" : command[1]] = command[2];
      if (command[0] === "seek") this.state.time = command[1];
    }
    async close() {}
  }
  const media = await createMediaPlayer(profile, { Player, screenLocked: () => true, notificationAudio: { platform: "win32", spawn: spawnSound } });
  try {
    await media.openPaths([path]);
    await media.sleepCommand({ type: "configure", settings: { ...structuredClone(defaultSleepSettings), firstMinutes: 1, repeats: 0 }, speech: defaultSpeechSettings });
    await media.sleepCommand({ type: "start" });
    await check({ media, engine, profile, alerts });
  } finally { await media.close(); }
}

async function until(check) {
  for (let idx = 0; idx < 60; idx++) {
    if (check()) return;
    await new Promise(done => setTimeout(done, 25));
  }
  expect(check()).toBe(true);
}

test("desktop commands save rewind and pause markers and restart the active timer without resuming a manual pause", () => fixture(async ({ media, engine, profile }) => {
  await media.command({ type: "seek", time: 40 });
  await until(() => media.snapshot().sleep.remainingSeconds < 59.6);
  await media.command({ type: "seek", time: 12 });
  expect(media.snapshot().sleep.timeline.at(-1)).toMatchObject({ kind: "rewind", time: 40 });
  expect(media.snapshot().sleep.remainingSeconds).toBe(60);
  await media.command({ type: "pause", value: true });
  expect(media.snapshot().sleep.timeline.at(-1)).toMatchObject({ kind: "pause", time: 12 });
  expect(engine.state.paused).toBe(true);
  const mediaId = media.snapshot().libraryMediaId;
  await media.libraryRequest({ type: "command", command: { type: "save", kind: "bookmark", value: { mediaId, time: 12, label: "Interesting" } } });
  expect(media.snapshot().sleep.timeline.at(-1)).toMatchObject({ kind: "bookmark", time: 12 });
  expect(engine.state.paused).toBe(true);
  const saved = JSON.parse(await readFile(stateFile(profile, "sleep.json"), "utf8"));
  expect(saved.timelineMarkers[mediaId].map(marker => marker.kind)).toEqual(["rewind", "pause", "bookmark"]);
  const reopened = await openSleepController(dirname(stateFile(profile, "sleep.json")));
  await reopened.tick({ mediaId, time: 12, playing: false, volume: 80 }, 0);
  expect(reopened.snapshot().phase).toBe("idle");
  expect(reopened.snapshot().timeline).toEqual(saved.timelineMarkers[mediaId]);
}));

test("direct mpv controls are detected from native samples and reset the timer for volume changes in either direction", () => fixture(async ({ media, engine }) => {
  await media.command({ type: "seek", time: 60 });
  engine.state.paused = true;
  await until(() => media.snapshot().sleep.timeline.some(marker => marker.kind === "pause" && marker.time === 60));
  engine.state.time = 10;
  await until(() => media.snapshot().sleep.timeline.some(marker => marker.kind === "rewind" && marker.time === 60));
  expect(engine.state.paused).toBe(true);
  engine.state.paused = false;
  await until(() => media.snapshot().sleep.remainingSeconds < 59.6);
  engine.state.volume = 65;
  await until(() => media.snapshot().sleep.remainingSeconds > 59.8);
  await until(() => media.snapshot().sleep.remainingSeconds < 59.6);
  engine.state.volume = 85;
  await until(() => media.snapshot().sleep.remainingSeconds > 59.8);
}));

test("pause and starting a paused timer play two reset bursts without changing source position or play state", () => fixture(async ({ media, engine, alerts }) => {
  await new Promise(done => setTimeout(done, 800));
  const position = engine.state.time;
  await media.command({ type: "pause", value: true });
  await until(() => alerts.length === 1);
  expect(alerts[0].readUInt32LE(40)).toBe(5760);
  expect(alerts[0].subarray(1964, 3884).every(value => value === 0)).toBe(true);
  expect(engine.state.paused).toBe(true);
  expect(engine.state.time).toBe(position);
  await new Promise(done => setTimeout(done, 800));
  await media.sleepCommand({ type: "start" });
  await until(() => alerts.length === 2);
  expect(alerts[1].readUInt32LE(40)).toBe(5760);
  expect(engine.state.paused).toBe(true);
  expect(engine.state.time).toBe(position);
}));

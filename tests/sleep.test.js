import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { AdaptiveSleepTimer, createSleepController, scheduleKey, sleepSignalFilter, spokenTime } from "../desktop/sleep.js";
import { createSpeechService } from "../desktop/speech.js";
import { defaultSleepSettings, defaultSpeechSettings, validSleepCommand } from "../src/sleep.ts";
import { MpvPlayer } from "../desktop/mpv.js";

const mpvBinary = Bun.which(process.platform === "win32" ? "mpv.exe" : "mpv");

function simulation(settings = defaultSleepSettings, speech = defaultSpeechSettings) {
  const timer = new AdaptiveSleepTimer(settings, speech);
  const context = { mediaId: "media-one", time: 0, playing: true, volume: 100, screenLocked: true };
  let now = 0;
  const effects = [];
  function apply(incoming) {
    effects.push(...incoming);
    for (const effect of incoming) {
      if (effect.type === "volume") context.volume = effect.value;
      if (effect.type === "pause") context.playing = false;
      if (effect.type === "resume") context.playing = true;
    }
    return incoming;
  }
  return { timer, context, effects, start() { return apply(timer.start(context, now)); }, step(seconds = 1, wallDate = new Date(2026, 10, 15, 12, 1)) { now += seconds * 1000; if (context.playing) context.time += seconds; return apply(timer.tick(context, now, wallDate)); }, advance(seconds) { for (let idx = 0; idx < seconds; idx++) this.step(); }, respond() { return apply(timer.respond(context, now)); } };
}

test("adaptive timer uses playing time, mixes three signals and preserves both sleep positions", () => {
  const check = simulation();
  check.start();
  check.advance(900);
  expect(check.timer.phase).toBe("signal");
  expect(check.context.volume).toBe(100);
  expect(check.timer.snapshot().marker).toEqual({ mediaId: "media-one", time: 900, pausedAt: null });
  check.advance(5 + 300);
  expect(check.timer.repeatsDone).toBe(1);
  expect(check.context.volume).toBeCloseTo(70);
  check.advance(5 + 300);
  expect(check.timer.repeatsDone).toBe(2);
  expect(check.context.volume).toBeCloseTo(49);
  check.advance(5);
  expect(check.context.playing).toBe(false);
  expect(check.timer.phase).toBe("paused");
  expect(check.timer.snapshot().marker).toEqual({ mediaId: "media-one", time: 900, pausedAt: 1515, resumePending: true });
  expect(check.effects.filter(effect => effect.type === "signal-start")).toHaveLength(3);
  check.step(181);
  expect(check.timer.phase).toBe("expired");
  check.context.volume = 60;
  check.step();
  expect(check.timer.phase).toBe("expired");
  check.context.playing = true;
  check.step();
  expect(check.timer.phase).toBe("countdown");
  expect(check.context.volume).toBe(100);
});

test("manual pause freezes countdown, seeking does not reset it, response restores volume", () => {
  const check = simulation();
  check.start();
  check.advance(20);
  check.context.playing = false;
  check.step(1000);
  expect(check.timer.remainingSeconds).toBe(880);
  check.context.time = 5000;
  check.context.playing = true;
  check.step();
  check.step();
  expect(check.timer.remainingSeconds).toBe(879);
  check.respond();
  expect(check.timer.remainingSeconds).toBe(900);
  check.advance(900 + 5 + 300);
  expect(check.context.volume).toBeCloseTo(70);
  check.context.volume = 75;
  check.step();
  expect(check.timer.phase).toBe("countdown");
  expect(check.timer.remainingSeconds).toBe(900);
  expect(check.context.volume).toBe(100);
});

test("a three-minute timer with two one-minute repeats stays playing until the third signal ends", () => {
  const check = simulation({ ...structuredClone(defaultSleepSettings), firstMinutes: 3, repeatMinutes: 1, repeats: 2 });
  check.start();
  check.advance(185);
  expect(check.context.playing).toBe(true);
  expect(check.timer.phase).toBe("repeat");
  check.advance(65);
  expect(check.context.playing).toBe(true);
  expect(check.timer.repeatsDone).toBe(1);
  check.advance(65);
  expect(check.context.playing).toBe(false);
  expect(check.timer.phase).toBe("paused");
  expect(check.effects.filter(effect => effect.type === "signal-start")).toHaveLength(3);
  expect(check.timer.snapshot().marker).toEqual({ mediaId: "media-one", time: 180, pausedAt: 315, resumePending: true });
});

(mpvBinary ? test : test.skip)("mixing a sleep signal into native playback keeps the media timeline after noise ends and removal", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "sleep-filter-native-"));
  await mkdir(join(profile, "mpv"));
  await writeFile(join(profile, "mpv/mpv.conf"), "ao=null\n");
  const fixture = join(profile, "silent.wav");
  const silence = Buffer.alloc(8000 * 2 * 60 + 44);
  silence.write("RIFF", 0); silence.writeUInt32LE(silence.length - 8, 4); silence.write("WAVEfmt ", 8);
  silence.writeUInt32LE(16, 16); silence.writeUInt16LE(1, 20); silence.writeUInt16LE(1, 22);
  silence.writeUInt32LE(8000, 24); silence.writeUInt32LE(16000, 28); silence.writeUInt16LE(2, 32); silence.writeUInt16LE(16, 34);
  silence.write("data", 36); silence.writeUInt32LE(silence.length - 44, 40);
  await writeFile(fixture, silence);
  const player = new MpvPlayer(profile, () => {});
  player.executablePath = mpvBinary;
  try {
    await player.load(fixture, 1, 30, true);
    const before = await player.request(["get_property", "time-pos"]);
    await player.request(["af", "add", sleepSignalFilter(0.4, 0)]);
    await new Promise(resolve => setTimeout(resolve, 1200));
    const afterNoise = await player.request(["get_property", "time-pos"]);
    expect(afterNoise).toBeGreaterThan(before + 0.5);
    await player.request(["af", "remove", "@shravanam-sleep"]);
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(await player.request(["get_property", "time-pos"])).toBeGreaterThanOrEqual(afterNoise - 0.1);
    expect(await player.request(["get_property", "pause"])).toBe(false);
    expect(await player.request(["get_property", "path"])).toBe(fixture);
    expect(player.loaded).toBe(true);
    const beforeReset = await player.request(["get_property", "time-pos"]);
    await player.request(["af", "add", sleepSignalFilter(0.12, 0, 1, 0.12)]);
    await new Promise(resolve => setTimeout(resolve, 600));
    expect(await player.request(["get_property", "time-pos"])).toBeGreaterThan(beforeReset + 0.25);
    await player.request(["af", "remove", "@shravanam-sleep"]);
  } finally { await player.close(); }
});

test("switching media restores the starting volume and resets the cycle", () => {
  const check = simulation();
  check.start();
  check.advance(900 + 5 + 300);
  expect(check.context.volume).toBeCloseTo(70);
  check.context.mediaId = "media-two";
  check.context.time = 0;
  const effects = check.step();
  expect(effects).toContainEqual({ type: "signal-stop" });
  expect(check.context.volume).toBe(100);
  expect(check.timer.remainingSeconds).toBe(900);
  expect(check.timer.repeatsDone).toBe(0);
  expect(check.timer.snapshot().marker).toBeNull();
  expect(check.timer.markers["media-one"].time).toBe(900);
});

test("no media cannot start a timer and overnight schedules use the starting day", () => {
  const timer = new AdaptiveSleepTimer();
  expect(() => timer.start({ mediaId: null, playing: false, volume: 100, time: 0 })).toThrow("Open an audio or video file first");
  const schedule = { enabled: true, start: "21:00", end: "06:00", days: [0] };
  expect(scheduleKey(new Date(2026, 10, 15, 23), schedule)).toBe("2026-10-15");
  expect(scheduleKey(new Date(2026, 10, 16, 2), schedule)).toBe("2026-10-15");
  expect(scheduleKey(new Date(2026, 10, 16, 6), schedule)).toBeNull();
  expect(scheduleKey(new Date(2026, 10, 16, 23), schedule)).toBeNull();
});

test("speech follows selected clock boundaries and is silent after a sleep pause", () => {
  const speech = { ...structuredClone(defaultSpeechSettings), enabled: true, intervalMinutes: 15, onlyWhilePaused: false, schedule: { enabled: false, start: "00:00", end: "00:00", days: [0] } };
  const check = simulation({ ...structuredClone(defaultSleepSettings), firstMinutes: 1, repeats: 0 }, speech);
  expect(check.step(1, new Date(2026, 10, 15, 21, 0))).toContainEqual({ type: "speech", text: "21:00", voice: "system-default" });
  expect(check.step(1, new Date(2026, 10, 15, 21, 0, 1)).some(effect => effect.type === "speech")).toBe(false);
  expect(check.step(1, new Date(2026, 10, 15, 21, 15, 5)).some(effect => effect.type === "speech")).toBe(false);
  check.start();
  check.advance(65);
  expect(check.timer.phase).toBe("paused");
  expect(check.step(1, new Date(2026, 10, 15, 21, 30)).some(effect => effect.type === "speech")).toBe(false);
  check.step(181);
  expect(check.timer.phase).toBe("expired");
  expect(check.step(1, new Date(2026, 10, 15, 21, 45)).some(effect => effect.type === "speech")).toBe(false);
  expect(spokenTime(new Date(2026, 10, 16, 0, 5), { ...speech, hourFormat: 12, phrase: "{hour} {minute}" })).toBe("12 05");
  expect(check.step(1, new Date(2026, 10, 16, 12, 0)).some(effect => effect.type === "speech")).toBe(false);
});

test("timer settings and sleep markers survive restart without starting playback", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "sleep-test-"));
  const controller = await createSleepController(profile);
  const context = { mediaId: "media-one", time: 0, playing: true, volume: 100, screenLocked: true };
  await controller.command({ type: "configure", settings: { ...structuredClone(defaultSleepSettings), firstMinutes: 1, repeats: 0 }, speech: defaultSpeechSettings }, context);
  await controller.command({ type: "start" }, context, 0);
  for (let idx = 1; idx <= 65; idx++) { context.time = idx; await controller.tick(context, idx * 1000); }
  const saved = JSON.parse(await readFile(join(profile, "sleep.json"), "utf8"));
  expect(saved.markers["media-one"]).toEqual({ mediaId: "media-one", time: 60, pausedAt: 65, resumePending: true });
  const reopened = await createSleepController(profile);
  await reopened.tick({ ...context, playing: false }, 0);
  expect(reopened.snapshot().phase).toBe("idle");
  expect(reopened.snapshot().marker.pausedAt).toBe(65);
  expect(validSleepCommand({ type: "configure", settings: { ...defaultSleepSettings, firstMinutes: -1 }, speech: defaultSpeechSettings })).toBe(false);
  expect(sleepSignalFilter(5, 1 / 3)).toContain("anoisesrc=color=brown");
  expect(sleepSignalFilter(5, 1 / 3, 2)).toContain("duration=10:");
  expect(sleepSignalFilter(5, 1 / 3, 2)).toContain("afade=t=out:st=9.6:d=0.4");
  expect(sleepSignalFilter(30, 1 / 3, 3)).toContain("duration=90:");
});

test("speech during pause requires playback in the current session and an available player", () => {
  const speech = { ...structuredClone(defaultSpeechSettings), enabled: true, schedule: { enabled: false, start: "00:00", end: "00:00", days: [0] } };
  const check = simulation(defaultSleepSettings, speech);
  check.context.playing = false;
  expect(check.step(1, new Date(2026, 10, 15, 12, 0)).some(effect => effect.type === "speech")).toBe(false);
  check.context.playing = true;
  check.step(1, new Date(2026, 10, 15, 12, 1));
  check.context.playing = false;
  expect(check.step(1, new Date(2026, 10, 15, 12, 30))).toContainEqual({ type: "speech", text: "12:30", voice: "system-default" });
  check.context.available = false;
  expect(check.step(1, new Date(2026, 10, 15, 13, 0)).some(effect => effect.type === "speech")).toBe(false);
});

test("clock announcements default to paused playback and stop when playback resumes", () => {
  const speech = { ...structuredClone(defaultSpeechSettings), enabled: true };
  const check = simulation(defaultSleepSettings, speech);
  expect(check.step(1, new Date(2026, 10, 15, 12, 0)).some(effect => effect.type === "speech")).toBe(false);
  check.context.playing = false;
  expect(check.step(1, new Date(2026, 10, 15, 12, 0, 1))).toContainEqual({ type: "speech", text: "12:00", voice: "system-default" });
  expect(check.step(.25, new Date(2026, 10, 15, 12, 0, 1, 250)).some(effect => effect.type === "speech")).toBe(false);
  check.context.playing = true;
  expect(check.step(1, new Date(2026, 10, 15, 12, 0, 2))).toContainEqual({ type: "speech-stop" });
});

test("legacy clock settings migrate without overwriting an explicit choice", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "clock-migration-"));
  const { onlyWhilePaused, ...legacySpeech } = defaultSpeechSettings;
  const save = speech => writeFile(join(profile, "sleep.json"), JSON.stringify({ defaultsVersion: 1, settings: defaultSleepSettings, speech }));
  await save({ ...legacySpeech, intervalMinutes: 15, voice: "selected" });
  const first = await createSleepController(profile);
  expect(first.snapshot().speech).toMatchObject({ onlyWhilePaused: true, intervalMinutes: 15, voice: "selected" });
  expect(JSON.parse(await readFile(join(profile, "sleep.json"), "utf8")).speech.onlyWhilePaused).toBe(true);
  await save({ ...legacySpeech, whilePaused: true });
  const second = await createSleepController(profile);
  expect(second.snapshot().speech.onlyWhilePaused).toBe(false);
  const reopened = await createSleepController(profile);
  expect(reopened.snapshot().speech.onlyWhilePaused).toBe(false);
  expect(validSleepCommand({ type: "configure", settings: defaultSleepSettings, speech: { ...legacySpeech, onlyWhilePaused: "yes" } })).toBe(false);
});

test("stopping speech during voice discovery cancels the pending announcement", async () => {
  const launches = [];
  const launch = (executable, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.end = () => {};
    child.kill = () => child.emit("exit", null, "SIGTERM");
    launches.push({ executable, args, child });
    return child;
  };
  const service = createSpeechService({ platform: "darwin", spawn: launch });
  const pending = service.speak({ text: "21:00", voice: "system-default" });
  expect(launches).toHaveLength(1);
  service.stop();
  launches[0].child.stdout.emit("data", Buffer.from("Milena ru_RU # Example\n"));
  launches[0].child.emit("exit", 0, null);
  await pending;
  expect(launches).toHaveLength(1);
  service.close();
});

test("automatic desktop speech selects the current language or English without a manual voice-list action", async () => {
  for (const [language, expected] of [["ru-RU", "Russian"], ["de-DE", "English"]]) {
    const launches = [];
    const launch = (executable, args) => {
      const child = new EventEmitter();
      child.stdout = new EventEmitter(); child.stdin = new EventEmitter();
      child.stdin.end = () => queueMicrotask(() => {
        if (args.includes("?")) child.stdout.emit("data", Buffer.from("English en_US # Example\nRussian ru_RU # Example\n"));
        child.emit("exit", 0, null);
      });
      child.kill = () => child.emit("exit", null, "SIGTERM");
      launches.push({ executable, args });
      return child;
    };
    const service = createSpeechService({ platform: "darwin", spawn: launch, language });
    await service.speak({ text: "2", voice: "system-default" });
    expect(launches[1].args).toEqual(["-v", expected, "-f", "-"]);
    service.close();
  }
});

test("the explicit voice refresh reads newly installed voices instead of a cached list", async () => {
  let calls = 0;
  const launch = () => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stdin = new EventEmitter();
    const content = ++calls === 1 ? "English en_US # Example\n" : "English en_US # Example\nRussian ru_RU # Example\n";
    child.stdin.end = () => queueMicrotask(() => { child.stdout.emit("data", Buffer.from(content)); child.emit("exit", 0, null); });
    child.kill = () => child.emit("exit", null, "SIGTERM");
    return child;
  };
  const service = createSpeechService({ platform: "darwin", spawn: launch });
  expect(await service.voices()).toHaveLength(1);
  expect(await service.voices()).toHaveLength(1);
  expect(await service.voices(true)).toHaveLength(2);
  expect(calls).toBe(2);
  service.close();
});

test("default migration retains an unreadable settings file and keeps its error visible", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "sleep-damaged-"));
  await writeFile(join(profile, "sleep.json"), "damaged");
  const controller = await createSleepController(profile);
  expect(controller.snapshot().error).toContain("Cannot read timer settings");
  expect(await readFile(join(profile, "sleep.json"), "utf8")).toBe("damaged");
  controller.close();
});

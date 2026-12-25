import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { AdaptiveSleepTimer } from "../src/sleep-engine";
import { defaultNotificationPreferences, notificationPreferences, validNotificationPreferences } from "../src/notifications";
import { defaultSleepSettings, defaultSpeechSettings, validSleepCommand, validSleepSettings } from "../src/sleep";
import { sleepSignalFilter } from "../desktop/sleep.js";
import { openSleepController } from "./open-library";
import { createNotificationAudio, notificationWave } from "../desktop/notification-audio.js";
import { prepareSleepAssets } from "../scripts/prepare-sleep.js";

const context = () => ({ mediaId: "book", time: 100, playing: true, available: true, volume: 100, screenLocked: true });
const date = new Date(2026, 10, 26, 13, 5);
async function directory() { await mkdir("tmp/notification-tests", { recursive: true }); return mkdtemp(join(resolve("tmp/notification-tests"), "event-")); }

test("notification defaults retain old countdown and clock choices and reject malformed rows", () => {
  const defaults = notificationPreferences({ debugCountdown: false }, { ...defaultSpeechSettings, enabled: true, phrase: "Сейчас {hour}:{minute}" });
  expect(defaults.reset.sound).toBe(true);
  expect(defaults.signal.sound).toBe(true);
  expect(defaults.countdown.speech).toBe(false);
  expect(defaults.clock.speech).toBe(true);
  expect(defaults.clock.text).toBe("Сейчас {hour}:{minute}");
  expect(validNotificationPreferences(defaults)).toBe(true);
  expect(validSleepSettings({ ...defaultSleepSettings, notifications: defaults })).toBe(true);
  expect(validNotificationPreferences({ ...defaults, reset: { ...defaults.reset, speech: true, text: "" } })).toBe(false);
  expect(validNotificationPreferences({ ...defaults, signal: { ...defaults.signal, soundId: "file:///outside" } })).toBe(false);
  expect(validSleepCommand({ type: "notifications", notifications: { ...defaults, pause: { ...defaults.pause, speech: "yes" } } })).toBe(false);
});

test("event edits are atomic and do not change timer timing or playback while each channel can be disabled", () => {
  const timer = new AdaptiveSleepTimer();
  const playback = context();
  timer.start(playback, 0);
  timer.tick(playback, 1000, date);
  const before = timer.remainingSeconds;
  const notifications = defaultNotificationPreferences(true);
  notifications.reset.sound = false;
  notifications.reset.speech = true;
  notifications.reset.text = "Осталось {minutes}";
  notifications.clock.speech = true;
  expect(timer.command({ type: "notifications", notifications }, playback, 1100, date)).toEqual([]);
  expect(timer.remainingSeconds).toBe(before);
  expect(timer.settings.firstMinutes).toBe(15);
  expect(timer.speech.enabled).toBe(true);
  const effects = timer.start(playback, 2000);
  expect(effects.some(effect => effect.type === "reset-signal")).toBe(false);
  expect(effects).toContainEqual({ type: "speech", text: "Осталось 26", voice: "system-default" });
  notifications.reset.speech = false;
  expect(timer.settings.notifications?.reset.speech).toBe(true);
  timer.command({ type: "notifications", notifications }, playback, 2100, date);
  expect(timer.start(playback, 3000)).toEqual([{ type: "speech-stop" }]);
});

test("muted sleep signals preserve every check and the final pause while selected sounds and phrases use total minutes", () => {
  const notifications = defaultNotificationPreferences(true);
  notifications.reset.sound = false;
  notifications.signal.sound = false;
  notifications.signal.speech = true;
  notifications.signal.text = "Сон через {minutes}";
  notifications.countdown.speech = false;
  notifications.sleep.sound = true;
  notifications.sleep.soundId = "white";
  notifications.sleep.speech = true;
  const timer = new AdaptiveSleepTimer({ ...defaultSleepSettings, firstMinutes: 1, repeatMinutes: 1, repeats: 1, signalSeconds: 2, notifications });
  const playback = context();
  timer.start(playback, 0);
  const effects = [];
  for (let seconds = 1; seconds <= 124; seconds++) {
    playback.time++;
    const step = timer.tick(playback, seconds * 1000, date);
    effects.push(...step);
    for (const effect of step) {
      if (effect.type === "volume") playback.volume = effect.value;
      if (effect.type === "pause") playback.playing = false;
    }
  }
  expect(effects.some(effect => effect.type === "signal-start")).toBe(false);
  expect(effects).toContainEqual({ type: "speech", text: "Сон через 2", voice: "system-default" });
  expect(effects).toContainEqual({ type: "notification-sound", seconds: 0.2, gain: defaultSleepSettings.signalGain, sound: "white" });
  expect(effects).toContainEqual({ type: "pause" });
  expect(timer.snapshot().timeline.map(marker => marker.kind)).toEqual(["signal", "signal", "sleep"]);
  expect(timer.snapshot().totalRemainingSeconds).toBe(0);
});

test("bookmark, pause and rewind alerts work with the timer off and do not start playback", () => {
  const notifications = defaultNotificationPreferences(true);
  for (const event of ["bookmark", "pause", "rewind"] as const) { notifications[event].sound = true; notifications[event].speech = true; }
  const timer = new AdaptiveSleepTimer({ ...defaultSleepSettings, notifications });
  const playback = { ...context(), playing: false };
  timer.tick(playback, 0, date);
  for (const event of ["bookmark", "pause", "rewind"] as const) {
    const effects = timer.command({ type: "activity", kind: event }, playback, 1000, date);
    expect(effects).toContainEqual({ type: "notification-sound", seconds: 0.2, gain: defaultSleepSettings.signalGain, sound: "tone" });
    expect(effects.some(effect => effect.type === "speech")).toBe(true);
    expect(effects.some(effect => effect.type === "resume")).toBe(false);
  }
  expect(timer.phase).toBe("idle");
  expect(timer.snapshot().timeline.map(marker => marker.kind)).toEqual(["bookmark", "pause", "rewind"]);
});

test("turning off an active signal stops its audio immediately without restarting the countdown", () => {
  const timer = new AdaptiveSleepTimer({ ...defaultSleepSettings, firstMinutes: 1 });
  const playback = context();
  timer.start(playback, 0);
  for (let seconds = 1; seconds <= 60; seconds++) timer.tick(playback, seconds * 1000, date);
  expect(timer.phase).toBe("signal");
  const remaining = timer.remainingSeconds;
  const notifications = defaultNotificationPreferences();
  notifications.signal.sound = false;
  expect(timer.command({ type: "notifications", notifications }, playback, 60000, date)).toEqual([{ type: "signal-stop" }]);
  expect(timer.remainingSeconds).toBe(remaining);
  notifications.signal.sound = true;
  notifications.signal.soundId = "tone";
  expect(timer.command({ type: "notifications", notifications }, playback, 60000, date)).toEqual([{ type: "signal-stop" }, { type: "signal-start", seconds: remaining, gain: defaultSleepSettings.signalGain, sound: "tone" }]);
});

test("a bookmark already saved in the library gets feedback without creating a second service bookmark", () => {
  const notifications = defaultNotificationPreferences(true);
  notifications.bookmark.speech = true;
  const timer = new AdaptiveSleepTimer({ ...defaultSleepSettings, notifications });
  const playback = context();
  timer.start(playback, 0);
  timer.tick(playback, 1000, date);
  const command = { type: "activity", kind: "bookmark", mediaId: "book", time: 12, recordMarker: false } as const;
  expect(validSleepCommand(command)).toBe(true);
  const effects = timer.command(command, playback, 1000, date);
  expect(effects).toContainEqual({ type: "speech", text: "Закладка", voice: "system-default" });
  expect(timer.snapshot().timeline).toEqual([]);
  expect(timer.remainingSeconds).toBe(900);
  timer.command({ type: "activity", kind: "bookmark" }, playback, 2000, date);
  expect(timer.snapshot().timeline).toHaveLength(1);
  expect(validSleepCommand({ ...command, kind: "pause" })).toBe(false);
  expect(timer.command({ ...command, mediaId: "previous" }, playback, 3000, date)).toEqual([]);
});

test("explicit pause cancels earlier speech but keeps its new pause or reset phrase through the paused tick", () => {
  for (const event of ["pause", "reset"] as const) {
    const notifications = defaultNotificationPreferences(true);
    notifications[event].speech = true;
    notifications[event].text = "Новая фраза паузы";
    const timer = new AdaptiveSleepTimer({ ...defaultSleepSettings, notifications });
    const playback = context();
    timer.start(playback, 0);
    const feedback = timer.command({ type: "activity", kind: "pause" }, playback, 1000, date);
    const speechIndex = feedback.findIndex(effect => effect.type === "speech");
    expect(feedback.findIndex(effect => effect.type === "speech-stop")).toBeLessThan(speechIndex);
    expect(feedback).toContainEqual({ type: "speech", text: "Новая фраза паузы", voice: "system-default" });
    expect(feedback).toContainEqual({ type: "reset-signal", seconds: 0.12, gapSeconds: 0.12, gain: defaultSleepSettings.signalGain, independent: true });
    playback.playing = false;
    expect(timer.tick(playback, 1001, date).some(effect => effect.type === "speech-stop")).toBe(false);
    expect(timer.tick(playback, 1500, date).some(effect => effect.type === "speech-stop")).toBe(false);
  }
  const timer = new AdaptiveSleepTimer();
  const playback = context();
  timer.tick(playback, 0, date);
  playback.playing = false;
  expect(timer.tick(playback, 1000, date)).toContainEqual({ type: "speech-stop" });
});

test("automatic pause cancels earlier speech but keeps the sleep phrase through the paused tick", () => {
  const notifications = defaultNotificationPreferences(true);
  notifications.sleep.speech = true;
  notifications.sleep.text = "Спокойной ночи";
  const timer = new AdaptiveSleepTimer({ ...defaultSleepSettings, firstMinutes: 1, signalSeconds: 1, repeats: 0, notifications });
  const playback = context();
  timer.start(playback, 0);
  let feedback = [];
  for (let seconds = 1; seconds <= 61; seconds++) feedback = timer.tick(playback, seconds * 1000, date);
  expect(feedback).toContainEqual({ type: "speech", text: "Спокойной ночи", voice: "system-default" });
  expect(feedback.findIndex(effect => effect.type === "speech-stop")).toBeLessThan(feedback.findIndex(effect => effect.type === "speech"));
  playback.playing = false;
  expect(timer.tick(playback, 61001, date).some(effect => effect.type === "speech-stop")).toBe(false);
  expect(timer.tick(playback, 62000, date).some(effect => effect.type === "speech-stop")).toBe(false);
});

test("two-burst reset WAV keeps the selected sound and an exact silent gap", () => {
  for (const sound of ["brown", "white", "tone"] as const) {
    const single = notificationWave(sound, 0.12, 0.3);
    const repeated = notificationWave(sound, 0.12, 0.3, 0.12);
    expect(repeated.readUInt32LE(40)).toBe(5760);
    expect(repeated.subarray(44, 1964)).toEqual(single.subarray(44));
    expect(repeated.subarray(1964, 3884).every(value => value === 0)).toBe(true);
    expect(repeated.subarray(3884)).toEqual(single.subarray(44));
  }
});

test("notifications survive desktop and packaged Android restarts without coupling to voice drafts", async () => {
  const path = await directory();
  const notifications = defaultNotificationPreferences(true);
  notifications.reset.soundId = "tone";
  notifications.bookmark.speech = true;
  notifications.bookmark.text = "Сохранено";
  const controller = await openSleepController(path);
  await controller.command({ type: "notifications", notifications }, context());
  const restored = await openSleepController(path);
  expect(restored.snapshot().settings.notifications).toEqual(notifications);
  expect(restored.snapshot().phase).toBe("idle");
  await prepareSleepAssets(path);
  const runtime: Record<string, any> = {};
  runInNewContext(await readFile(join(path, "shravanam_sleep.js"), "utf8"), runtime);
  const dispatch = (value: object) => JSON.parse(runtime.shravanamSleep(JSON.stringify({ context: context(), elapsedMs: 0, wallMs: date.getTime(), ...value })));
  dispatch({ type: "init", saved: {} });
  const saved = dispatch({ type: "command", command: { type: "notifications", notifications } }).saved;
  expect(saved.settings.notifications).toEqual(notifications);
  dispatch({ type: "init", saved });
  const result = dispatch({ type: "command", command: { type: "activity", kind: "bookmark" } });
  expect(result.effects).toContainEqual({ type: "speech", text: "Сохранено", voice: "system-default" });
  expect(result.state.notificationSettingsSupported).toBe(true);
  const brown = await readFile(join(path, "shravanam_sleep_noise.pcm"));
  const white = await readFile(join(path, "shravanam_sleep_white.pcm"));
  const tone = await readFile(join(path, "shravanam_sleep_tone.pcm"));
  expect(brown.length).toBe(480000);
  expect(white.equals(brown)).toBe(false);
  expect(tone.equals(white)).toBe(false);
});

test("standalone alert rendering sends bounded PCM over stdin and shutdown cancels only its own process", async () => {
  const launched: any[] = [];
  const renderer = createNotificationAudio("unused", { platform: "win32", spawn(executable: string, args: string[], options: object) {
    const child: any = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.end = (input: string) => { child.input = input; };
    child.kill = () => { child.killed = true; child.emit("exit", null, "SIGTERM"); };
    launched.push({ executable, args, options, child });
    return child;
  } });
  const playing = renderer.play({ sound: "tone", seconds: 0.2, gain: 0.3 });
  expect(launched).toHaveLength(1);
  expect(launched[0].options.windowsHide).toBe(true);
  const wave = Buffer.from(launched[0].child.input, "base64");
  expect(wave.subarray(0, 4).toString()).toBe("RIFF");
  expect(wave.readUInt32LE(24)).toBe(8000);
  expect(wave.readUInt32LE(40)).toBe(3200);
  renderer.close();
  await playing;
  expect(launched[0].child.killed).toBe(true);
  await renderer.play({ sound: "brown", seconds: 0.2, gain: 0.3 });
  expect(launched).toHaveLength(1);
  expect(notificationWave("white", 0.2, 0).subarray(44).every(value => value === 0)).toBe(true);
  expect(sleepSignalFilter(1, 0.3, 1, 0, "white")).toContain("color=white");
  expect(sleepSignalFilter(1, 0.3, 1, 0, "tone")).toContain("sine=frequency=440");
});

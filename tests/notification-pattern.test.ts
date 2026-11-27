import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { defaultNotificationPattern, notificationPatternPcmBase64, notificationPatternSamples, notificationPatternSeconds, validNotificationPattern } from "../src/notification-pattern";
import { defaultNotificationPreferences, validNotificationPreferences } from "../src/notifications";
import { AdaptiveSleepTimer } from "../src/sleep-engine";
import { defaultSleepSettings, validSleepCommand } from "../src/sleep";
import { notificationPatternWave } from "../desktop/notification-audio.js";
import { createSleepController } from "../desktop/sleep.js";
import { prepareSleepAssets } from "../scripts/prepare-sleep.js";

const pattern = { steps: [{ soundId: "tone" as const, seconds: 0.1, gapSeconds: 0.05, frequency: 660 }], repeats: 3 };
const context = { mediaId: "book", time: 12, playing: false, available: true, volume: 100, screenLocked: false };

test("patterns bound every step, pitch, repeat and total duration before storage", () => {
  expect(validNotificationPattern(pattern)).toBe(true);
  expect(validNotificationPattern({ ...pattern, repeats: 0 })).toBe(false);
  expect(validNotificationPattern({ ...pattern, steps: [] })).toBe(false);
  expect(validNotificationPattern({ ...pattern, steps: [{ ...pattern.steps[0], frequency: NaN }] })).toBe(false);
  expect(validNotificationPattern({ ...pattern, steps: [{ ...pattern.steps[0], soundId: "remote" }] })).toBe(false);
  expect(validNotificationPattern({ ...pattern, repeats: 16, steps: [{ ...pattern.steps[0], seconds: 2 }] })).toBe(false);
  const defaults = defaultNotificationPreferences();
  defaults.bookmark.pattern = pattern;
  expect(validNotificationPreferences(defaults)).toBe(true);
  expect(validNotificationPreferences({ ...defaults, bookmark: { ...defaults.bookmark, pattern: { ...pattern, repeats: 1000 } } })).toBe(false);
});

test("the shared waveform keeps exact gaps, repetitions and a selectable pitch", () => {
  const samples = notificationPatternSamples(pattern);
  expect(notificationPatternSeconds(pattern)).toBeCloseTo(0.4);
  expect(samples.length).toBe(3200);
  expect([...samples.slice(800, 1200)].every(value => value === 0)).toBe(true);
  expect(samples.slice(0, 800)).toEqual(samples.slice(1200, 2000));
  expect(samples.slice(0, 800)).toEqual(samples.slice(2400, 3200));
  expect(samples[0]).toBe(0);
  expect(samples[samples.length - 1]).toBe(0);
  expect([...notificationPatternSamples(pattern, 0)].every(value => value === 0)).toBe(true);
  const crossings = (frequency: number) => {
    const values = notificationPatternSamples({ steps: [{ soundId: "tone", seconds: 0.5, gapSeconds: 0, frequency }], repeats: 1 });
    return [...values].filter((sample, idx) => idx > 0 && sample > 0 && values[idx - 1] <= 0).length;
  };
  expect(crossings(880)).toBeGreaterThan(crossings(440) * 1.9);
  const wave = notificationPatternWave(pattern, 1);
  expect(wave.readUInt32LE(40)).toBe(6400);
  expect(wave.subarray(44).toString("base64")).toBe(notificationPatternPcmBase64(pattern));
});

test("pattern preview and event output preserve the timer and carry independent sequence data", () => {
  const notifications = defaultNotificationPreferences();
  notifications.bookmark.sound = true;
  notifications.bookmark.pattern = pattern;
  const timer = new AdaptiveSleepTimer({ ...defaultSleepSettings, notifications });
  expect(validSleepCommand({ type: "test-notification", event: "bookmark" })).toBe(true);
  expect(validSleepCommand({ type: "test-notification", event: "unknown" })).toBe(false);
  const before = timer.snapshot();
  const effects = timer.command({ type: "test-notification", event: "bookmark" }, context, 0, new Date());
  expect(timer.snapshot()).toEqual(before);
  expect(effects[0]).toMatchObject({ type: "notification-sound", pattern });
  if (effects[0].type === "notification-sound") effects[0].pattern!.steps[0].frequency = 1000;
  expect(timer.settings.notifications!.bookmark.pattern!.steps[0].frequency).toBe(660);
  expect(defaultNotificationPattern("reset", "brown")).toEqual({ steps: [{ soundId: "brown", seconds: 0.12, frequency: 440, gapSeconds: 0.12 }], repeats: 2 });
  expect(timer.command({ type: "test-notification", event: "signal" }, context, 0, new Date())[0]).toMatchObject({ type: "notification-sound", sound: "brown", seconds: defaultSleepSettings.signalSeconds });
  expect(timer.command({ type: "test-notification", event: "reset" }, context, 0, new Date())[0]).toMatchObject({ type: "reset-signal", independent: true });
  expect(validSleepCommand({ type: "stop-notification" })).toBe(true);
  expect(timer.command({ type: "stop-notification" }, context, 0, new Date())).toEqual([{ type: "notification-stop" }, { type: "speech-stop" }]);
  expect(timer.snapshot()).toEqual(before);
});

test("desktop and packaged Android retain the same pattern and PCM after reopening", async () => {
  await mkdir("tmp/notification-pattern-tests", { recursive: true });
  const directory = await mkdtemp(join(resolve("tmp/notification-pattern-tests"), "pattern-"));
  const notifications = defaultNotificationPreferences();
  notifications.bookmark.sound = true;
  notifications.bookmark.pattern = pattern;
  const controller = await createSleepController(directory);
  await controller.command({ type: "notifications", notifications }, context);
  expect((await createSleepController(directory)).snapshot().settings.notifications!.bookmark.pattern).toEqual(pattern);
  await prepareSleepAssets(directory);
  const runtime: Record<string, any> = {};
  runInNewContext(await readFile(join(directory, "shravanam_sleep.js"), "utf8"), runtime);
  const dispatch = (value: object) => JSON.parse(runtime.shravanamSleep(JSON.stringify({ context, elapsedMs: 0, wallMs: Date.now(), ...value })));
  dispatch({ type: "init", saved: {} });
  const saved = dispatch({ type: "command", command: { type: "notifications", notifications } }).saved;
  dispatch({ type: "init", saved });
  const result = dispatch({ type: "command", command: { type: "test-notification", event: "bookmark" } });
  expect(result.effects[0].pattern).toEqual(pattern);
  expect(result.state.notificationPatternSupported).toBe(true);
  expect(runtime.shravanamPatternAudio(JSON.stringify(result.effects[0]))).toBe(notificationPatternWave(pattern, 1).subarray(44).toString("base64"));
  expect(runtime.shravanamPatternAudio(JSON.stringify(result.effects[0]))).toBe(notificationPatternPcmBase64(pattern));
});

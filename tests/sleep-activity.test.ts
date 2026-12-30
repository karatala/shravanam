import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { prepareSleepAssets } from "../scripts/prepare-sleep.js";
import { AdaptiveSleepTimer, savedTimelineMarkers } from "../src/sleep-engine";
import { automaticSpeechVoice, defaultSleepSettings, defaultSpeechSettings, savedSleepPreferences, validSleepCommand, validSleepSettings, validSpeechSettings, type SleepEffect } from "../src/sleep";

function timerFixture(settings = defaultSleepSettings) {
  const timer = new AdaptiveSleepTimer(settings);
  const context = { mediaId: "book-one", time: 100, playing: true, available: true, volume: 100, screenLocked: true as boolean | undefined };
  let now = 0;
  const apply = (effects: SleepEffect[]) => {
    for (const effect of effects) {
      if (effect.type === "volume") context.volume = effect.value;
      if (effect.type === "pause") context.playing = false;
    }
    return effects;
  };
  return {
    timer, context,
    start() { return apply(timer.start(context, now)); },
    activity(kind: "pause" | "rewind" | "button" | "volume", from?: number) { return apply(timer.command({ type: "activity", kind, time: context.time, ...(from === undefined ? {} : { from }) }, context, now, new Date(1000000 + now))); },
    step(seconds = 1) { now += seconds * 1000; if (context.playing) context.time += seconds; return apply(timer.tick(context, now, new Date(1000000 + now))); },
    advance(seconds: number) { let effects: SleepEffect[] = []; for (let idx = 0; idx < seconds; idx++) effects.push(...this.step()); return effects; }
  };
}

test("detected pause and rewind save source positions and restart from the latest timer settings without autoplay", () => {
  const fixture = timerFixture();
  fixture.start();
  fixture.advance(30);
  fixture.timer.configure({ ...defaultSleepSettings, firstMinutes: 4 }, defaultSpeechSettings);
  fixture.context.playing = false;
  expect(fixture.activity("pause").some(effect => effect.type === "resume")).toBe(false);
  expect(fixture.timer.remainingSeconds).toBe(240);
  fixture.step(20);
  expect(fixture.timer.remainingSeconds).toBe(240);
  fixture.context.time = 110;
  fixture.activity("rewind", 130);
  expect(fixture.timer.snapshot().timeline.map(marker => ({ kind: marker.kind, time: marker.time }))).toEqual([{ kind: "pause", time: 130 }, { kind: "rewind", time: 130 }]);
  expect(fixture.timer.snapshot().timeline[1].from).toBe(130);
  expect(fixture.context.playing).toBe(false);
  fixture.step(1000);
  expect(fixture.timer.phase).toBe("countdown");
});

test("each unanswered signal and the actual sleep stop survive in the timeline independently of automatic volume changes", () => {
  const fixture = timerFixture({ ...defaultSleepSettings, firstMinutes: 1, repeatMinutes: 1, signalSeconds: 1, repeats: 2 });
  fixture.start();
  fixture.advance(183);
  expect(fixture.context.playing).toBe(false);
  expect(fixture.timer.phase).toBe("paused");
  expect(fixture.timer.snapshot().timeline.map(marker => ({ kind: marker.kind, time: marker.time }))).toEqual([{ kind: "signal", time: 160 }, { kind: "signal", time: 221 }, { kind: "signal", time: 282 }, { kind: "sleep", time: 283 }]);
  expect(fixture.timer.snapshot().marker).toEqual({ mediaId: "book-one", time: 160, pausedAt: 283, resumePending: true });
  fixture.activity("button");
  expect(fixture.timer.phase).toBe("countdown");
  expect(fixture.timer.remainingSeconds).toBe(60);
  expect(fixture.context.playing).toBe(false);
});

test("activity can collect markers with the timer off and never enables it implicitly", () => {
  const fixture = timerFixture();
  fixture.timer.tick(fixture.context, 0);
  fixture.context.playing = false;
  fixture.activity("pause");
  expect(fixture.timer.phase).toBe("idle");
  expect(fixture.timer.snapshot().timeline[0].time).toBe(100);
  fixture.context.mediaId = "book-two";
  fixture.timer.tick(fixture.context, 1);
  expect(fixture.timer.snapshot().timeline).toEqual([]);
  fixture.activity("rewind", 400);
  const restored = new AdaptiveSleepTimer(undefined, undefined, undefined, savedTimelineMarkers(fixture.timer.timelineMarkers));
  restored.tick({ ...fixture.context, mediaId: "book-one" }, 2);
  expect(restored.snapshot().timeline[0].kind).toBe("pause");
  expect(restored.snapshot().phase).toBe("idle");
});

test("expired sleep resets after activity and delayed activity from another recording is ignored", () => {
  const fixture = timerFixture({ ...defaultSleepSettings, firstMinutes: 1, repeats: 0, signalSeconds: 1, responseMinutes: 0 });
  fixture.start();
  fixture.advance(62);
  expect(fixture.timer.phase).toBe("expired");
  fixture.activity("button");
  expect(fixture.timer.phase).toBe("countdown");
  expect(fixture.context.playing).toBe(false);
  const before = fixture.timer.snapshot();
  expect(fixture.timer.command({ type: "activity", kind: "bookmark", mediaId: "old-file", time: 11 }, fixture.context, 70000, new Date(1100000))).toEqual([]);
  expect(fixture.timer.snapshot()).toEqual(before);
});

test("countdown speech follows total minute boundaries and stays silent while manually or automatically paused", () => {
  const fixture = timerFixture({ ...defaultSleepSettings, firstMinutes: 3, repeats: 0, debugCountdown: true });
  fixture.start();
  const first = fixture.advance(5).filter(effect => effect.type === "speech");
  expect(first).toEqual([{ type: "speech", text: "3", voice: "system-default" }]);
  expect(fixture.advance(60).filter(effect => effect.type === "speech")).toEqual([{ type: "speech", text: "2", voice: "system-default" }]);
  fixture.context.playing = false;
  expect(fixture.advance(120).some(effect => effect.type === "speech")).toBe(false);
  fixture.context.playing = true;
  fixture.step();
  expect(fixture.advance(60).filter(effect => effect.type === "speech")).toEqual([{ type: "speech", text: "1", voice: "system-default" }]);
  expect(fixture.advance(60).some(effect => effect.type === "speech")).toBe(false);
  expect(fixture.context.playing).toBe(false);
  expect(fixture.advance(60).some(effect => effect.type === "speech")).toBe(false);
});

test("spoken countdown includes every remaining repeat and signal and says one a full minute before the actual pause", () => {
  const fixture = timerFixture({ ...defaultSleepSettings, firstMinutes: 3, repeatMinutes: 1, repeats: 2 });
  fixture.start();
  expect(fixture.timer.snapshot().totalRemainingSeconds).toBe(315);
  expect(fixture.advance(14).some(effect => effect.type === "speech")).toBe(false);
  expect(fixture.step().filter(effect => effect.type === "speech")).toEqual([{ type: "speech", text: "5", voice: "system-default" }]);
  for (const minutes of [4, 3, 2, 1]) expect(fixture.advance(60).filter(effect => effect.type === "speech")).toEqual([{ type: "speech", text: String(minutes), voice: "system-default" }]);
  expect(fixture.timer.snapshot().totalRemainingSeconds).toBe(60);
  fixture.advance(59);
  expect(fixture.context.playing).toBe(true);
  fixture.step();
  expect(fixture.context.playing).toBe(false);
  expect(fixture.timer.snapshot().totalRemainingSeconds).toBe(0);
});

test("timer resets use two short noise bursts and coalesce duplicate input without delaying the reset", () => {
  const fixture = timerFixture();
  expect(fixture.start()).toContainEqual({ type: "reset-signal", seconds: 0.12, gapSeconds: 0.12, gain: defaultSleepSettings.signalGain });
  expect(fixture.activity("button").some(effect => effect.type === "reset-signal")).toBe(false);
  fixture.step();
  expect(fixture.activity("button")).toContainEqual({ type: "reset-signal", seconds: 0.12, gapSeconds: 0.12, gain: defaultSleepSettings.signalGain });
  expect(fixture.timer.remainingSeconds).toBe(defaultSleepSettings.firstMinutes * 60);
  fixture.context.playing = false;
  fixture.step();
  expect(fixture.activity("pause").some(effect => effect.type === "reset-signal")).toBe(true);
  expect(fixture.context.playing).toBe(false);
});

test("only a known continuously locked screen counts, and waking restarts the complete delay", () => {
  const fixture = timerFixture({ ...defaultSleepSettings, firstMinutes: 1, repeats: 0 });
  fixture.context.screenLocked = undefined;
  fixture.start();
  expect(fixture.timer.snapshot().waitingFor).toBe("screen-state");
  expect(fixture.advance(120).some(effect => ["reset-signal", "speech", "signal-start", "pause"].includes(effect.type))).toBe(false);
  expect(fixture.timer.remainingSeconds).toBe(60);
  fixture.context.screenLocked = false;
  fixture.step(300);
  expect(fixture.timer.snapshot().waitingFor).toBe("lock");
  expect(fixture.timer.remainingSeconds).toBe(60);
  fixture.context.screenLocked = true;
  fixture.step(300);
  expect(fixture.timer.remainingSeconds).toBe(60);
  expect(fixture.timer.snapshot().waitingFor).toBeUndefined();
  fixture.advance(20);
  expect(fixture.timer.remainingSeconds).toBe(40);
  fixture.context.screenLocked = false;
  expect(fixture.step().filter(effect => effect.type === "reset-signal")).toHaveLength(1);
  expect(fixture.timer.remainingSeconds).toBe(60);
  expect(fixture.advance(120).some(effect => ["reset-signal", "speech", "signal-start", "pause"].includes(effect.type))).toBe(false);
  fixture.context.screenLocked = true;
  fixture.step(300);
  expect(fixture.timer.remainingSeconds).toBe(60);
  fixture.advance(10);
  expect(fixture.timer.remainingSeconds).toBe(50);
  fixture.context.screenLocked = undefined;
  fixture.step();
  expect(fixture.timer.remainingSeconds).toBe(60);
  expect(fixture.timer.snapshot().waitingFor).toBe("screen-state");
});

test("buffering freezes elapsed time, and explicit pause and resume each restart without autoplay", () => {
  const fixture = timerFixture({ ...defaultSleepSettings, firstMinutes: 1, repeats: 0 });
  fixture.start(); fixture.advance(20);
  fixture.context.available = false;
  expect(fixture.step(300).some(effect => effect.type === "pause")).toBe(false);
  expect(fixture.timer.remainingSeconds).toBe(40);
  expect(fixture.timer.snapshot().waitingFor).toBe("playback");
  fixture.context.available = true;
  fixture.step(300);
  expect(fixture.timer.remainingSeconds).toBe(40);
  fixture.advance(5);
  expect(fixture.timer.remainingSeconds).toBe(35);
  fixture.context.playing = false;
  expect(fixture.activity("pause").some(effect => effect.type === "resume")).toBe(false);
  expect(fixture.timer.remainingSeconds).toBe(60);
  expect(fixture.advance(300).some(effect => effect.type === "pause" || effect.type === "speech")).toBe(false);
  expect(fixture.timer.remainingSeconds).toBe(60);
  fixture.activity("button");
  fixture.context.playing = true;
  fixture.step();
  expect(fixture.timer.remainingSeconds).toBe(60);
  fixture.advance(10);
  expect(fixture.timer.remainingSeconds).toBe(50);
});

test("waking during a sleep signal cancels it and leaves the timer waiting for a fresh lock", () => {
  const fixture = timerFixture({ ...defaultSleepSettings, firstMinutes: 1, repeats: 0 });
  fixture.start(); fixture.advance(61);
  expect(fixture.timer.phase).toBe("signal");
  fixture.context.screenLocked = false;
  const effects = fixture.step();
  expect(effects).toContainEqual({ type: "signal-stop" });
  expect(effects.some(effect => effect.type === "pause")).toBe(false);
  expect(fixture.timer.remainingSeconds).toBe(60);
  expect(fixture.timer.snapshot().waitingFor).toBe("lock");
  expect(fixture.advance(120).some(effect => effect.type === "signal-start" || effect.type === "pause")).toBe(false);
});

test("old optional screen settings cannot disable the mandatory locked-screen rule", () => {
  const legacy = JSON.parse(JSON.stringify({ ...defaultSleepSettings, firstMinutes: 1, pauseWhileUnlocked: false }));
  const preferences = savedSleepPreferences({ settings: legacy, speech: defaultSpeechSettings, defaultsVersion: 1 });
  expect(Object.hasOwn(preferences.settings, "pauseWhileUnlocked")).toBe(false);
  const fixture = timerFixture(preferences.settings);
  fixture.context.screenLocked = false;
  fixture.start(); fixture.advance(120);
  expect(fixture.timer.remainingSeconds).toBe(60);
  expect(fixture.timer.snapshot().waitingFor).toBe("lock");
});

test("batch removal includes named markers of every kind and protects other recordings", () => {
  const fixture = timerFixture();
  fixture.start();
  fixture.activity("pause");
  fixture.context.time = 200;
  fixture.activity("rewind", 250);
  fixture.context.time = 210;
  fixture.activity("bookmark");
  const [pause, rewind, bookmark] = fixture.timer.snapshot().timeline;
  fixture.timer.command({ type: "marker-name", mediaId: fixture.context.mediaId, id: pause.id, label: "  Important  " }, fixture.context, 0, new Date());
  fixture.timer.command({ type: "marker-name", mediaId: fixture.context.mediaId, id: bookmark.id, label: "  Revisit  " }, fixture.context, 0, new Date());
  fixture.timer.command({ type: "markers-delete", mediaId: "other", ids: [rewind.id, bookmark.id] }, fixture.context, 0, new Date());
  expect(fixture.timer.snapshot().timeline).toHaveLength(3);
  fixture.timer.command({ type: "markers-delete", mediaId: fixture.context.mediaId, ids: [pause.id, rewind.id, bookmark.id] }, fixture.context, 0, new Date());
  // The interface confirms named markers before it sends them, so named and unnamed markers of every kind are removed.
  expect(savedTimelineMarkers(fixture.timer.timelineMarkers)[fixture.context.mediaId] ?? []).toEqual([]);
  expect(validSleepCommand({ type: "marker-name", mediaId: "book", id: pause.id, label: "a".repeat(161) })).toBe(false);
  expect(validSleepCommand({ type: "markers-delete", mediaId: "book", ids: [] })).toBe(false);
});

test("Undo of a removal gives the removed markers back once, in time order, only for the current recording", () => {
  const fixture = timerFixture();
  fixture.start();
  fixture.activity("pause");
  fixture.context.time = 200;
  fixture.activity("rewind", 250);
  const removed = fixture.timer.snapshot().timeline.map(marker => ({ ...marker }));
  fixture.timer.command({ type: "markers-delete", mediaId: fixture.context.mediaId, ids: removed.map(marker => marker.id) }, fixture.context, 0, new Date());
  fixture.timer.command({ type: "markers-restore", mediaId: "other", markers: removed }, fixture.context, 0, new Date());
  expect(fixture.timer.snapshot().timeline).toHaveLength(0);
  fixture.timer.command({ type: "markers-restore", mediaId: fixture.context.mediaId, markers: [...removed].reverse() }, fixture.context, 0, new Date());
  fixture.timer.command({ type: "markers-restore", mediaId: fixture.context.mediaId, markers: removed }, fixture.context, 0, new Date());
  expect(fixture.timer.snapshot().timeline.map(marker => marker.id)).toEqual(removed.map(marker => marker.id));
});

test("older settings receive safe defaults and malformed activity or timeline values are rejected", () => {
  const { debugCountdown, ...legacySettings } = defaultSleepSettings;
  const { language, ...legacySpeech } = defaultSpeechSettings;
  expect(validSleepSettings(legacySettings)).toBe(true);
  expect(validSpeechSettings(legacySpeech)).toBe(true);
  const timer = new AdaptiveSleepTimer(legacySettings, legacySpeech);
  expect(timer.settings.debugCountdown).toBe(true);
  expect(timer.speech.language).toBeUndefined();
  expect(validSleepCommand({ type: "activity", kind: "rewind", time: NaN })).toBe(false);
  expect(validSleepCommand({ type: "activity", kind: "unknown" })).toBe(false);
  expect(savedTimelineMarkers({ book: [{ id: "e-good-1", kind: "pause", time: -1, createdAt: 1 }] }).book).toEqual([]);
});

test("countdown debug migrates on once and later explicit disable survives reopening", () => {
  const legacy = savedSleepPreferences({ settings: { ...defaultSleepSettings, debugCountdown: false }, speech: { ...defaultSpeechSettings, voice: "Milena", language: "ru" } });
  expect(legacy.settings.debugCountdown).toBe(true);
  expect(legacy.speech.voice).toBe("system-default");
  expect(legacy.speech.language).toBeUndefined();
  expect(savedSleepPreferences({ ...legacy, settings: { ...legacy.settings, debugCountdown: false } }).settings.debugCountdown).toBe(false);
});

test("automatic voice uses current language before English and respects a selected installed voice", () => {
  const voices = [{ id: "english", name: "English", language: "en-US" }, { id: "russian", name: "Russian", language: "ru-RU" }];
  expect(automaticSpeechVoice(voices, "system-default", undefined, "ru-FI")?.id).toBe("russian");
  expect(automaticSpeechVoice(voices, "system-default", undefined, "de-DE")?.id).toBe("english");
  expect(automaticSpeechVoice(voices, "english", "ru-RU")?.id).toBe("english");
  expect(automaticSpeechVoice([], "system-default", "ru-RU")).toBeUndefined();
});

test("editing an active timer applies the latest delay immediately and preserves a manual pause", () => {
  const fixture = timerFixture();
  fixture.start();
  fixture.advance(30);
  fixture.context.playing = false;
  const effects = fixture.timer.command({ type: "configure", settings: { ...defaultSleepSettings, firstMinutes: 3 }, speech: defaultSpeechSettings }, fixture.context, 30000, new Date(1030000));
  expect(fixture.timer.remainingSeconds).toBe(180);
  expect(effects.some(effect => effect.type === "resume")).toBe(false);
  fixture.timer.command({ type: "configure", settings: { ...defaultSleepSettings, firstMinutes: 3 }, speech: { ...defaultSpeechSettings, phrase: "{hour} {minute}" } }, fixture.context, 31000, new Date(1031000));
  expect(fixture.timer.remainingSeconds).toBe(180);
  expect(fixture.context.playing).toBe(false);
});

test("the packaged service script persists activity markers and reads them after a service restart", async () => {
  await mkdir("tmp", { recursive: true });
  const directory = await mkdtemp(join(resolve("tmp"), "sleep-activity-runtime-"));
  await prepareSleepAssets(directory);
  const script = await readFile(join(directory, "shravanam_sleep.js"), "utf8");
  const runtime: { shravanamSleep?: (input: string) => string } = {};
  runInNewContext(script, runtime);
  const context = { mediaId: "book", time: 150, playing: false, volume: 100, screenLocked: true };
  const send = (request: object) => JSON.parse(runtime.shravanamSleep!(JSON.stringify({ ...request, context, elapsedMs: 0, wallMs: 1700000000000 })));
  send({ type: "init" });
  const result = send({ type: "command", command: { type: "activity", kind: "rewind", time: 120, from: 150 } });
  expect(result.saved.timelineMarkers.book[0]).toMatchObject({ kind: "rewind", time: 150 });
  const restored = send({ type: "init", saved: result.saved });
  expect(restored.state.timeline).toEqual(result.state.timeline);
  expect(restored.state.phase).toBe("idle");
});

test("the packaged Android resume dispatch consumes persisted sleep policy without starting playback", async () => {
  await mkdir("tmp", { recursive: true });
  const directory = await mkdtemp(join(resolve("tmp"), "sleep-resume-runtime-"));
  await prepareSleepAssets(directory);
  const script = await readFile(join(directory, "shravanam_sleep.js"), "utf8"), runtime: { shravanamSleep?: (input: string) => string } = {};
  runInNewContext(script, runtime);
  const context = { mediaId: "book", time: 60, playing: false, volume: 100, screenLocked: false };
  const saved = { defaultsVersion: 1, settings: { ...defaultSleepSettings, firstMinutes: 1 }, speech: defaultSpeechSettings, markers: { book: { mediaId: "book", time: 20, pausedAt: 60, resumePending: true } }, timelineMarkers: { book: [{ id: "e-sleep-1", kind: "sleep", time: 60, from: 20, createdAt: 1_000_000 }] } };
  const send = (request: object, wallMs = 1_060_001) => JSON.parse(runtime.shravanamSleep!(JSON.stringify({ ...request, context, elapsedMs: 0, wallMs })));
  expect(send({ type: "init", saved }).effects.some((effect: SleepEffect) => effect.type === "resume")).toBe(false);
  const resumed = send({ type: "resume" });
  expect(resumed.resumePosition).toBe(20);
  expect(resumed.effects).toEqual([]);
  expect(resumed.saved.markers.book.resumePending).toBe(false);
  send({ type: "init", saved: resumed.saved });
  expect(send({ type: "resume" }).resumePosition).toBeUndefined();
  send({ type: "init", saved });
  send({ type: "command", command: { type: "activity", kind: "seek", time: 60 } });
  expect(send({ type: "resume" }).resumePosition).toBeUndefined();
});

test("the packaged Android clock schedules while manually paused after playback", async () => {
  await mkdir("tmp", { recursive: true });
  const directory = await mkdtemp(join(resolve("tmp"), "sleep-clock-runtime-"));
  await prepareSleepAssets(directory);
  const script = await readFile(join(directory, "shravanam_sleep.js"), "utf8");
  const runtime: { shravanamSleep?: (input: string) => string } = {};
  runInNewContext(script, runtime);
  const context = { mediaId: "book", time: 60, playing: false, volume: 100, screenLocked: false };
  const saved = { defaultsVersion: 1, settings: defaultSleepSettings, speech: { ...defaultSpeechSettings, enabled: true } };
  const wallMs = new Date(2026, 10, 15, 12, 0).getTime();
  const send = (request: object, offset = 0) => JSON.parse(runtime.shravanamSleep!(JSON.stringify({ ...request, context, elapsedMs: offset, wallMs: wallMs + offset })));
  expect(send({ type: "init", saved }).clock).toBe(false);
  context.playing = true;
  const playing = send({ type: "tick" }, 500);
  expect(playing.clock).toBe(false);
  expect(playing.effects.some((effect: SleepEffect) => effect.type === "speech")).toBe(false);
  context.playing = false;
  const paused = send({ type: "tick" }, 1000);
  expect(paused.clock).toBe(true);
  expect(paused.effects).toContainEqual({ type: "speech", text: "12:00", voice: "system-default" });
});

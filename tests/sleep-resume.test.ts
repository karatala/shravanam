import { expect, test } from "bun:test";
import { AdaptiveSleepTimer, savedSleepMarkers, savedTimelineMarkers, type SleepContext } from "../src/sleep-engine";
import { defaultSleepSettings, defaultSpeechSettings, type SleepTimelineMarker } from "../src/sleep";
import { sleepResumePosition } from "../src/sleep-resume";
import { combineTimeline, confirmedSleepSignals, markerName, sleepPositions } from "../src/timeline";

const settings = { ...defaultSleepSettings, firstMinutes: 1, repeatMinutes: 1, signalSeconds: 1, repeats: 1 };
function fixture() {
  const timer = new AdaptiveSleepTimer(settings), context: SleepContext = { mediaId: "book", time: 100, playing: true, available: true, volume: 100, screenLocked: true };
  let elapsed = 0;
  timer.start(context, elapsed);
  return {
    timer, context,
    advance(seconds: number) { for (let index = 0; index < seconds; index++) { elapsed += 1000; if (context.playing) context.time++; for (const effect of timer.tick(context, elapsed, new Date(1_000_000 + elapsed))) { if (effect.type === "volume") context.volume = effect.value; if (effect.type === "pause") context.playing = false; } } },
    activity(kind: "pause" | "seek" | "rewind" | "volume" | "screen" | "button" | "bookmark") { return timer.command({ type: "activity", kind, time: context.time }, context, elapsed, new Date(1_000_000 + elapsed)); },
  };
}

test("the first unanswered noise owns sleep while repeat signals and automatic pause preserve its source position", () => {
  const check = fixture(); check.advance(60);
  expect(check.timer.snapshot().marker).toMatchObject({ time: 160, pausedAt: null });
  check.advance(62);
  const state = check.timer.snapshot(), stop = state.timeline.find(event => event.kind === "sleep")!;
  expect(state.marker).toMatchObject({ time: 160, pausedAt: 222, resumePending: true });
  expect(stop).toMatchObject({ time: 222, from: 160 });
  expect(sleepPositions(state.timeline, state.marker)).toEqual([{ id: stop.id, time: 160, pausedAt: 222, createdAt: stop.createdAt }]);
  const history = JSON.stringify(state.timeline); check.activity("screen");
  expect(JSON.stringify(check.timer.snapshot().timeline)).toBe(history);
  expect(sleepPositions(check.timer.snapshot().timeline)).toHaveLength(1);
});

test("user actions, a timer restart, volume and wake invalidate only the unfinished sleep candidate", () => {
  for (const kind of ["pause", "seek", "rewind", "volume", "screen", "button", "bookmark"] as const) {
    const check = fixture(); check.advance(60); check.activity(kind);
    expect(check.timer.snapshot().marker).toBeNull();
    // An interrupted sequence saves no signal (owner decision of 2026-12-28).
    expect(check.timer.snapshot().timeline.some(event => event.kind === "signal")).toBe(false);
    expect(sleepPositions(check.timer.snapshot().timeline)).toEqual([]);
  }
  const restart = fixture(); restart.advance(60); restart.timer.start(restart.context, 60_000); expect(restart.timer.snapshot().marker).toBeNull();
  const wake = fixture(); wake.advance(60); wake.context.screenLocked = false; wake.advance(1); expect(wake.timer.snapshot().marker).toBeNull();
  const volume = fixture(); volume.advance(60); volume.context.volume = 90; volume.advance(1); expect(volume.timer.snapshot().marker).toBeNull();
});

test("a sequence that ends with sleep saves all its signals as probable sleep, then the stop", () => {
  const settings2 = { ...settings, repeats: 2 };
  const timer = new AdaptiveSleepTimer(settings2), context: SleepContext = { mediaId: "book", time: 100, playing: true, available: true, volume: 100, screenLocked: true };
  let elapsed = 0; timer.start(context, elapsed);
  const advance = (seconds: number) => { for (let index = 0; index < seconds; index++) { elapsed += 1000; if (context.playing) context.time++; for (const effect of timer.tick(context, elapsed, new Date(1_000_000 + elapsed))) { if (effect.type === "volume") context.volume = effect.value; if (effect.type === "pause") context.playing = false; } } };
  advance(125);
  expect(timer.snapshot().timeline).toEqual([]);
  advance(60);
  const timeline = timer.snapshot().timeline;
  expect(timeline.map(event => event.kind)).toEqual(["signal", "signal", "signal", "sleep"]);
  expect(timeline[0].time).toBe(160);
  expect(timeline.at(-1)).toMatchObject({ from: 160 });
  expect(confirmedSleepSignals(timeline).size).toBe(3);
});

test("an earlier interrupted sequence is not shown or counted, its data stays, and default names become placeholders", () => {
  const events: SleepTimelineMarker[] = [
    { id: "e-a", kind: "signal", time: 50, createdAt: 1000, label: "Сигнал сна" },
    { id: "e-b", kind: "signal", time: 160, createdAt: 5000 },
    { id: "e-c", kind: "signal", time: 220, createdAt: 6000, label: "my place" },
    { id: "e-d", kind: "sleep", time: 222, createdAt: 6100, from: 160, label: "Остановка по таймеру" },
  ];
  expect([...confirmedSleepSignals(events)].sort()).toEqual(["e-b", "e-c"]);
  const shown = combineTimeline(events, []);
  expect(shown.map(event => event.id)).toEqual(["e-b", "e-c", "e-d"]);
  expect(shown.find(event => event.id === "e-c")?.label).toBe("my place");
  expect(shown.find(event => event.id === "e-d")?.label).toBeUndefined();
  expect(markerName("signal", true)).toBe("Предположительный сон");
  expect(markerName("sleep", false)).toBe("Sleep stop");
  expect(events).toHaveLength(4);
});

test("Play uses the actual pause through the configured countdown boundary and the first noise afterwards", () => {
  const check = fixture(); check.advance(122);
  const state = check.timer.snapshot(), pausedAt = state.marker!.pausedAt!, stop = state.timeline.find(event => event.kind === "sleep")!;
  expect(sleepResumePosition(state.marker, state.timeline, "book", pausedAt, 1, stop.createdAt + 59_999)).toBe(pausedAt);
  expect(sleepResumePosition(state.marker, state.timeline, "book", pausedAt, 1, stop.createdAt + 60_000)).toBe(pausedAt);
  expect(sleepResumePosition(state.marker, state.timeline, "book", pausedAt, 1, stop.createdAt + 60_001)).toBe(160);
  expect(sleepResumePosition(state.marker, state.timeline, "other", pausedAt, 1, stop.createdAt + 60_001)).toBeNull();
  expect(sleepResumePosition(state.marker, state.timeline, "book", pausedAt - 1, 1, stop.createdAt + 60_001)).toBeNull();
});

test("sleep resume survives restart, is consumed once and never overrides an explicit seek to the same position", () => {
  const check = fixture(); check.advance(122);
  const saved = JSON.parse(JSON.stringify({ markers: check.timer.markers, timeline: check.timer.timelineMarkers }));
  const restored = new AdaptiveSleepTimer(settings, defaultSpeechSettings, savedSleepMarkers(saved.markers), savedTimelineMarkers(saved.timeline));
  const stop = saved.timeline.book.find(event => event.kind === "sleep");
  expect(restored.resumePosition(check.context, stop.createdAt + 60_001)).toBe(160);
  expect(restored.resumePosition(check.context, stop.createdAt + 60_002)).toBeNull();
  expect(sleepPositions(restored.timelineMarkers.book)).toHaveLength(1);
  const sought = new AdaptiveSleepTimer(settings, defaultSpeechSettings, savedSleepMarkers(saved.markers), savedTimelineMarkers(saved.timeline));
  sought.command({ type: "activity", kind: "seek", time: check.context.time }, check.context, 0, new Date(stop.createdAt + 60_001));
  expect(sought.resumePosition(check.context, stop.createdAt + 60_002)).toBeNull();
  expect(sleepPositions(sought.timelineMarkers.book)).toHaveLength(1);
});

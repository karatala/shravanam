import { expect, test } from "bun:test";
import { AdaptiveSleepTimer, savedSleepMarkers, savedTimelineMarkers, type SleepContext } from "../src/sleep-engine";
import { defaultSleepSettings, defaultSpeechSettings } from "../src/sleep";
import { sleepResumePosition } from "../src/sleep-resume";
import { sleepPositions } from "../src/timeline";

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
    expect(check.timer.snapshot().timeline.some(event => event.kind === "signal")).toBe(true);
    expect(sleepPositions(check.timer.snapshot().timeline)).toEqual([]);
  }
  const restart = fixture(); restart.advance(60); restart.timer.start(restart.context, 60_000); expect(restart.timer.snapshot().marker).toBeNull();
  const wake = fixture(); wake.advance(60); wake.context.screenLocked = false; wake.advance(1); expect(wake.timer.snapshot().marker).toBeNull();
  const volume = fixture(); volume.advance(60); volume.context.volume = 90; volume.advance(1); expect(volume.timer.snapshot().marker).toBeNull();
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

import { expect, test } from "bun:test";
import { clampSeek, createPlaybackSeek, type PlaybackSeek } from "../src/playback-seek";

const target = (time: number, recordingId = "current"): PlaybackSeek => ({ recordingId, time, resume: false });

test("step previews accumulate immediately and the burst sends its last target once", async () => {
  const commits: number[] = [];
  let time = 70;
  const seek = createPlaybackSeek(next => { if (next) time = next.time; }, async next => {
    commits.push(next.time);
  }, 10);
  for (const step of [-15, -15, 30, -15]) seek.submit(target(clampSeek(time + step, 120)));
  expect(time).toBe(55);
  expect(commits).toEqual([]);
  await Bun.sleep(30);
  expect(commits).toEqual([55]);
  expect(clampSeek(-15, 120)).toBe(0);
  expect(clampSeek(140, 120)).toBe(120);
});

test("a slow seek keeps only the latest target, without letting its response replace that preview", async () => {
  let preview: PlaybackSeek | null = null;
  const commits: [number, boolean][] = [];
  const firstStarted = Promise.withResolvers<void>();
  const firstResponse = Promise.withResolvers<void>();
  const secondFinished = Promise.withResolvers<void>();
  const seek = createPlaybackSeek(next => { preview = next; }, async (next, isLatest) => {
    if (next.time === 60) { firstStarted.resolve(); await firstResponse.promise; }
    commits.push([next.time, isLatest()]);
    if (next.time !== 60) secondFinished.resolve();
  }, 10);
  seek.submit(target(60));
  await firstStarted.promise;
  seek.submit(target(45));
  seek.submit(target(30));
  expect(preview).toEqual(target(30));
  expect(commits).toEqual([]);
  firstResponse.resolve();
  await secondFinished.promise;
  expect(commits).toEqual([[60, false], [30, true]]);
});

test("changing recordings cancels an unsent seek and invalidates an in-flight resume", async () => {
  const commits: [string, boolean][] = [];
  const started = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  const seek = createPlaybackSeek(() => {}, async (next, isLatest) => {
    started.resolve();
    await finished.promise;
    commits.push([next.recordingId, isLatest()]);
  }, 10);
  seek.submit(target(65, "discarded"));
  seek.cancel();
  await Bun.sleep(25);
  expect(commits).toEqual([]);
  seek.submit({ ...target(60, "previous"), resume: true });
  await started.promise;
  seek.cancel();
  finished.resolve();
  await finished.promise;
  expect(commits).toEqual([["previous", false]]);
});

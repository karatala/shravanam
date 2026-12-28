import { expect, test } from "bun:test";
import { get } from "svelte/store";
import { transcriptionDefaults, type TranscriptionState } from "../src/transcription";
import { addSpeedRun, averageSpeed, formatRemaining, formatSpeed, readSpeedTotals, runRemaining, runSpeed, speedModel, transcriptionSpeedKey, type SpeedRun } from "../src/transcription-speed";
import { createTranscriptionWork } from "../src/transcription-work";

const run = (values: Partial<SpeedRun> = {}): SpeedRun => ({ jobId: 1, model: "ggml-base.bin", duration: 3600, startPercent: 10, startAt: 0, percent: 60, at: 600000, ...values });

test("the speed is recognized audio seconds for one second of work", () => {
  expect(runSpeed(run())).toBe(3);
  expect(runRemaining(run())).toBe(480);
  expect(runSpeed(run({ at: 10000 }))).toBeNull();
  expect(runSpeed(run({ percent: 10 }))).toBeNull();
  expect(runSpeed(null)).toBeNull();
});

test("the sums of a model give its average, and a short run changes nothing", () => {
  const once = addSpeedRun({}, run());
  expect(once).toEqual({ "ggml-base.bin": { audio: 1800, work: 600 } });
  const twice = addSpeedRun(once, run({ jobId: 2, startPercent: 0, percent: 100, at: 3600000 }));
  expect(averageSpeed(twice, "ggml-base.bin")).toBeCloseTo(5400 / 4200);
  expect(addSpeedRun(once, run({ at: 5000 }))).toBe(once);
  expect(averageSpeed(once, "other.bin")).toBeNull();
});

test("saved sums with wrong values are left out", () => {
  expect(readSpeedTotals('{"a.bin":{"audio":10,"work":5},"b.bin":{"audio":-1,"work":5},"c.bin":null,"d.bin":{"audio":"1","work":1}}')).toEqual({ "a.bin": { audio: 10, work: 5 } });
  expect(readSpeedTotals("not json")).toEqual({});
  expect(readSpeedTotals("[1]")).toEqual({});
});

test("speed and time texts", () => {
  expect(formatSpeed(3.24)).toBe("3.2×");
  expect(formatSpeed(12.6)).toBe("13×");
  expect(formatRemaining(40, false)).toBe("40 s");
  expect(formatRemaining(720, true)).toBe("12 мин");
  expect(formatRemaining(3900, true)).toBe("1 ч 5 мин");
  expect(speedModel({ config: { model: "C:\\models\\ggml-tiny.bin" } })).toBe("ggml-tiny.bin");
  expect(speedModel({ model: { name: "ggml-base.bin" }, config: { model: "" } })).toBe("ggml-base.bin");
});

test("the work measures a job from the first percent change, ends the run after a hidden pause and saves the sums", async () => {
  let time = 0, host: TranscriptionState = { config: { ...transcriptionDefaults }, job: null, model: { name: "ggml-base.bin", bytes: 1 } };
  const saved = new Map<string, string>();
  const work = createTranscriptionWork({ pollMs: 3600000, hidden: () => false, now: () => time, storage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => { saved.set(key, value); } } });
  const stop = work.connect(async () => host, undefined, () => ({ title: "Chapter", duration: 1000 }));
  const step = async (seconds: number, percent: number, phase: "transcribing" | "saving" | "complete" = "transcribing") => { time += seconds * 1000; host = { ...host, job: { id: 7, mediaId: "m-a", phase, percent, error: "", ...(phase === "complete" ? { recordId: "t-a" } : {}) } }; await work.poll(); };
  // The first poll of connect ends before the steps start.
  await new Promise(resolve => setTimeout(resolve, 0));
  await step(1, 0);
  expect(get(work.speed).run).toBeNull();
  await step(5, 10);
  expect(get(work.speed).run?.startPercent).toBe(10);
  await step(5, 20); await step(5, 30); await step(5, 40); await step(5, 50);
  // 40 percent of 1000 seconds in 20 seconds of work.
  expect(runSpeed(get(work.speed).run)).toBe(20);
  // The page was hidden for a minute: the time of this change is unknown, so the run ends at its last known sample.
  await step(60, 80);
  expect(get(work.speed).run).toBeNull();
  expect(get(work.speed).totals).toEqual({ "ggml-base.bin": { audio: 400, work: 20 } });
  expect(JSON.parse(saved.get(transcriptionSpeedKey)!)).toEqual({ "ggml-base.bin": { audio: 400, work: 20 } });
  await step(5, 90);
  await step(5, 90, "saving");
  // A new run from 90 percent that lasted 5 seconds is too short for the sums.
  expect(get(work.speed).totals["ggml-base.bin"]).toEqual({ audio: 400, work: 20 });
  stop();
});

test("a queued recording moves earlier and later", () => {
  const saved = new Map<string, string>([["shravanam.transcription-queue", '["m-a","m-b","m-c"]']]);
  const work = createTranscriptionWork({ storage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => { saved.set(key, value); } } });
  work.move("m-c", -1);
  expect(get(work.queue)).toEqual(["m-a", "m-c", "m-b"]);
  work.move("m-a", -1); work.move("m-b", 1); work.move("m-x", 1);
  expect(get(work.queue)).toEqual(["m-a", "m-c", "m-b"]);
  work.move("m-a", 1);
  expect(JSON.parse(saved.get("shravanam.transcription-queue")!)).toEqual(["m-c", "m-a", "m-b"]);
  expect(work.recording("m-a")).toEqual({});
});

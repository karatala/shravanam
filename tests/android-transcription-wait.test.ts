import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { modelErrors } from "../src/model-catalog";
import { transcriptionAudioFirst, transcriptionWaitStep, validTranscriptionCommand } from "../src/transcription";

const url = "https://www.youtube.com/watch?v=galleryVid0";
const job = (status: string, bytes = 0, total = 0, audioOnly = true, address = url) => ({ status, request: { type: "download", url: address, audioOnly }, bytes, total });

describe("transcription after an audio download", () => {
  test("waits with the share of a running download", () => {
    expect(transcriptionWaitStep([job("running", 25, 100)], url)).toEqual({ step: "wait", percent: 25 });
    expect(transcriptionWaitStep([job("queued")], url)).toEqual({ step: "wait", percent: null });
  });
  test("a paused download or a paused queue holds the wait", () => {
    expect(transcriptionWaitStep([job("paused", 10, 100)], url)).toEqual({ step: "wait", percent: 10, held: true });
    expect(transcriptionWaitStep([job("queued")], url, true)).toEqual({ step: "wait", percent: null, held: true });
    expect(transcriptionWaitStep([job("running", 25, 100)], url, true)).toEqual({ step: "wait", percent: 25 });
  });
  test("the audio of a transcription goes before the other downloads", () => {
    const jobs = [{ id: "t1", status: "ready" }, { id: "t2", status: "running" }, { id: "t3", status: "queued" }, { id: "t4", status: "paused" }];
    expect(transcriptionAudioFirst(jobs, "t4")).toEqual([{ type: "resume", id: "t4" }, { type: "move", id: "t4", beforeId: "t2" }]);
    expect(transcriptionAudioFirst([{ id: "t1", status: "failed" }, { id: "t2", status: "queued" }], "t1")).toEqual([{ type: "retry", id: "t1" }]);
    expect(transcriptionAudioFirst([{ id: "t1", status: "queued" }, { id: "t2", status: "ready" }], "t2")).toEqual([]);
  });
  test("starts when any copy of the address is ready", () => {
    expect(transcriptionWaitStep([job("failed"), job("ready", 100, 100, false)], url)).toEqual({ step: "start" });
  });
  test("stops when the download failed, was cancelled or is gone", () => {
    expect(transcriptionWaitStep([job("failed")], url)).toEqual({ step: "stop", reason: "failed" });
    expect(transcriptionWaitStep([job("cancelled")], url)).toEqual({ step: "stop", reason: "cancelled" });
    expect(transcriptionWaitStep([job("running", 1, 2, true, "https://www.youtube.com/watch?v=galleryVid1")], url)).toEqual({ step: "stop", reason: "missing" });
  });
  test("accepts the one-press command only with a media ID", () => {
    expect(validTranscriptionCommand({ type: "download-and-start", mediaId: "m-1" })).toBe(true);
    expect(validTranscriptionCommand({ type: "download-and-start", mediaId: "M 1" })).toBe(false);
    expect(validTranscriptionCommand({ type: "download-and-start" })).toBe(false);
  });
  test("the interface text after the automatic attempts is the Android text", async () => {
    const java = await readFile("native/android/player/src/main/java/org/karatala/shravanam/player/ModelDownloader.java", "utf8");
    expect(java).toContain(`static final String NETWORK = ${JSON.stringify(modelErrors.connection)};`);
  });
});

describe("Android start without a local copy (owner decision of 2026-12-28)", () => {
  // android-library.ts needs the Capacitor plugins, so this checks its source: a start without a copy queues the audio at once, and a failed download gives audioFailed for Retry.
  test("the start queues the audio download instead of a refusal", async () => {
    const source = await readFile("src/android-library.ts", "utf8");
    const start = source.slice(source.indexOf('else if (command.type !== "start")'), source.indexOf("let waiting: TranscriptionState"));
    expect(start).toContain("if (needsFile) { await queueTranscriptionAudio(command.mediaId); needsFile = false;");
    expect(source).toContain("else audioFailed = step.reason;");
    expect(source).toMatch(/request: \{ type: "download", url, audioOnly: true, quality: 720 \}, origin: "manual"/);
  });
  test("the panel has no separate Download and transcribe button", async () => {
    const panel = await readFile("src/TranscriptionForm.svelte", "utf8");
    expect(panel).not.toContain("Скачать и распознать");
    expect(panel).toContain('label: text("Retry", "Повторить"), run: () => command({ type: "start"');
  });
});

import { expect, test } from "bun:test";
import { get } from "svelte/store";
import { createTranscriptionWork, readTranscriptionQueue, transcriptionBanner, transcriptionQueueKey } from "../src/transcription-work";
import { transcriptionDefaults, type TranscriptionCommand, type TranscriptionState } from "../src/transcription";

/** A fake host: the job goes on by itself on each state request, as Bun or the Android service do without the interface. */
function fakeHost(steps: Partial<TranscriptionState>[]) {
  const commands: TranscriptionCommand[] = [];
  let index = -1;
  const base: TranscriptionState = { config: { ...transcriptionDefaults, model: "C:\\models\\ggml-tiny-q5_1.bin" }, job: null, download: null, downloaded: [], custom: [], waiting: null, audioFailed: null };
  let current: TranscriptionState = base;
  const request = async (command: TranscriptionCommand) => {
    commands.push(command);
    if (command.type === "start" || command.type === "download-model" || command.type === "state" && index >= 0) index = Math.min(steps.length - 1, index + 1);
    if (command.type === "cancel") { current = { ...current, job: current.job ? { ...current.job, phase: "cancelled" } : null, waiting: null }; index = steps.length; return current; }
    if (index >= 0 && index < steps.length) current = { ...base, ...steps[index] };
    return current;
  };
  return { request, commands };
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const job = (phase: "preparing" | "transcribing" | "saving" | "complete" | "failed", percent = 0, extra = {}) => ({ job: { id: 7, mediaId: "m-one", phase, percent, error: phase === "failed" ? "Whisper failed. / Ошибка whisper." : "", ...extra } });

test("closing the popup does not stop the work: the poller goes on and reports the finished text", async () => {
  const host = fakeHost([job("preparing"), job("transcribing", 40), job("transcribing", 90), job("complete", 100, { recordId: "t-1" })]);
  const work = createTranscriptionWork({ pollMs: 5, hidden: () => false });
  let refreshed = 0;
  const stop = work.connect(host.request, () => { refreshed++; });
  work.popup(true);
  await work.command({ type: "start", mediaId: "m-one" });
  work.popup(false);
  expect(get(work.popups)).toBe(0);
  for (let attempt = 0; attempt < 100 && !get(work.outcome); attempt++) await wait(5);
  stop();
  expect(host.commands.filter(command => command.type === "cancel")).toEqual([]);
  expect(get(work.outcome)).toEqual({ stage: "job", kind: "complete", mediaId: "m-one", recordId: "t-1" });
  expect(refreshed).toBe(1);
  expect(transcriptionBanner(get(work.state), get(work.outcome))).toMatchObject({ stage: "complete", mediaId: "m-one", recordId: "t-1" });
  work.dismiss();
  expect(transcriptionBanner(get(work.state), get(work.outcome))).toBeNull();
});

test("the state and the choices stay for every page and popup; a new connection after a reload shows the running work", async () => {
  const host = fakeHost([job("transcribing", 30)]);
  const work = createTranscriptionWork({ pollMs: 1000, hidden: () => false });
  work.connect(host.request);
  await work.command({ type: "start", mediaId: "m-one" });
  work.draft.update(item => ({ ...item, query: "medium", dirty: true, config: { ...item.config, language: "ru" } }));
  work.popup(true); work.popup(false);
  // Another page reads the same work: the choices of the closed popup and the job are still there.
  expect(get(work.draft)).toMatchObject({ query: "medium", dirty: true, config: { language: "ru" } });
  expect(transcriptionBanner(get(work.state), null)).toMatchObject({ stage: "transcribing", percent: 30, mediaId: "m-one", cancel: { type: "cancel" } });
  // A reload makes a new work object: its first state request shows the job that the host still runs.
  const reloaded = createTranscriptionWork({ pollMs: 1000, hidden: () => false });
  const stop = reloaded.connect(host.request);
  for (let attempt = 0; attempt < 20 && !get(reloaded.state); attempt++) await wait(5);
  stop();
  expect(transcriptionBanner(get(reloaded.state), null)).toMatchObject({ stage: "transcribing", mediaId: "m-one" });
});

test("Cancel from the banner stops the work and leaves no outcome", async () => {
  const host = fakeHost([job("transcribing", 10)]);
  const work = createTranscriptionWork({ pollMs: 1000, hidden: () => false });
  work.connect(host.request);
  await work.command({ type: "start", mediaId: "m-one" });
  const banner = transcriptionBanner(get(work.state), get(work.outcome))!;
  await work.command(banner.cancel!);
  expect(host.commands.at(-1)).toEqual({ type: "cancel" });
  expect(get(work.state)?.job?.phase).toBe("cancelled");
  expect(transcriptionBanner(get(work.state), get(work.outcome))).toBeNull();
});

test("a failed job, a failed audio download and a failed model download give the reason and Retry", async () => {
  const host = fakeHost([job("transcribing", 10), job("failed")]);
  const work = createTranscriptionWork({ pollMs: 1000, hidden: () => false });
  work.connect(host.request);
  await work.command({ type: "start", mediaId: "m-one" });
  await work.poll();
  expect(transcriptionBanner(get(work.state), get(work.outcome))).toMatchObject({ stage: "failed", error: "Whisper failed. / Ошибка whisper.", retry: { type: "start", mediaId: "m-one" } });

  const audio = fakeHost([{ waiting: { mediaId: "m-two", percent: 20 } }, { waiting: null, audioFailed: "failed" }]);
  const second = createTranscriptionWork({ pollMs: 1000, hidden: () => false });
  second.connect(audio.request);
  await second.command({ type: "start", mediaId: "m-two" });
  expect(transcriptionBanner(get(second.state), null)).toMatchObject({ stage: "audio", percent: 20, mediaId: "m-two" });
  await second.poll();
  expect(get(second.outcome)).toMatchObject({ stage: "audio", kind: "failed", mediaId: "m-two", retry: { type: "start", mediaId: "m-two" } });

  const model = fakeHost([{ download: { file: "ggml-small-q5_1.bin", received: 50, total: 100, phase: "downloading", error: "" } }, { download: { file: "ggml-small-q5_1.bin", received: 50, total: 100, phase: "failed", error: "No connection. / Нет связи." } }]);
  const third = createTranscriptionWork({ pollMs: 1000, hidden: () => false });
  third.connect(model.request);
  await third.command({ type: "download-model", file: "ggml-small-q5_1.bin" });
  expect(transcriptionBanner(get(third.state), null)).toMatchObject({ stage: "model", title: "small q5_1", percent: 50, cancel: { type: "cancel-model-download" } });
  await third.poll();
  expect(get(third.outcome)).toMatchObject({ stage: "model", kind: "failed", retry: { type: "download-model", file: "ggml-small-q5_1.bin" } });
});

test("several works show as one line with the number of the others", () => {
  const state = { config: transcriptionDefaults, ...job("transcribing", 25), download: { file: "ggml-base-q5_1.bin", received: 1, total: 4, phase: "downloading" as const, error: "" } };
  expect(transcriptionBanner(state, null)).toMatchObject({ stage: "transcribing", percent: 25, more: 1 });
});

/** A host that does one transcription at a time: each state request moves the job one phase forward. */
function oneJobHost() {
  const starts: string[] = [];
  const phases = ["preparing", "transcribing", "complete"] as const;
  let id = 0, at = 0, media = "";
  const snapshot = (): TranscriptionState => ({ config: { ...transcriptionDefaults, model: "C:\\models\\ggml-tiny-q5_1.bin" }, job: media ? { id, mediaId: media, phase: phases[at]!, percent: 0, error: "", ...(phases[at] === "complete" ? { recordId: `t-${id}` } : {}) } : null, download: null, downloaded: [], custom: [], waiting: null, audioFailed: null });
  const request = async (command: TranscriptionCommand) => {
    if (command.type === "start") { if (media && at < 2) throw new Error("busy"); starts.push(command.mediaId); id++; at = 0; media = command.mediaId; }
    else if (command.type === "state" && media && at < 2) at++;
    return snapshot();
  };
  return { request, starts };
}

test("a start during another transcription joins the queue, and the queue goes on in order after a reload", async () => {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => { saved.set(key, value); } };
  const host = oneJobHost();
  const work = createTranscriptionWork({ pollMs: 5, hidden: () => true, storage });
  const end = work.connect(host.request);
  await work.command({ type: "start", mediaId: "m-one" });
  await work.command({ type: "start", mediaId: "m-two" });
  await work.command({ type: "start", mediaId: "m-three" });
  await work.command({ type: "start", mediaId: "m-two" });
  await work.command({ type: "start", mediaId: "m-one" });
  expect(host.starts).toEqual(["m-one"]);
  expect(get(work.queue)).toEqual(["m-two", "m-three"]);
  expect(transcriptionBanner(get(work.state), null, get(work.queue).length)).toMatchObject({ mediaId: "m-one", queued: 2 });
  work.unqueue("m-two");
  expect(JSON.parse(saved.get(transcriptionQueueKey)!)).toEqual(["m-three"]);
  await work.command({ type: "start", mediaId: "m-two" });
  end();
  // A reload: a new work reads the saved queue and starts the next recording when the host is free.
  const next = createTranscriptionWork({ pollMs: 5, hidden: () => false, storage });
  expect(get(next.queue)).toEqual(["m-three", "m-two"]);
  const stop = next.connect(host.request);
  for (let attempt = 0; attempt < 200 && (host.starts.length < 3 || get(next.state)?.job?.phase !== "complete"); attempt++) await wait(5);
  stop();
  expect(host.starts).toEqual(["m-one", "m-three", "m-two"]);
  expect(get(next.queue)).toEqual([]);
  expect(readTranscriptionQueue('["m-one","m-one",5,"BAD ID"]')).toEqual(["m-one"]);
  expect(readTranscriptionQueue("{")).toEqual([]);
});
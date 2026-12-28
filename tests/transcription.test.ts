import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createTranscription, runTranscriptionProcess } from "../desktop/transcription.js";
import { transcriptionArguments, transcriptionDefaults, transcriptionProgress, transcriptionText, validTranscriptionCommand } from "../src/transcription";
import { validLibraryRequest } from "../src/library-client";

const vtt = "WEBVTT\n\n00:01.100 --> 00:03.200\nRecognized speech\n";
async function waitFor(check: () => boolean) { for (let idx = 0; idx < 200; idx++) { if (check()) return; await Bun.sleep(5); } throw new Error("Expected transcription state not reached"); }
async function fixture(check: (context: any) => Promise<void>, runner?: (context: any) => Promise<void>) {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "transcription-"));
  const model = join(profile, "model file.bin"), source = join(profile, "recording with spaces.wav");
  await writeFile(model, "local model"); await writeFile(source, "local audio");
  const config = { ...transcriptionDefaults, model, executable: process.execPath, ffmpeg: process.execPath, language: "ru" };
  const saved: any[] = [], calls: any[] = [];
  let generation = 1, binding = source;
  const owner = { generation: () => generation, resolveMedia: () => ({ path: binding }), saveResult: async (mediaId: string, value: unknown, expected: number) => { expect(expected).toBe(generation); const record = { id: `transcript-${saved.length}`, mediaId, value }; saved.push(record); return record; } };
  const run = async (executable: string, args: string[], options: any) => {
    calls.push({ executable, args });
    if (args.includes("-i")) { await writeFile(args.at(-1)!, "prepared PCM".repeat(8)); return; }
    options.output?.("progress = 25%");
    if (runner) await runner({ args, options, profile, owner, setGeneration: (value: number) => { generation = value; }, setBinding: (value: string) => { binding = value; } });
    await writeFile(args[args.indexOf("-of") + 1] + ".vtt", vtt);
  };
  const transcriber = await createTranscription(profile, owner, { run });
  try { await transcriber.command({ type: "configure", config }); await check({ transcriber, profile, source, model, saved, calls, owner }); }
  finally { await transcriber.close(); }
}

test("shared transcription protocol bounds local inputs and keeps original timed text", () => {
  const config = { ...transcriptionDefaults, model: "C:\\models\\multi language.bin" };
  const args = transcriptionArguments(config, "C:\\audio\\input.wav", "C:\\private\\output");
  expect(args).toContain("-ovtt"); expect(args).toContain(config.model); expect(args).toContain("auto");
  expect(validTranscriptionCommand({ type: "configure", config })).toBe(true);
  expect(validTranscriptionCommand({ type: "configure", config: { ...config, model: "https://host/model.bin" } })).toBe(false);
  expect(validLibraryRequest({ type: "transcription", command: { type: "start", mediaId: "media" } })).toBe(true);
  expect(validLibraryRequest({ type: "transcription", command: { type: "start", mediaId: "media", path: "C:\\secret.wav" } })).toBe(false);
  expect(validTranscriptionCommand({ type: "choose-model" })).toBe(true);
  expect(validTranscriptionCommand({ type: "choose-model", uri: "content://model" })).toBe(false);
  expect(transcriptionProgress("whisper: progress = 26%\nprogress = 70%")).toBe(70);
  expect(transcriptionProgress("local path 999% / model")).toBeNull();
  expect(transcriptionText(vtt, "media", "auto")).toMatchObject({ targetId: "media", role: "transcript", language: "und", original: vtt, edited: null, cues: [{ start: 1.1, end: 3.2, text: "Recognized speech" }] });
});

test("transcription prepares local audio, reports progress and saves a new captured source record", async () => {
  await fixture(async ({ transcriber, profile, source, model, saved, calls }) => {
    const first = await transcriber.command({ type: "start", mediaId: "media-one" });
    expect(first.job.phase).toBe("preparing");
    await waitFor(() => transcriber.snapshot().job.phase === "complete");
    await transcriber.close();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ mediaId: "media-one", value: { targetId: "media-one", role: "transcript", language: "ru" } });
    expect(calls[0].args).toContain(source); expect(calls[0].args).toContain("file,pipe"); expect(calls[1].args).toContain(model);
    expect(await readdir(join(profile, "transcription-cache"))).toEqual([]);
    const stored = JSON.parse(await readFile(join(profile, "transcription-job.json"), "utf8"));
    expect(stored.job).toMatchObject({ phase: "complete", mediaId: "media-one" });
    expect(JSON.stringify(stored.job)).not.toContain(source);
  });
});

test("cancellation stops an active job without saving text and a restart never autostarts it", async () => {
  let entered = false;
  await fixture(async ({ transcriber, profile, owner, saved }) => {
    await transcriber.command({ type: "start", mediaId: "media-one" });
    await waitFor(() => entered);
    await expect(transcriber.command({ type: "start", mediaId: "media-two" })).rejects.toThrow("Another transcription");
    await transcriber.command({ type: "cancel" });
    await waitFor(() => transcriber.snapshot().job.phase === "cancelled");
    expect(saved).toEqual([]);
    await transcriber.close();
    const stored = JSON.parse(await readFile(join(profile, "transcription-job.json"), "utf8")); stored.job.phase = "transcribing";
    await writeFile(join(profile, "transcription-job.json"), JSON.stringify(stored));
    const reopened = await createTranscription(profile, owner, { run: () => { throw new Error("Must not autostart"); } });
    expect(reopened.snapshot().job.phase).toBe("interrupted"); await reopened.close();
  }, async ({ options }) => { entered = true; await new Promise((_, reject) => options.signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true })); });
});

test("data replacement during recognition prevents late transcript writes", async () => {
  await fixture(async ({ transcriber, saved }) => {
    await transcriber.command({ type: "start", mediaId: "media-one" });
    await waitFor(() => transcriber.snapshot().job.phase === "failed");
    expect(transcriber.snapshot().job.error).toContain("library or source file changed"); expect(saved).toEqual([]);
  }, async ({ setGeneration }) => { setGeneration(2); });
});

test("owned transcription processes use argument arrays, bounded output and cancellation", async () => {
  let output = "";
  await runTranscriptionProcess(process.execPath, ["-e", "process.stdout.write(process.argv[1]);", "literal $(not a shell) & text"], { signal: new AbortController().signal, timeout: 3000, output: (chunk: string) => { output += chunk; } });
  expect(output).toBe("literal $(not a shell) & text");
  await expect(runTranscriptionProcess(process.execPath, ["-e", "process.stdout.write('x'.repeat(3*1024*1024));"], { signal: new AbortController().signal, timeout: 3000 })).rejects.toThrow("output-limit");
  const abort = new AbortController();
  const pending = runTranscriptionProcess(process.execPath, ["-e", "setInterval(()=>{},1000);"], { signal: abort.signal, timeout: 3000 });
  abort.abort(); await expect(pending).rejects.toThrow("cancelled");
});

test("whisper-cli of the package is used when the person entered no path, and a path of the person wins", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "transcription-bundled-"));
  const model = join(profile, "model.bin"), source = join(profile, "audio.wav"), bundled = join(profile, "whisper-cli.exe"), own = join(profile, "own-whisper.exe");
  for (const file of [model, source, bundled, own]) await writeFile(file, "fixture");
  const calls: string[] = [];
  const owner = { generation: () => 1, resolveMedia: () => ({ path: source }), saveResult: async (mediaId: string) => ({ id: "transcript", mediaId }) };
  const run = async (executable: string, args: string[]) => { calls.push(executable); if (args.includes("-i")) { await writeFile(args.at(-1)!, "prepared PCM".repeat(8)); return; } await writeFile(args[args.indexOf("-of") + 1] + ".vtt", vtt); };
  const transcriber = await createTranscription(profile, owner, { run, bundledWhisper: bundled });
  try {
    for (const [executable, expected] of [["", bundled], [own, own]]) {
      calls.length = 0;
      // The job of the previous round may still save its state; settings change only after it ends.
      for (let attempt = 0; ; attempt++) { try { await transcriber.command({ type: "configure", config: { ...transcriptionDefaults, model, executable, ffmpeg: process.execPath, language: "ru" } }); break; } catch (error) { if (attempt > 100) throw error; await Bun.sleep(5); } }
      await transcriber.command({ type: "start", mediaId: "media" });
      await waitFor(() => transcriber.snapshot().job.phase === "complete");
      expect(calls.at(-1)?.toLowerCase()).toBe(expected.toLowerCase());
    }
  } finally { await transcriber.close(); }
});
test("a recording without a local copy downloads its audio first, then transcribes it (owner decision of 2026-12-28)", async () => {
  await fixture(async ({ transcriber, owner, source, saved, calls }) => {
    const url = "https://www.youtube.com/watch?v=galleryVid0";
    let status = "queued", downloads = 0;
    owner.resolveMedia = () => undefined;
    owner.localCopy = async () => status === "ready" ? source : null;
    owner.downloadAudio = async () => { downloads++; return url; };
    owner.audioJobs = () => [{ status, request: { type: "download", url }, bytes: status === "running" ? 40 : 0, total: 100 }];
    await transcriber.command({ type: "start", mediaId: "media-web" });
    await waitFor(() => transcriber.snapshot().waiting?.mediaId === "media-web");
    expect(calls).toHaveLength(0);
    status = "running"; await Bun.sleep(1100);
    expect(transcriber.snapshot().waiting).toEqual({ mediaId: "media-web", percent: 40 });
    status = "ready";
    await waitFor(() => transcriber.snapshot().job.phase === "complete");
    expect(downloads).toBe(1); expect(calls[0].args).toContain(source); expect(saved).toHaveLength(1);
    expect(transcriber.snapshot()).toMatchObject({ waiting: null, audioFailed: null });
  });
});

test("a failed audio download gives its reason and Retry starts the download again", async () => {
  await fixture(async ({ transcriber, owner, calls }) => {
    const url = "https://www.youtube.com/watch?v=galleryVid0";
    let downloads = 0;
    owner.resolveMedia = () => undefined;
    owner.localCopy = async () => null;
    owner.downloadAudio = async () => { downloads++; return url; };
    owner.audioJobs = () => [{ status: "failed", request: { type: "download", url }, bytes: 0, total: 100 }];
    await transcriber.command({ type: "start", mediaId: "media-web" });
    await waitFor(() => transcriber.snapshot().job.phase === "failed");
    expect(transcriber.snapshot()).toMatchObject({ waiting: null, audioFailed: "failed" });
    expect(transcriber.snapshot().job.error).toContain("Повторить");
    expect(calls).toHaveLength(0);
    await Bun.sleep(50); // The job ends after its state is saved.
    await transcriber.command({ type: "start", mediaId: "media-web" });
    await waitFor(() => downloads === 2);
  });
});

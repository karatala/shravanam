import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createTranscription, runTranscriptionProcess } from "../desktop/transcription.js";
import { mpvDecodeArguments, transcriptionDefaults, transcriptionWaveBytes } from "../src/transcription";

const vtt = "WEBVTT\n\n00:01.100 --> 00:03.200\nRecognized speech\n";
async function waitFor(check: () => boolean) { for (let idx = 0; idx < 400; idx++) { if (check()) return; await Bun.sleep(5); } throw new Error("Expected transcription state not reached"); }
/** A 16-bit stereo 44.1 kHz WAV with a tone, so mpv has real audio to resample. */
function toneWave(seconds: number) {
  const frames = 44100 * seconds, data = Buffer.alloc(frames * 4), head = Buffer.alloc(44);
  for (let idx = 0; idx < frames; idx++) { const value = Math.round(Math.sin(idx / 20) * 8000); data.writeInt16LE(value, idx * 4); data.writeInt16LE(value, idx * 4 + 2); }
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
  head.writeUInt32LE(44100, 24); head.writeUInt32LE(44100 * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
async function setup(options: { ffmpeg?: string; mpv?: string; free?: number; run?: (executable: string, args: string[], options: any) => Promise<void> } = {}) {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "transcription-decode-"));
  const model = join(profile, "model.bin"), source = join(profile, "talk.m4a");
  await writeFile(model, "model"); await writeFile(source, "compressed audio");
  const calls: { executable: string; args: string[] }[] = [];
  const saved: unknown[] = [];
  const run = options.run ?? (async (executable: string, args: string[]) => {
    calls.push({ executable, args });
    const output = args.find(arg => arg.startsWith("--o="))?.slice(4) ?? (args.includes("-i") ? args.at(-1) : null);
    if (output) { await writeFile(output, Buffer.alloc(1000)); return; }
    await writeFile(args[args.indexOf("-of") + 1] + ".vtt", vtt);
  });
  const owner = { generation: () => 1, resolveMedia: () => ({ path: source }), saveResult: async (mediaId: string, value: unknown) => { saved.push(value); return { id: "transcript-1", mediaId, value }; } };
  const transcriber = await createTranscription(profile, owner, { run, bundledMpv: options.mpv ?? join(profile, "no-mpv.exe"), freeBytes: async () => options.free ?? 1e12 });
  await transcriber.command({ type: "configure", config: { ...transcriptionDefaults, model, executable: process.execPath, ffmpeg: options.ffmpeg ?? "", language: "ru" } });
  return { transcriber, calls, profile, saved };
}

test("without an ffmpeg path the audio is decoded by the mpv of the package into a 16 kHz mono WAV", async () => {
  const { transcriber, calls, profile, saved } = await setup({ mpv: process.execPath });
  try {
    await transcriber.command({ type: "start", mediaId: "media" });
    await waitFor(() => ["complete", "failed"].includes(transcriber.snapshot().job?.phase ?? ""));
    expect(transcriber.snapshot().job).toMatchObject({ phase: "complete" });
    expect(calls[0].args).toContain("--audio-samplerate=16000");
    expect(calls[0].args).toContain("--audio-channels=mono");
    expect(calls[0].args.at(-2)).toBe("--");
    expect(saved).toHaveLength(1);
    expect(await readdir(join(profile, "transcription-cache"))).toEqual([]);
  } finally { await transcriber.close(); }
});

test("an ffmpeg path of the person wins over mpv", async () => {
  const { transcriber, calls } = await setup({ ffmpeg: process.execPath, mpv: process.execPath });
  try {
    await transcriber.command({ type: "start", mediaId: "media" });
    await waitFor(() => ["complete", "failed"].includes(transcriber.snapshot().job?.phase ?? ""));
    expect(calls[0].args).toContain("-i");
  } finally { await transcriber.close(); }
});

test("too little free space for the temporary audio stops before decoding, with the size in the message", async () => {
  const { transcriber, calls } = await setup({ mpv: process.execPath, free: 10 * 1024 * 1024 });
  try {
    await transcriber.command({ type: "start", mediaId: "media" });
    await waitFor(() => transcriber.snapshot().job?.phase === "failed");
    expect(transcriber.snapshot().job?.error).toContain("МБ");
    expect(calls).toHaveLength(0);
    expect(transcriptionWaveBytes(10 * 1024 ** 3)).toBe(6 * 3600 * 32000 + 1024);
  } finally { await transcriber.close(); }
});

test("cancel during decoding stops the decoder and removes the temporary folder", async () => {
  let release = () => {};
  const { transcriber, profile } = await setup({ mpv: process.execPath, run: (executable, args, options) => new Promise((done, fail) => { release = () => done(undefined); options.signal.addEventListener("abort", () => fail(new Error("cancelled")), { once: true }); }) });
  try {
    await transcriber.command({ type: "start", mediaId: "media" });
    await waitFor(() => transcriber.snapshot().job?.phase === "preparing" && (release !== undefined));
    await Bun.sleep(20);
    await transcriber.command({ type: "cancel" });
    await waitFor(() => transcriber.snapshot().job?.phase === "cancelled");
  } finally { await transcriber.close(); }
  expect(await readdir(join(profile, "transcription-cache"))).toEqual([]);
});

const mpv = Bun.which(process.platform === "win32" ? "mpv.exe" : "mpv");
test.skipIf(!mpv)("real mpv turns a stereo 44.1 kHz WAV into a plain 16 kHz mono 16-bit WAV", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const folder = await mkdtemp(join(resolve("tmp"), "mpv-decode-"));
  const source = join(folder, "тон с пробелом.wav"), wave = join(folder, "audio.wav");
  await writeFile(source, toneWave(2));
  await runTranscriptionProcess(mpv!, mpvDecodeArguments(source, wave), { signal: new AbortController().signal, timeout: 60000 });
  const bytes = await readFile(wave);
  expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
  expect(bytes.readUInt16LE(22)).toBe(1);
  expect(bytes.readUInt32LE(24)).toBe(16000);
  expect(bytes.readUInt16LE(34)).toBe(16);
  expect(bytes.toString("ascii", 36, 40)).toBe("data");
  expect(Math.abs(bytes.length - 44 - 2 * 16000 * 2)).toBeLessThan(4000);
});

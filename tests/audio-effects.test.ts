import { expect, test } from "bun:test";
import { compileAudioEffects, defaultAudioEffects, mpvAudioEffectsFilter, PcmAudioEffects, validAudioEffects } from "../src/audio-effects";
import { validateLibrary } from "../src/data/model";
import { validLibraryCommand } from "../src/library";
import { prepareSleepAssets } from "../scripts/prepare-sleep.js";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";

function tone(amplitude: number, frequency = 125, seconds = 1, sampleRate = 8000) { return Float32Array.from({ length: sampleRate * seconds }, (_, idx) => amplitude * Math.sin(2 * Math.PI * frequency * idx / sampleRate)); }
function rms(samples: Float32Array, skip = 0) { return Math.sqrt(samples.slice(skip).reduce((sum, value) => sum + value * value, 0) / (samples.length - skip)); }
test("recording effects validate, stay linked to a media record and reject invalid DSP values", () => {
  expect(validAudioEffects(defaultAudioEffects)).toBe(true);
  expect(validAudioEffects({ ...defaultAudioEffects, limiter: { enabled: true, ceilingDb: NaN } })).toBe(false);
  expect(validAudioEffects({ ...defaultAudioEffects, noise: { ...defaultAudioEffects.noise, sampleStart: 1, sampleEnd: 1.01 } })).toBe(false);
  const value = { mediaId: "book", settings: structuredClone(defaultAudioEffects) };
  expect(validLibraryCommand({ type: "save", kind: "audio-effects", id: "fx-book", value })).toBe(true);
  expect(validateLibrary({ schemaVersion: 1, records: [{ id: "book", kind: "media", updatedAt: 0, value: { title: "Book", mediaType: "audio", file: null, sourceId: null } }, { id: "fx-book", kind: "audio-effects", updatedAt: 1, value }] }).records).toHaveLength(2);
});
test("equalizer boosts the selected band and limiter bounds processed peaks", () => {
  const settings = structuredClone(defaultAudioEffects); settings.equalizer = { enabled: true, low: 6, mid: 0, high: 0 };
  const samples = tone(0.05), processor = new PcmAudioEffects(compileAudioEffects(settings, 8000)); processor.process([samples]);
  expect(rms(samples, 1000) / (0.05 / Math.sqrt(2))).toBeCloseTo(Math.pow(10, 6 / 20), 1);
  settings.limiter = { enabled: true, ceilingDb: -6 }; const limited = tone(0.9); new PcmAudioEffects(compileAudioEffects(settings, 8000)).process([limited]);
  expect(Math.max(...limited.map(Math.abs))).toBeLessThanOrEqual(Math.pow(10, -6 / 20) + 1e-6);
});
test("compression reduces sustained loud audio and learned spectral suppression removes quiet noise", () => {
  const compressed = structuredClone(defaultAudioEffects); compressed.compressor = { enabled: true, thresholdDb: -24, ratio: 4, attackMs: 1, releaseMs: 180 };
  const speech = tone(0.5, 500, 2); new PcmAudioEffects(compileAudioEffects(compressed, 8000)).process([speech]); expect(rms(speech, 8000)).toBeLessThan(0.15);
  const gated = structuredClone(defaultAudioEffects); gated.noise = { ...gated.noise, enabled: true, floorDb: -50, reductionDb: 20 };
  const learner = new PcmAudioEffects(compileAudioEffects(defaultAudioEffects, 8000)); learner.startLearning(8000); learner.process([tone(0.001, 500)]); gated.noise.profile = learner.learnedProfile!; gated.noise.floorDb = learner.learnedDb!;
  const quiet = tone(0.001, 500, 2); new PcmAudioEffects(compileAudioEffects(gated, 8000)).process([quiet]); expect(rms(quiet, 8000)).toBeLessThan(0.0001);
});
test("noise sample learns raw RMS independently of effects and mpv graph stays numeric", () => {
  const processor = new PcmAudioEffects(compileAudioEffects(defaultAudioEffects, 8000)); processor.startLearning(8000); processor.process([tone(0.02, 500)]);
  expect(processor.learnedDb!).toBeCloseTo(20 * Math.log10(0.02 / Math.sqrt(2)), 2);
  const settings = structuredClone(defaultAudioEffects); settings.noise.enabled = true; settings.compressor.enabled = true; settings.limiter.enabled = true;
  expect(mpvAudioEffectsFilter(settings)).toContain("afftdn=nr="); expect(mpvAudioEffectsFilter(settings)).toContain("acompressor=threshold="); expect(mpvAudioEffectsFilter(settings)).toContain("alimiter=limit=");
});
test("packaged Android script compiles identical DSP coefficients", async () => {
  await mkdir("tmp", { recursive: true }); const directory = await mkdtemp(join(resolve("tmp"), "recording-effects-runtime-")); await prepareSleepAssets(directory);
  const runtime: { shravanamAudioEffects?: (input: string) => string } = {}; runInNewContext(await readFile(join(directory, "shravanam_sleep.js"), "utf8"), runtime);
  const settings = structuredClone(defaultAudioEffects); settings.equalizer.low = -3; settings.equalizer.enabled = true;
  expect(JSON.parse(runtime.shravanamAudioEffects!(JSON.stringify({ settings, sampleRate: 48000 })))).toEqual(compileAudioEffects(settings, 48000));
});

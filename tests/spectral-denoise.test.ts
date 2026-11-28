import { expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { runInNewContext } from "node:vm";
import { compileAudioEffects, defaultAudioEffects, PcmAudioEffects, mpvAudioEffectsFilter, validAudioEffects } from "../src/audio-effects";
import { validNoiseProfile } from "../src/spectral-denoise";
import { encodeArchive, decodeArchive } from "../src/data/archive";
import { validateLibrary } from "../src/data/model";

const sampleRate = 16000;
const tone = (frequency: number, amplitude: number, length = sampleRate) => Float32Array.from({ length }, (_, idx) => amplitude * Math.sin(2 * Math.PI * frequency * idx / sampleRate));
function learn() { const effect = new PcmAudioEffects(compileAudioEffects(defaultAudioEffects, sampleRate)); effect.startLearning(sampleRate); effect.process([tone(3000, 0.08), tone(3000, -0.08)]); return effect.learnedProfile!; }
function settings() { const value = structuredClone(defaultAudioEffects), profile = learn(); value.noise = { ...value.noise, enabled: true, floorDb: profile.levelDb, reductionDb: 24, profile }; return value; }
function amplitude(samples: Float32Array, frequency: number, skip = sampleRate) { let real = 0, imaginary = 0; for (let idx = skip; idx < samples.length; idx++) { const phase = 2 * Math.PI * frequency * idx / sampleRate; real += samples[idx] * Math.cos(phase); imaginary += samples[idx] * Math.sin(phase); } return 2 * Math.hypot(real, imaginary) / (samples.length - skip); }
function mixture(scale = 1) { return Float32Array.from({ length: sampleRate * 2 + 73 }, (_, idx) => scale * (0.16 * Math.sin(2 * Math.PI * 500 * idx / sampleRate) + 0.06 * Math.sin(2 * Math.PI * 1000 * idx / sampleRate)) + 0.08 * Math.sin(2 * Math.PI * 3000 * idx / sampleRate)); }
function render(channels: Float32Array[], sizes = [channels[0].length]) {
  const effect = new PcmAudioEffects(compileAudioEffects(settings(), sampleRate)), output = channels.map(() => [] as number[]); let offset = 0, part = 0;
  while (offset < channels[0].length) { const count = Math.min(sizes[part++ % sizes.length], channels[0].length - offset), block = channels.map(channel => channel.slice(offset, offset + count)); effect.process(block); for (let channel = 0; channel < output.length; channel++) output[channel].push(...block[channel]); offset += count; }
  const tail = effect.flush(); for (let channel = 0; channel < output.length; channel++) output[channel].push(...tail[channel]);
  expect(effect.flush()[0]).toHaveLength(0);
  return output.map(channel => Float32Array.from(channel.slice(512)));
}
test("spectral suppression attenuates noise while simultaneous speech harmonics remain", () => {
  const input = mixture(), result = render([input])[0]; expect(result).toHaveLength(input.length);
  expect(amplitude(result, 3000) / amplitude(input, 3000)).toBeLessThan(0.09);
  expect(amplitude(result, 500) / amplitude(input, 500)).toBeGreaterThan(0.97);
  expect(amplitude(result, 1000) / amplitude(input, 1000)).toBeGreaterThan(0.97);
});
test("arbitrary chunk boundaries, stereo phase and end-of-stream preserve the full recording", () => {
  const channels = [mixture(), mixture(0.5)], whole = render(channels), chunked = render(channels, [1, 7, 128, 511, 997]);
  for (let channel = 0; channel < channels.length; channel++) { expect(chunked[channel]).toEqual(whole[channel]); expect(amplitude(whole[channel], 3000)).toBeLessThan(0.008); }
  expect(amplitude(whole[1], 500) / amplitude(whole[0], 500)).toBeCloseTo(0.5, 3);
});
test("minimum noise sample, profile validation and portable archive retain bounded spectral data", async () => {
  const effect = new PcmAudioEffects(compileAudioEffects(defaultAudioEffects, 8000)); effect.startLearning(800); effect.process([tone(3000, 0.08, 800)]);
  expect(validNoiseProfile(effect.learnedProfile)).toBe(true); expect(validNoiseProfile({ ...learn(), power: Array(258).fill(0) })).toBe(false);
  expect(validNoiseProfile({ ...learn(), power: Array(257).fill(NaN) })).toBe(false);
  const value = settings(); expect(validAudioEffects(value)).toBe(true); expect(validAudioEffects({ ...value, noise: { ...value.noise, profile: null } })).toBe(false);
  const library = validateLibrary({ schemaVersion: 1, records: [{ id: "book", kind: "media", updatedAt: 0, value: { title: "Book", mediaType: "audio", file: null, sourceId: null } }, { id: "fx-book", kind: "audio-effects", updatedAt: 1, value: { mediaId: "book", settings: value } }] });
  expect((await decodeArchive(await encodeArchive(library))).payload).toEqual(library);
  expect(mpvAudioEffectsFilter(value)).toContain(":nt=c:bn="); expect(mpvAudioEffectsFilter(value)).not.toContain("agate");
});
test("a neutral processor and cancelled learning retain exact PCM without adding delay", () => {
  const effect = new PcmAudioEffects(compileAudioEffects(defaultAudioEffects, sampleRate)), original = mixture(), samples = original.slice();
  effect.startLearning(1000); effect.spectral.cancelLearning(); effect.process([samples]); expect(samples).toEqual(original); expect(effect.learnedProfile).toBeNull(); expect(effect.flush()[0]).toHaveLength(0);
});
test("the production-minified classes remain self-contained in the audio worklet", async () => {
  await mkdir("tmp", { recursive: true }); const directory = await mkdtemp(join(resolve("tmp"), "spectral-worklet-"));
  await writeFile(join(directory, "probe.ts"), `import {PcmAudioEffects} from ${JSON.stringify(resolve("src/audio-effects.ts"))};import {SpectralDenoiser} from ${JSON.stringify(resolve("src/spectral-denoise.ts"))};Object.assign(globalThis,{effectSource:PcmAudioEffects.toString(),spectralSource:SpectralDenoiser.toString()});`);
  const build = await Bun.build({ entrypoints: [join(directory, "probe.ts")], format: "iife", target: "browser", minify: true }); expect(build.success).toBe(true);
  const runtime: Record<string, any> = { Float32Array }; runInNewContext(await build.outputs[0].text(), runtime);
  runInNewContext(`const PcmAudioEffects=${runtime.effectSource};PcmAudioEffects.Spectral=${runtime.spectralSource};globalThis.effect=new PcmAudioEffects(${JSON.stringify(compileAudioEffects(settings(), sampleRate))});`, runtime);
  const samples = mixture(); runtime.effect.process([samples]); expect(amplitude(samples, 3000)).toBeLessThan(0.008);
});

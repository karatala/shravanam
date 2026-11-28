import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { measureRecordingNoise } from "../desktop/noise-measurement.js";
import { validNoiseProfile } from "../src/spectral-denoise";

function pcm() { const bytes = Buffer.alloc(2400 * 8); for (let idx = 0; idx < 2400; idx++) { const sample = .08 * Math.sin(2 * Math.PI * 3000 * idx / 24000); bytes.writeFloatLE(sample, idx * 8); bytes.writeFloatLE(-sample, idx * 8 + 4); } return bytes; }
function decoder(write) {
  let captured, killed = false;
  const spawn = (executable, args, options) => {
    captured = { executable, args, options }; const child = new EventEmitter(); child.stdout = new PassThrough(); child.kill = () => { killed = true; queueMicrotask(() => child.emit("close", 1)); };
    queueMicrotask(() => write(child)); return child;
  };
  return { executable: "fixture-ffmpeg", spawn, get captured() { return captured; }, get killed() { return killed; } };
}
test("desktop sample decoding preserves stereo phase, handles split PCM frames and returns a portable profile", async () => {
  const bytes = pcm(), process = decoder(child => { child.stdout.write(bytes.subarray(0, 7)); child.stdout.write(bytes.subarray(7, 111)); child.stdout.write(bytes.subarray(111)); child.stdout.end(); child.emit("close", 0); });
  const result = await measureRecordingNoise("https://media.example/audio", ["X-Test: allowed"], 2.1, 2.2, undefined, process);
  expect(result.level).toBeCloseTo(20 * Math.log10(.08 / Math.sqrt(2)), 3); expect(validNoiseProfile(result.profile)).toBe(true);
  expect(process.captured.args).toContain("f32le"); expect(process.captured.args).toContain("X-Test: allowed\r\n"); expect(process.captured.options.windowsHide).toBe(true);
});
test("cancellation and invalid decoded samples never return a stale profile", async () => {
  const abort = new AbortController(), process = decoder(child => { child.stdout.write(pcm().subarray(0, 80)); abort.abort(); });
  await expect(measureRecordingNoise("fixture.wav", [], 0, .1, abort.signal, process)).rejects.toThrow("cancelled"); expect(process.killed).toBe(true);
  const invalid = decoder(child => { const bytes = pcm(); bytes.writeFloatLE(NaN, 8); child.stdout.write(bytes); });
  await expect(measureRecordingNoise("fixture.wav", [], 0, .1, undefined, invalid)).rejects.toThrow("invalid audio");
});
test("sample bounds and missing decoder fail before reading or changing playback", () => {
  expect(() => measureRecordingNoise("fixture.wav", [], 0, 31, undefined, { executable: "fixture", spawn: () => { throw new Error("must not start"); } })).toThrow("0.1 and 30");
  expect(() => measureRecordingNoise("fixture.wav", [], 0, .1, undefined, { executable: "" })).toThrow("ffmpeg");
});

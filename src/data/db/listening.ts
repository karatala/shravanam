import { maxMediaDuration } from "../model";

/** One byte of `heat` counts how often 15 seconds of the recording were heard. */
export const heatSeconds = 15;
const sleepStep = 10, sleepLimit = 5;

/** Adds one heard span. A 15 second part counts when at least half of it was heard. */
export function addHeat(heat: Uint8Array, from: number, to: number): Uint8Array {
  const start = Math.max(0, from), end = Math.min(maxMediaDuration, to);
  const first = Math.round(start / heatSeconds), last = Math.round(end / heatSeconds);
  if (!(last > first)) return heat;
  const result = new Uint8Array(Math.max(heat.length, last));
  result.set(heat);
  for (let idx = first; idx < last; idx++) result[idx] = Math.min(255, result[idx] + 1);
  return result;
}
/** Joins the counts of two devices: the larger count of each part. */
export function mergeHeat(left: Uint8Array, right: Uint8Array): Uint8Array {
  const result = new Uint8Array(Math.max(left.length, right.length));
  for (let idx = 0; idx < result.length; idx++) result[idx] = Math.max(left[idx] ?? 0, right[idx] ?? 0);
  return result;
}

/** Keeps the last five sleep places in 10 second steps, two bytes each with the high byte first. The newest place is at the end. */
export function encodeSleeps(seconds: number[]): Uint8Array {
  const steps = seconds.map(value => Math.max(0, Math.min(65535, Math.round(value / sleepStep))));
  const kept = steps.filter((step, idx) => steps.lastIndexOf(step) === idx).slice(-sleepLimit);
  return Uint8Array.from(kept.flatMap(step => [step >> 8, step & 255]));
}
export function decodeSleeps(sleeps: Uint8Array): number[] {
  return Array.from({ length: Math.floor(sleeps.length / 2) }, (_, idx) => (sleeps[idx * 2] * 256 + sleeps[idx * 2 + 1]) * sleepStep);
}
export const addSleep = (sleeps: Uint8Array, seconds: number) => encodeSleeps([...decodeSleeps(sleeps), seconds]);
/** The places have no dates, so the join keeps the five that are farthest in the recording. Each device then gets the same result. */
export const mergeSleeps = (left: Uint8Array, right: Uint8Array) => encodeSleeps([...decodeSleeps(left), ...decodeSleeps(right)].sort((first, second) => first - second));

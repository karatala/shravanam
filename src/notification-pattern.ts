import type { NotificationEvent, NotificationSound } from "./notifications";

export type NotificationStep = { soundId: NotificationSound; seconds: number; frequency: number; gapSeconds: number };
export type NotificationPattern = { steps: NotificationStep[]; repeats: number };
export const notificationPatternLimits = { steps: 16, repeats: 16, seconds: 30, rate: 8000 };

export function notificationPatternSeconds(pattern: NotificationPattern) {
  return pattern.steps.reduce((seconds, step) => seconds + step.seconds + step.gapSeconds, 0) * pattern.repeats - (pattern.steps[pattern.steps.length - 1]?.gapSeconds ?? 0);
}

export function validNotificationPattern(value: unknown): value is NotificationPattern {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const pattern = value as NotificationPattern;
  const finite = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
  return Number.isInteger(pattern.repeats) && finite(pattern.repeats, 1, notificationPatternLimits.repeats) && Array.isArray(pattern.steps) && pattern.steps.length > 0 && pattern.steps.length <= notificationPatternLimits.steps && pattern.steps.every(step => step && ["brown", "white", "tone"].includes(step.soundId) && finite(step.seconds, 0.02, 30) && finite(step.frequency, 20, 3000) && finite(step.gapSeconds, 0, 5)) && notificationPatternSeconds(pattern) <= notificationPatternLimits.seconds + 0.000001;
}

export function defaultNotificationPattern(event: NotificationEvent, soundId: NotificationSound, signalSeconds = 5): NotificationPattern {
  return { steps: [{ soundId, seconds: event === "reset" ? 0.12 : event === "signal" ? signalSeconds : 0.2, frequency: 440, gapSeconds: event === "reset" ? 0.12 : 0 }], repeats: event === "reset" ? 2 : 1 };
}

// The interface, Bun host and service interpreter share the exact PCM waveform.
export function notificationPatternSamples(pattern: NotificationPattern, gain = 1, maximumSeconds = notificationPatternLimits.seconds) {
  if (!validNotificationPattern(pattern)) throw new Error("Invalid notification pattern");
  const rate = notificationPatternLimits.rate;
  const count = Math.max(1, Math.round(Math.min(notificationPatternSeconds(pattern), maximumSeconds, notificationPatternLimits.seconds) * rate));
  const samples = new Int16Array(count);
  const amplitude = Math.max(0, Math.min(1, gain));
  let offset = 0;
  for (let repeat = 0; repeat < pattern.repeats && offset < count; repeat++) for (const step of pattern.steps) {
    const length = Math.round(step.seconds * rate);
    const fade = Math.min(length / 2, rate * 0.02);
    let seed = 1, level = 0;
    for (let idx = 0; idx < length && offset + idx < count; idx++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 2147483648 - 1;
      level = (level + 0.02 * white) / 1.02;
      const value = step.soundId === "tone" ? Math.sin(idx * 2 * Math.PI * step.frequency / rate) * 0.28 : step.soundId === "white" ? white * 0.25 : level * 3.5;
      const envelope = Math.max(0, Math.min(1, idx / fade, (length - 1 - idx) / fade));
      samples[offset + idx] = Math.round(Math.max(-1, Math.min(1, value)) * amplitude * envelope * 32767);
    }
    offset += length + Math.round(step.gapSeconds * rate);
  }
  return samples;
}

export function notificationPatternPcmBase64(pattern: NotificationPattern, maximumSeconds = notificationPatternLimits.seconds) {
  const samples = notificationPatternSamples(pattern, 1, maximumSeconds);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const bytes = new Uint8Array(samples.length * 2);
  for (let idx = 0; idx < samples.length; idx++) { bytes[idx * 2] = samples[idx] & 255; bytes[idx * 2 + 1] = (samples[idx] >> 8) & 255; }
  let result = "";
  for (let idx = 0; idx < bytes.length; idx += 3) {
    const first = bytes[idx], second = bytes[idx + 1] ?? 0, third = bytes[idx + 2] ?? 0;
    result += alphabet[first >> 2] + alphabet[(first & 3) << 4 | second >> 4] + (idx + 1 < bytes.length ? alphabet[(second & 15) << 2 | third >> 6] : "=") + (idx + 2 < bytes.length ? alphabet[third & 63] : "=");
  }
  return result;
}

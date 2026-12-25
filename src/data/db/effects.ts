import { defaultAudioEffects, validAudioEffects, type AudioEffectsSettings } from "../../audio-effects";
import type { NoiseProfile } from "../../spectral-denoise";
import { canonical, DataError } from "../model";
import { effectFlags, effectTypes } from "./schema";

export type EffectRow = { type: number; flags: number; params: string; data: Uint8Array | null };

const numbers = (values: Record<string, number>) => Object.keys(values).map(key => `${key}=${values[key]}`).join(" ");
/** Reads `key=number` pairs. The caller takes only the keys that it knows. */
function readNumbers(params: string): Record<string, number> {
  const pairs = params.split(" ").map(part => part.split("=")).filter(([key, value]) => key && value && Number.isFinite(Number(value)));
  return Object.fromEntries(pairs.map(([key, value]) => [key, Number(value)]));
}

/** One byte for each frequency: 0 is silence, 1 to 255 are -127 to 0 dB in steps of 0.5 dB. */
const encodePower = (power: number[]) => new Uint8Array(power.map(value => value <= 0 ? 0 : Math.max(1, Math.min(255, Math.round(255 + 20 * Math.log10(value))))));
const decodePower = (data: Uint8Array) => Array.from(data, value => value === 0 ? 0 : Math.pow(10, (value - 255) / 20));

/** Rows of an effect chain. An effect that is off and has the default values gets no row. */
export function effectRows(settings: AudioEffectsSettings): EffectRow[] {
  const { equalizer, compressor, limiter, noise } = settings;
  const rows: EffectRow[] = [];
  const add = (type: number, enabled: boolean, values: Record<string, number>, data: Uint8Array | null = null) => rows.push({ type, flags: enabled ? effectFlags.enabled : 0, params: numbers(values), data });
  const changed = (key: "equalizer" | "compressor" | "limiter" | "noise") => canonical(settings[key]) !== canonical(defaultAudioEffects[key]);
  if (settings.tapeRate !== defaultAudioEffects.tapeRate) add(effectTypes.tape, true, { rate: settings.tapeRate });
  if (changed("equalizer")) add(effectTypes.equalizer, equalizer.enabled, { low: equalizer.low, mid: equalizer.mid, high: equalizer.high });
  if (changed("compressor")) add(effectTypes.compressor, compressor.enabled, { thr: compressor.thresholdDb, ratio: compressor.ratio, att: compressor.attackMs, rel: compressor.releaseMs });
  if (changed("limiter")) add(effectTypes.limiter, limiter.enabled, { ceil: limiter.ceilingDb });
  if (changed("noise")) add(effectTypes.denoise, noise.enabled, { floor: noise.floorDb, reduce: noise.reductionDb, from: noise.sampleStart, to: noise.sampleEnd, ...(noise.profile ? { hz: noise.profile.sampleRate, level: noise.profile.levelDb } : {}) }, noise.profile ? encodePower(noise.profile.power) : null);
  return rows;
}

/** Settings of the present audio engine from the rows of a chain. An unknown effect type is skipped. */
export function effectSettings(rows: EffectRow[]): AudioEffectsSettings {
  const settings = structuredClone(defaultAudioEffects);
  for (const row of rows) {
    const enabled = (row.flags & effectFlags.enabled) !== 0, values = readNumbers(row.params);
    if (row.type === effectTypes.tape) settings.tapeRate = enabled ? values.rate ?? settings.tapeRate : settings.tapeRate;
    else if (row.type === effectTypes.equalizer) settings.equalizer = { enabled, low: values.low ?? 0, mid: values.mid ?? 0, high: values.high ?? 0 };
    else if (row.type === effectTypes.compressor) { const base = settings.compressor; settings.compressor = { enabled, thresholdDb: values.thr ?? base.thresholdDb, ratio: values.ratio ?? base.ratio, attackMs: values.att ?? base.attackMs, releaseMs: values.rel ?? base.releaseMs }; }
    else if (row.type === effectTypes.limiter) settings.limiter = { enabled, ceilingDb: values.ceil ?? settings.limiter.ceilingDb };
    else if (row.type === effectTypes.denoise) {
      const base = settings.noise;
      const profile: NoiseProfile | null = row.data && values.hz !== undefined && values.level !== undefined ? { version: 1, sampleRate: values.hz, fftSize: 512, levelDb: values.level, power: decodePower(row.data) } : null;
      settings.noise = { enabled, floorDb: values.floor ?? base.floorDb, reductionDb: values.reduce ?? base.reductionDb, sampleStart: values.from ?? base.sampleStart, sampleEnd: values.to ?? base.sampleEnd, ...(profile ? { profile } : {}) };
    }
  }
  if (!validAudioEffects(settings)) throw new DataError("format");
  return settings;
}

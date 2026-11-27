export type AudioEffectsSettings = {
  tapeRate: number;
  equalizer: { enabled: boolean; low: number; mid: number; high: number };
  compressor: { enabled: boolean; thresholdDb: number; ratio: number; attackMs: number; releaseMs: number };
  limiter: { enabled: boolean; ceilingDb: number };
  noise: { enabled: boolean; floorDb: number; reductionDb: number; sampleStart: number; sampleEnd: number };
};
export const defaultAudioEffects: AudioEffectsSettings = { tapeRate: 100, equalizer: { enabled: false, low: 0, mid: 0, high: 0 }, compressor: { enabled: false, thresholdDb: -24, ratio: 3, attackMs: 10, releaseMs: 180 }, limiter: { enabled: false, ceilingDb: -1 }, noise: { enabled: false, floorDb: -50, reductionDb: 18, sampleStart: 0, sampleEnd: 1 } };
const finite = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
const keys = (value: unknown, fields: string) => !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).sort().join(" ") === fields.split(" ").sort().join(" ");
export function validAudioEffects(input: unknown): input is AudioEffectsSettings {
  if (!keys(input, "tapeRate equalizer compressor limiter noise")) return false;
  const settings = input as AudioEffectsSettings;
  return Number.isInteger(settings.tapeRate) && finite(settings.tapeRate, 80, 120) && keys(settings.equalizer, "enabled low mid high") && typeof settings.equalizer.enabled === "boolean" && [settings.equalizer.low, settings.equalizer.mid, settings.equalizer.high].every(value => finite(value, -12, 12)) && keys(settings.compressor, "enabled thresholdDb ratio attackMs releaseMs") && typeof settings.compressor.enabled === "boolean" && finite(settings.compressor.thresholdDb, -60, 0) && finite(settings.compressor.ratio, 1, 20) && finite(settings.compressor.attackMs, 1, 100) && finite(settings.compressor.releaseMs, 20, 2000) && keys(settings.limiter, "enabled ceilingDb") && typeof settings.limiter.enabled === "boolean" && finite(settings.limiter.ceilingDb, -20, 0) && keys(settings.noise, "enabled floorDb reductionDb sampleStart sampleEnd") && typeof settings.noise.enabled === "boolean" && finite(settings.noise.floorDb, -90, -10) && finite(settings.noise.reductionDb, 0, 40) && finite(settings.noise.sampleStart, 0, 10000000) && finite(settings.noise.sampleEnd, 0.1, 10000030) && settings.noise.sampleEnd - settings.noise.sampleStart >= 0.099 && settings.noise.sampleEnd - settings.noise.sampleStart <= 30;
}
export const hasAudioEffects = (settings: AudioEffectsSettings) => settings.equalizer.enabled || settings.compressor.enabled || settings.limiter.enabled || settings.noise.enabled;
export function recordingAudioEffects(records: { kind: string; value: unknown }[], mediaId: string | null): AudioEffectsSettings | undefined {
  const record = records.find(record => record.kind === "audio-effects" && (record.value as { mediaId: string }).mediaId === mediaId);
  return record ? (record.value as { settings: AudioEffectsSettings }).settings : undefined;
}
export type CompiledAudioEffects = { filters: number[][]; compressor: boolean; thresholdDb: number; ratio: number; attack: number; release: number; ceiling: number; noise: boolean; noiseThreshold: number; noiseGain: number; smoothing: number };
export function compileAudioEffects(settings: AudioEffectsSettings, sampleRate: number): CompiledAudioEffects {
  if (!validAudioEffects(settings) || !finite(sampleRate, 8000, 384000)) throw new Error("Invalid audio effects");
  const filters = settings.equalizer.enabled ? [125, 1000, 8000].map((frequency, idx) => {
    const gain = [settings.equalizer.low, settings.equalizer.mid, settings.equalizer.high][idx], amplitude = Math.pow(10, gain / 40), omega = 2 * Math.PI * Math.min(frequency, sampleRate * 0.45) / sampleRate, alpha = Math.sin(omega) / 1.4, denominator = 1 + alpha / amplitude;
    return [(1 + alpha * amplitude) / denominator, -2 * Math.cos(omega) / denominator, (1 - alpha * amplitude) / denominator, -2 * Math.cos(omega) / denominator, (1 - alpha / amplitude) / denominator];
  }) : [];
  return { filters, compressor: settings.compressor.enabled, thresholdDb: settings.compressor.thresholdDb, ratio: settings.compressor.ratio, attack: Math.exp(-1 / (settings.compressor.attackMs * sampleRate / 1000)), release: Math.exp(-1 / (settings.compressor.releaseMs * sampleRate / 1000)), ceiling: settings.limiter.enabled ? Math.pow(10, settings.limiter.ceilingDb / 20) : 1, noise: settings.noise.enabled, noiseThreshold: Math.pow(10, (settings.noise.floorDb + 6) / 20), noiseGain: Math.pow(10, -settings.noise.reductionDb / 20), smoothing: Math.exp(-1 / (sampleRate * 0.02)) };
}
// Same frame processor runs in the browser worklet. Native PCM adapters consume compileAudioEffects coefficients.
export class PcmAudioEffects {
  config: CompiledAudioEffects;
  histories: number[][][] = [];
  envelope = 0;
  gain = 1;
  learningSamples = 0;
  learningEnergy = 0;
  learnedDb: number | null = null;
  constructor(config: CompiledAudioEffects) { this.config = config; }
  learn(samples: number) { this.learningSamples = samples; this.learningEnergy = 0; this.learnedDb = null; }
  process(channels: Float32Array[]) {
    const frameCount = channels[0]?.length ?? 0;
    for (let frame = 0; frame < frameCount; frame++) {
      let peak = 0, energy = 0;
      for (let channel = 0; channel < channels.length; channel++) { const sample = channels[channel][frame]; peak = Math.max(peak, Math.abs(sample)); energy += sample * sample; }
      if (this.learningSamples > 0) {
        this.learningEnergy += energy / channels.length;
        this.learningSamples--;
        if (!this.learningSamples) this.learnedDb = 10 * Math.log10(Math.max(this.learningEnergy / (this.learnCount || 1), 1e-9));
      }
      const envelopeFactor = peak > this.envelope ? this.config.attack : this.config.release;
      this.envelope = envelopeFactor * this.envelope + (1 - envelopeFactor) * peak;
      const level = 20 * Math.log10(Math.max(this.envelope, 1e-9));
      let target = this.config.compressor && level > this.config.thresholdDb ? Math.pow(10, ((this.config.thresholdDb + (level - this.config.thresholdDb) / this.config.ratio) - level) / 20) : 1;
      if (this.config.noise && this.envelope < this.config.noiseThreshold) target *= this.config.noiseGain;
      this.gain = this.config.smoothing * this.gain + (1 - this.config.smoothing) * target;
      for (let channel = 0; channel < channels.length; channel++) {
        this.histories[channel] ??= [];
        let sample = channels[channel][frame];
        for (let idx = 0; idx < this.config.filters.length; idx++) {
          const coefficients = this.config.filters[idx], history = this.histories[channel][idx] ??= [0, 0];
          const output = coefficients[0] * sample + history[0];
          history[0] = coefficients[1] * sample - coefficients[3] * output + history[1]; history[1] = coefficients[2] * sample - coefficients[4] * output; sample = output;
        }
        channels[channel][frame] = Math.max(-this.config.ceiling, Math.min(this.config.ceiling, sample * this.gain));
      }
    }
  }
  learnCount = 0;
  startLearning(samples: number) { this.learnCount = samples; this.learn(samples); }
}
export function mpvAudioEffectsFilter(settings: AudioEffectsSettings) {
  const filters: string[] = [];
  if (settings.noise.enabled) filters.push(`agate=threshold=${Math.pow(10, (settings.noise.floorDb + 6) / 20)}:ratio=20:range=${Math.pow(10, -settings.noise.reductionDb / 20)}:attack=10:release=180`);
  if (settings.equalizer.enabled) for (const [idx, frequency] of [125, 1000, 8000].entries()) filters.push(`equalizer=f=${frequency}:t=q:w=0.7:g=${[settings.equalizer.low, settings.equalizer.mid, settings.equalizer.high][idx]}`);
  if (settings.compressor.enabled) filters.push(`acompressor=threshold=${Math.pow(10, settings.compressor.thresholdDb / 20)}:ratio=${settings.compressor.ratio}:attack=${settings.compressor.attackMs}:release=${settings.compressor.releaseMs}:makeup=1`);
  if (settings.limiter.enabled) filters.push(`alimiter=limit=${Math.pow(10, settings.limiter.ceilingDb / 20)}:level=false`);
  return filters.length ? `@shravanam-effects:lavfi=[${filters.join(",")}]` : "";
}

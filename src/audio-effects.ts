export type AudioEffectsSettings = {
  tapeRate: number;
  equalizer: { enabled: boolean; low: number; mid: number; high: number };
  compressor: { enabled: boolean; thresholdDb: number; ratio: number; attackMs: number; releaseMs: number };
  limiter: { enabled: boolean; ceilingDb: number };
  noise: { enabled: boolean; floorDb: number; reductionDb: number; sampleStart: number; sampleEnd: number; profile?: NoiseProfile };
};
export const defaultAudioEffects: AudioEffectsSettings = { tapeRate: 100, equalizer: { enabled: false, low: 0, mid: 0, high: 0 }, compressor: { enabled: false, thresholdDb: -24, ratio: 3, attackMs: 10, releaseMs: 180 }, limiter: { enabled: false, ceilingDb: -1 }, noise: { enabled: false, floorDb: -50, reductionDb: 18, sampleStart: 0, sampleEnd: 1 } };
const finite = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
const keys = (value: unknown, fields: string) => !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).sort().join(" ") === fields.split(" ").sort().join(" ");
export function validAudioEffects(input: unknown): input is AudioEffectsSettings {
  if (!keys(input, "tapeRate equalizer compressor limiter noise")) return false;
  const settings = input as AudioEffectsSettings;
  return Number.isInteger(settings.tapeRate) && finite(settings.tapeRate, 80, 120) && keys(settings.equalizer, "enabled low mid high") && typeof settings.equalizer.enabled === "boolean" && [settings.equalizer.low, settings.equalizer.mid, settings.equalizer.high].every(value => finite(value, -12, 12)) && keys(settings.compressor, "enabled thresholdDb ratio attackMs releaseMs") && typeof settings.compressor.enabled === "boolean" && finite(settings.compressor.thresholdDb, -60, 0) && finite(settings.compressor.ratio, 1, 20) && finite(settings.compressor.attackMs, 1, 100) && finite(settings.compressor.releaseMs, 20, 2000) && keys(settings.limiter, "enabled ceilingDb") && typeof settings.limiter.enabled === "boolean" && finite(settings.limiter.ceilingDb, -20, 0) && keys(settings.noise, "enabled floorDb reductionDb sampleStart sampleEnd" + (settings.noise && "profile" in settings.noise ? " profile" : "")) && (!("profile" in settings.noise) || validNoiseProfile(settings.noise.profile)) && typeof settings.noise.enabled === "boolean" && finite(settings.noise.floorDb, -90, -10) && finite(settings.noise.reductionDb, 0, 40) && finite(settings.noise.sampleStart, 0, 10000000) && finite(settings.noise.sampleEnd, 0.1, 10000030) && settings.noise.sampleEnd - settings.noise.sampleStart >= 0.099 && settings.noise.sampleEnd - settings.noise.sampleStart <= 30;
}
export const hasAudioEffects = (settings: AudioEffectsSettings) => settings.equalizer.enabled || settings.compressor.enabled || settings.limiter.enabled || settings.noise.enabled;
export function recordingAudioEffects(records: { kind: string; value: unknown }[], mediaId: string | null): AudioEffectsSettings | undefined {
  const record = records.find(record => record.kind === "audio-effects" && (record.value as { mediaId: string }).mediaId === mediaId);
  return record ? (record.value as { settings: AudioEffectsSettings }).settings : undefined;
}
export type CompiledAudioEffects = { filters: number[][]; compressor: boolean; thresholdDb: number; ratio: number; attack: number; release: number; ceiling: number; noise: boolean; noiseThreshold: number; noiseGain: number; smoothing: number; denoise: SpectralConfig };
export function compileAudioEffects(settings: AudioEffectsSettings, sampleRate: number): CompiledAudioEffects {
  if (!validAudioEffects(settings) || !finite(sampleRate, 8000, 384000)) throw new Error("Invalid audio effects");
  const filters = settings.equalizer.enabled ? [125, 1000, 8000].map((frequency, idx) => {
    const gain = [settings.equalizer.low, settings.equalizer.mid, settings.equalizer.high][idx], amplitude = Math.pow(10, gain / 40), omega = 2 * Math.PI * Math.min(frequency, sampleRate * 0.45) / sampleRate, alpha = Math.sin(omega) / 1.4, denominator = 1 + alpha / amplitude;
    return [(1 + alpha * amplitude) / denominator, -2 * Math.cos(omega) / denominator, (1 - alpha * amplitude) / denominator, -2 * Math.cos(omega) / denominator, (1 - alpha / amplitude) / denominator];
  }) : [];
  return { filters, compressor: settings.compressor.enabled, thresholdDb: settings.compressor.thresholdDb, ratio: settings.compressor.ratio, attack: Math.exp(-1 / (settings.compressor.attackMs * sampleRate / 1000)), release: Math.exp(-1 / (settings.compressor.releaseMs * sampleRate / 1000)), ceiling: settings.limiter.enabled ? Math.pow(10, settings.limiter.ceilingDb / 20) : 1, noise: settings.noise.enabled, noiseThreshold: Math.pow(10, (settings.noise.floorDb + 6) / 20), noiseGain: Math.pow(10, -settings.noise.reductionDb / 20), smoothing: Math.exp(-1 / (sampleRate * 0.02)), denoise: spectralConfig(settings.noise.enabled, sampleRate, settings.noise.floorDb, settings.noise.reductionDb, settings.noise.profile) };
}
// Same frame processor runs in the browser worklet. Native PCM adapters consume compileAudioEffects coefficients.
export class PcmAudioEffects {
  static Spectral: typeof SpectralDenoiser;
  config: CompiledAudioEffects;
  spectral: SpectralDenoiser;
  histories: number[][][] = [];
  envelope = 0;
  gain = 1;
  get learningSamples() { return this.spectral.learningRemaining; }
  set learningSamples(samples: number) { if (!samples) this.spectral.cancelLearning(); else this.spectral.startLearning(samples); }
  get learnedDb() { return this.spectral.learnedDb; }
  set learnedDb(value: number | null) { this.spectral.learnedDb = value; }
  get learnedProfile() { return this.spectral.learnedProfile; }
  constructor(config: CompiledAudioEffects) { this.config = config; this.spectral = new (this.constructor as typeof PcmAudioEffects).Spectral(config.denoise); }
  process(channels: Float32Array[], draining = false) {
    const frameCount = channels[0]?.length ?? 0;
    const samples = channels.map(() => 0);
    for (let frame = 0; frame < frameCount; frame++) {
      for (let channel = 0; channel < channels.length; channel++) samples[channel] = channels[channel][frame];
      const denoised = this.spectral.processFrame(samples, draining);
      let peak = 0;
      for (const sample of denoised) peak = Math.max(peak, Math.abs(sample));
      const envelopeFactor = peak > this.envelope ? this.config.attack : this.config.release;
      this.envelope = envelopeFactor * this.envelope + (1 - envelopeFactor) * peak;
      const level = 20 * Math.log10(Math.max(this.envelope, 1e-9));
      let target = this.config.compressor && level > this.config.thresholdDb ? Math.pow(10, ((this.config.thresholdDb + (level - this.config.thresholdDb) / this.config.ratio) - level) / 20) : 1;
      this.gain = this.config.smoothing * this.gain + (1 - this.config.smoothing) * target;
      for (let channel = 0; channel < channels.length; channel++) {
        this.histories[channel] ??= [];
        let sample = denoised[channel];
        for (let idx = 0; idx < this.config.filters.length; idx++) {
          const coefficients = this.config.filters[idx], history = this.histories[channel][idx] ??= [0, 0];
          const output = coefficients[0] * sample + history[0];
          history[0] = coefficients[1] * sample - coefficients[3] * output + history[1]; history[1] = coefficients[2] * sample - coefficients[4] * output; sample = output;
        }
        channels[channel][frame] = Math.max(-this.config.ceiling, Math.min(this.config.ceiling, sample * this.gain));
      }
    }
  }
  startLearning(samples: number) { this.spectral.startLearning(samples); }
  flush() { const tail = Array.from({ length: this.spectral.input.length }, () => new Float32Array(this.spectral.tail)); this.process(tail, true); return tail; }
}
PcmAudioEffects.Spectral = SpectralDenoiser;
/** The effects as a chain of ffmpeg filters, without the tape correction; empty when all effects are off. mpv and the clip export use it. */
export function audioEffectsFilters(settings: AudioEffectsSettings) {
  const filters: string[] = [];
  if (settings.noise.enabled && settings.noise.reductionDb > 0) {
    const profile = settings.noise.profile;
    let custom = "";
    if (profile) {
      const centers = [80, 120, 180, 270, 410, 620, 930, 1400, 2100, 3150, 4700, 7100, 10700, 16000, 24000];
      const bands = centers.map(center => {
        const lower = Math.max(0, Math.floor(center / 1.224745 * 512 / profile.sampleRate)), upper = Math.min(256, Math.ceil(center * 1.224745 * 512 / profile.sampleRate));
        const power = lower <= upper ? profile.power.slice(lower, upper + 1).reduce((sum, value) => sum + value, 0) / (upper - lower + 1) : Math.pow(10, profile.levelDb / 10) / 1024;
        return 10 * Math.log10(Math.max(1e-12, power));
      });
      const mean = bands.reduce((sum, value) => sum + value, 0) / bands.length;
      custom = `:nt=c:bn=${bands.map(value => Math.max(-24, Math.min(24, value - mean)).toFixed(3)).join("|")}`;
    }
    filters.push(`afftdn=nr=${Math.max(0.01, settings.noise.reductionDb)}:nf=${Math.max(-80, Math.min(-20, settings.noise.floorDb))}:tn=0:nl=average:gs=3${custom}`);
  }
  if (settings.equalizer.enabled) for (const [idx, frequency] of [125, 1000, 8000].entries()) filters.push(`equalizer=f=${frequency}:t=q:w=0.7:g=${[settings.equalizer.low, settings.equalizer.mid, settings.equalizer.high][idx]}`);
  if (settings.compressor.enabled) filters.push(`acompressor=threshold=${Math.pow(10, settings.compressor.thresholdDb / 20)}:ratio=${settings.compressor.ratio}:attack=${settings.compressor.attackMs}:release=${settings.compressor.releaseMs}:makeup=1`);
  if (settings.limiter.enabled) filters.push(`alimiter=limit=${Math.pow(10, settings.limiter.ceilingDb / 20)}:level=false`);
  return filters.join(",");
}
export function mpvAudioEffectsFilter(settings: AudioEffectsSettings) {
  const filters = audioEffectsFilters(settings);
  return filters ? `@shravanam-effects:lavfi=[${filters}]` : "";
}
import { SpectralDenoiser, spectralConfig, validNoiseProfile, type NoiseProfile, type SpectralConfig } from "./spectral-denoise";
export { validNoiseProfile, type NoiseProfile } from "./spectral-denoise";

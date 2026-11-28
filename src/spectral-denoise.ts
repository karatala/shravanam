export type NoiseProfile = { version: 1; sampleRate: number; fftSize: 512; levelDb: number; power: number[] };
export type SpectralConfig = { enabled: boolean; sampleRate: number; size: number; hop: number; window: number[]; power: number[]; minimum: number; strength: number; temporal: number; averaging: number };
export const spectralSize = 512;
export function validNoiseProfile(value: unknown): value is NoiseProfile {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).sort().join(" ") !== "fftSize levelDb power sampleRate version") return false;
  const profile = value as NoiseProfile;
  return profile.version === 1 && profile.fftSize === 512 && Number.isInteger(profile.sampleRate) && profile.sampleRate >= 8000 && profile.sampleRate <= 384000 && Number.isFinite(profile.levelDb) && profile.levelDb >= -90 && profile.levelDb <= -10 && Array.isArray(profile.power) && profile.power.length === 257 && profile.power.every(power => Number.isFinite(power) && power >= 0 && power <= 1);
}
export function spectralConfig(enabled: boolean, sampleRate: number, floorDb: number, reductionDb: number, profile?: NoiseProfile): SpectralConfig {
  const flat = Math.pow(10, floorDb / 10) / (2 * spectralSize);
  const power = Array.from({ length: spectralSize / 2 + 1 }, (_, bin) => {
    if (!profile) return flat;
    const position = bin * sampleRate / profile.sampleRate;
    if (position > spectralSize / 2) return 0;
    const lower = Math.floor(position), fraction = position - lower;
    return ((profile.power[lower] ?? 0) * (1 - fraction) + (profile.power[Math.min(256, lower + 1)] ?? 0) * fraction) * sampleRate / profile.sampleRate * Math.pow(10, (floorDb - profile.levelDb) / 10);
  });
  return { enabled: enabled && reductionDb > 0, sampleRate, size: spectralSize, hop: spectralSize / 2, window: Array.from({ length: spectralSize }, (_, idx) => Math.sin(Math.PI * (idx + 0.5) / spectralSize)), power, minimum: Math.pow(10, -reductionDb / 20), strength: 1.25, temporal: 0.6, averaging: 0.7 };
}

// Self-contained so the exact class can be sent to an AudioWorklet without external imports.
// Sine analysis/synthesis windows have complementary squared halves. Output is delayed by size frames.
export class SpectralDenoiser {
  config: SpectralConfig;
  input: number[][] = []; output: number[][] = []; real: number[][] = []; imaginary: number[][] = [];
  measured: number[][] = []; measuredPosition = 0; measuredCount = 0; measuredFrames = 0;
  measuredPower: number[]; average: number[]; gains: number[]; scratch: number[]; result: number[] = [];
  position = 0; count = 0; tail = 0;
  learningRemaining = 0; learningTotal = 0; learningEnergy = 0;
  learnedDb: number | null = null; learnedProfile: NoiseProfile | null = null;
  constructor(config: SpectralConfig) {
    this.config = config;
    this.average = config.power.slice(); this.gains = config.power.map(() => 1); this.scratch = config.power.map(() => 0); this.measuredPower = config.power.map(() => 0);
  }
  static transform(real: number[], imaginary: number[], inverse = false) {
    const size = real.length;
    for (let idx = 1, reverse = 0; idx < size; idx++) {
      let bit = size >> 1;
      for (; reverse & bit; bit >>= 1) reverse ^= bit;
      reverse ^= bit;
      if (idx < reverse) { const saved = real[idx]; real[idx] = real[reverse]; real[reverse] = saved; const other = imaginary[idx]; imaginary[idx] = imaginary[reverse]; imaginary[reverse] = other; }
    }
    for (let length = 2; length <= size; length <<= 1) {
      const angle = (inverse ? 2 : -2) * Math.PI / length, stepReal = Math.cos(angle), stepImaginary = Math.sin(angle);
      for (let start = 0; start < size; start += length) {
        let rotationReal = 1, rotationImaginary = 0;
        for (let offset = 0; offset < length / 2; offset++) {
          const first = start + offset, second = first + length / 2;
          const rotatedReal = real[second] * rotationReal - imaginary[second] * rotationImaginary, rotatedImaginary = real[second] * rotationImaginary + imaginary[second] * rotationReal;
          real[second] = real[first] - rotatedReal; imaginary[second] = imaginary[first] - rotatedImaginary; real[first] += rotatedReal; imaginary[first] += rotatedImaginary;
          const nextReal = rotationReal * stepReal - rotationImaginary * stepImaginary; rotationImaginary = rotationReal * stepImaginary + rotationImaginary * stepReal; rotationReal = nextReal;
        }
      }
    }
    if (inverse) for (let idx = 0; idx < size; idx++) { real[idx] /= size; imaginary[idx] /= size; }
  }
  startLearning(samples: number) {
    this.learningTotal = this.learningRemaining = Math.max(1, Math.min(Math.round(samples), this.config.sampleRate * 30));
    this.learningEnergy = 0; this.measuredPosition = 0; this.measuredCount = 0; this.measuredFrames = 0; this.measuredPower.fill(0); for (const channel of this.measured) channel.fill(0);
    this.learnedDb = null; this.learnedProfile = null;
  }
  cancelLearning() { this.learningRemaining = 0; this.learnedDb = null; this.learnedProfile = null; }
  private allocate(channels: number) {
    if (this.input.length === channels) return;
    const size = this.config.size;
    this.input = Array.from({ length: channels }, () => Array(size).fill(0)); this.output = this.input.map(channel => channel.slice()); this.real = this.input.map(channel => channel.slice()); this.imaginary = this.input.map(channel => channel.slice()); this.measured = this.input.map(channel => channel.slice()); this.result = Array(channels).fill(0);
    this.position = 0; this.count = 0; this.tail = 0;
  }
  private analyse(buffers: number[][], position: number) {
    const size = this.config.size;
    for (let channel = 0; channel < buffers.length; channel++) {
      const real = this.real[channel], imaginary = this.imaginary[channel];
      for (let idx = 0; idx < size; idx++) { real[idx] = buffers[channel][(position + idx) % size] * this.config.window[idx]; imaginary[idx] = 0; }
      (this.constructor as typeof SpectralDenoiser).transform(real, imaginary);
    }
  }
  private measure(samples: number[]) {
    if (!this.learningRemaining) return;
    let energy = 0;
    for (let channel = 0; channel < samples.length; channel++) { this.measured[channel][this.measuredPosition] = samples[channel]; energy += samples[channel] * samples[channel]; }
    this.learningEnergy += energy / samples.length; this.measuredPosition = (this.measuredPosition + 1) % this.config.size; this.measuredCount++;
    if (this.measuredCount >= this.config.size && this.measuredCount % this.config.hop === 0) {
      this.analyse(this.measured, this.measuredPosition); this.measuredFrames++;
      for (let bin = 0; bin < this.measuredPower.length; bin++) for (let channel = 0; channel < samples.length; channel++) this.measuredPower[bin] += (this.real[channel][bin] ** 2 + this.imaginary[channel][bin] ** 2) / (samples.length * this.config.size ** 2);
    }
    if (--this.learningRemaining === 0) {
      this.learnedDb = Math.max(-90, Math.min(-10, 10 * Math.log10(Math.max(1e-9, this.learningEnergy / this.learningTotal))));
      if (this.measuredFrames) this.learnedProfile = { version: 1, sampleRate: this.config.sampleRate, fftSize: 512, levelDb: this.learnedDb, power: this.measuredPower.map(value => Math.max(0, Math.min(1, value / this.measuredFrames))) };
    }
  }
  processFrame(samples: number[], draining = false): number[] {
    this.allocate(samples.length);
    if (!draining) this.measure(samples);
    if (!this.config.enabled) return samples;
    const size = this.config.size;
    for (let channel = 0; channel < samples.length; channel++) { this.input[channel][this.position] = samples[channel]; this.result[channel] = this.output[channel][this.position]; this.output[channel][this.position] = 0; }
    this.position = (this.position + 1) % size; this.count++;
    if (!draining) this.tail = size; else this.tail = Math.max(0, this.tail - 1);
    if (this.count % this.config.hop === 0) {
      this.analyse(this.input, this.position);
      for (let bin = 0; bin < this.average.length; bin++) {
        let power = 0;
        for (let channel = 0; channel < samples.length; channel++) power += (this.real[channel][bin] ** 2 + this.imaginary[channel][bin] ** 2) / (samples.length * size ** 2);
        this.average[bin] = this.config.averaging * this.average[bin] + (1 - this.config.averaging) * power;
        const target = Math.max(this.config.minimum, Math.sqrt(Math.max(0, 1 - this.config.strength * this.config.power[bin] / Math.max(1e-20, this.average[bin]))));
        this.scratch[bin] = this.config.temporal * this.gains[bin] + (1 - this.config.temporal) * target;
      }
      for (let bin = 0; bin < this.gains.length; bin++) this.gains[bin] = (this.scratch[Math.max(0, bin - 1)] + 2 * this.scratch[bin] + this.scratch[Math.min(this.gains.length - 1, bin + 1)]) / 4;
      for (let channel = 0; channel < samples.length; channel++) {
        const real = this.real[channel], imaginary = this.imaginary[channel];
        for (let bin = 0; bin < size; bin++) { const gain = this.gains[Math.min(bin, size - bin)]; real[bin] *= gain; imaginary[bin] *= gain; }
        (this.constructor as typeof SpectralDenoiser).transform(real, imaginary, true);
        for (let idx = 0; idx < size; idx++) this.output[channel][(this.position + idx) % size] += real[idx] * this.config.window[idx];
      }
    }
    return this.result;
  }
}

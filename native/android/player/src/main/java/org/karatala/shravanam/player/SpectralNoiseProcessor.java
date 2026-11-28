package org.karatala.shravanam.player;

import org.json.JSONArray;
import org.json.JSONObject;

/** Fast PCM FFT transport. All window, profile and gain policy values come from shared TypeScript. */
final class SpectralNoiseProcessor {
    final boolean enabled;
    final int size, hop, sampleRate;
    final double[] window, power, average, gains, scratch, measuredPower;
    final double minimum, strength, temporal, averaging;
    private double[][] input, output, real, imaginary, measured;
    private double[] result;
    private int position, count, measuredPosition, measuredCount, measuredFrames, learningTotal, learningRemaining;
    int tail;
    private double learningEnergy;
    Double learnedDb;
    private double[] learnedPower;
    SpectralNoiseProcessor(JSONObject config, int channels) throws Exception {
        this.enabled = config.getBoolean("enabled"); this.size = config.getInt("size"); this.hop = config.getInt("hop"); this.sampleRate = config.getInt("sampleRate");
        this.window = this.array(config.getJSONArray("window")); this.power = this.array(config.getJSONArray("power")); this.average = this.power.clone(); this.gains = new double[this.power.length]; this.scratch = new double[this.power.length]; this.measuredPower = new double[this.power.length]; java.util.Arrays.fill(this.gains, 1);
        this.minimum = config.getDouble("minimum"); this.strength = config.getDouble("strength"); this.temporal = config.getDouble("temporal"); this.averaging = config.getDouble("averaging");
        this.input = new double[channels][this.size]; this.output = new double[channels][this.size]; this.real = new double[channels][this.size]; this.imaginary = new double[channels][this.size]; this.measured = new double[channels][this.size]; this.result = new double[channels];
    }
    private double[] array(JSONArray values) throws Exception { double[] result = new double[values.length()]; for (int idx = 0; idx < result.length; idx++) result[idx] = values.getDouble(idx); return result; }
    static void transform(double[] real, double[] imaginary, boolean inverse) {
        int size = real.length;
        for (int idx = 1, reverse = 0; idx < size; idx++) { int bit = size >> 1; for (; (reverse & bit) != 0; bit >>= 1) reverse ^= bit; reverse ^= bit; if (idx < reverse) { double saved = real[idx]; real[idx] = real[reverse]; real[reverse] = saved; saved = imaginary[idx]; imaginary[idx] = imaginary[reverse]; imaginary[reverse] = saved; } }
        for (int length = 2; length <= size; length <<= 1) {
            double angle = (inverse ? 2 : -2) * Math.PI / length, stepReal = Math.cos(angle), stepImaginary = Math.sin(angle);
            for (int start = 0; start < size; start += length) {
                double rotationReal = 1, rotationImaginary = 0;
                for (int offset = 0; offset < length / 2; offset++) {
                    int first = start + offset, second = first + length / 2;
                    double rotatedReal = real[second] * rotationReal - imaginary[second] * rotationImaginary, rotatedImaginary = real[second] * rotationImaginary + imaginary[second] * rotationReal;
                    real[second] = real[first] - rotatedReal; imaginary[second] = imaginary[first] - rotatedImaginary; real[first] += rotatedReal; imaginary[first] += rotatedImaginary;
                    double nextReal = rotationReal * stepReal - rotationImaginary * stepImaginary; rotationImaginary = rotationReal * stepImaginary + rotationImaginary * stepReal; rotationReal = nextReal;
                }
            }
        }
        if (inverse) for (int idx = 0; idx < size; idx++) { real[idx] /= size; imaginary[idx] /= size; }
    }
    void startLearning(int samples) { this.learningTotal = this.learningRemaining = samples; this.learningEnergy = 0; this.measuredPosition = this.measuredCount = this.measuredFrames = 0; java.util.Arrays.fill(this.measuredPower, 0); for (double[] channel : this.measured) java.util.Arrays.fill(channel, 0); this.learnedDb = null; this.learnedPower = null; }
    void cancelLearning() { this.learningRemaining = 0; this.learnedDb = null; this.learnedPower = null; }
    JSONObject learnedProfile() {
        if (this.learnedPower == null || this.learnedDb == null) return null;
        try { JSONArray values = new JSONArray(); for (double value : this.learnedPower) values.put(value); return new JSONObject().put("version", 1).put("sampleRate", this.sampleRate).put("fftSize", this.size).put("levelDb", this.learnedDb).put("power", values); }
        catch (Exception failure) { throw new IllegalStateException("Cannot publish the learned noise profile", failure); }
    }
    private void analyse(double[][] buffers, int position) {
        for (int channel = 0; channel < buffers.length; channel++) { for (int idx = 0; idx < this.size; idx++) { this.real[channel][idx] = buffers[channel][(position + idx) % this.size] * this.window[idx]; this.imaginary[channel][idx] = 0; } transform(this.real[channel], this.imaginary[channel], false); }
    }
    private void measure(double[] samples) {
        if (this.learningRemaining == 0) return;
        double energy = 0;
        for (int channel = 0; channel < samples.length; channel++) { this.measured[channel][this.measuredPosition] = samples[channel]; energy += samples[channel] * samples[channel]; }
        this.learningEnergy += energy / samples.length; this.measuredPosition = (this.measuredPosition + 1) % this.size; this.measuredCount++;
        if (this.measuredCount >= this.size && this.measuredCount % this.hop == 0) {
            this.analyse(this.measured, this.measuredPosition); this.measuredFrames++;
            for (int bin = 0; bin < this.measuredPower.length; bin++) for (int channel = 0; channel < samples.length; channel++) this.measuredPower[bin] += (this.real[channel][bin] * this.real[channel][bin] + this.imaginary[channel][bin] * this.imaginary[channel][bin]) / (samples.length * this.size * this.size);
        }
        if (--this.learningRemaining == 0) { this.learnedDb = Math.max(-90, Math.min(-10, 10 * Math.log10(Math.max(1e-9, this.learningEnergy / this.learningTotal)))); if (this.measuredFrames > 0) { this.learnedPower = new double[this.measuredPower.length]; for (int bin = 0; bin < this.measuredPower.length; bin++) this.learnedPower[bin] = Math.max(0, Math.min(1, this.measuredPower[bin] / this.measuredFrames)); } }
    }
    double[] processFrame(double[] samples, boolean draining) {
        if (!draining) this.measure(samples);
        if (!this.enabled) return samples;
        for (int channel = 0; channel < samples.length; channel++) { this.input[channel][this.position] = samples[channel]; this.result[channel] = this.output[channel][this.position]; this.output[channel][this.position] = 0; }
        this.position = (this.position + 1) % this.size; this.count++;
        this.tail = draining ? Math.max(0, this.tail - 1) : this.size;
        if (this.count % this.hop == 0) {
            this.analyse(this.input, this.position);
            for (int bin = 0; bin < this.average.length; bin++) {
                double power = 0; for (int channel = 0; channel < samples.length; channel++) power += (this.real[channel][bin] * this.real[channel][bin] + this.imaginary[channel][bin] * this.imaginary[channel][bin]) / (samples.length * this.size * this.size);
                this.average[bin] = this.averaging * this.average[bin] + (1 - this.averaging) * power;
                double target = Math.max(this.minimum, Math.sqrt(Math.max(0, 1 - this.strength * this.power[bin] / Math.max(1e-20, this.average[bin])))); this.scratch[bin] = this.temporal * this.gains[bin] + (1 - this.temporal) * target;
            }
            for (int bin = 0; bin < this.gains.length; bin++) this.gains[bin] = (this.scratch[Math.max(0, bin - 1)] + 2 * this.scratch[bin] + this.scratch[Math.min(this.gains.length - 1, bin + 1)]) / 4;
            for (int channel = 0; channel < samples.length; channel++) { for (int bin = 0; bin < this.size; bin++) { double gain = this.gains[Math.min(bin, this.size - bin)]; this.real[channel][bin] *= gain; this.imaginary[channel][bin] *= gain; } transform(this.real[channel], this.imaginary[channel], true); for (int idx = 0; idx < this.size; idx++) this.output[channel][(this.position + idx) % this.size] += this.real[channel][idx] * this.window[idx]; }
        }
        return this.result;
    }
    void reset() { for (double[][] buffers : new double[][][] { this.input, this.output, this.real, this.imaginary }) for (double[] channel : buffers) java.util.Arrays.fill(channel, 0); this.position = this.count = this.tail = 0; System.arraycopy(this.power, 0, this.average, 0, this.power.length); java.util.Arrays.fill(this.gains, 1); }
}

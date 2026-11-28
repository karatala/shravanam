package org.karatala.shravanam.player;

import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.ScriptableObject;

/** PCM transport only. Shared TypeScript owns validation, coefficients and bounds. */
@UnstableApi
final class RecordingEffectsProcessor extends BaseAudioProcessor {
    private final String runtimeScript;
    private volatile String settings = "null";
    private String applied = "";
    private double[][] filters = new double[0][];
    private double[][][] history = new double[0][][];
    private double attack = 0, release = 0, smoothing = 0, threshold = -24, ratio = 3, ceiling = 1, noiseThreshold = 0, noiseGain = 1;
    private boolean compressor, noise;
    private double envelope, gain = 1;
    private volatile int learningRequest;
    private volatile int learningRemaining;
    private int learningTotal, activeLearningGeneration;
    private volatile int learningGeneration;
    private double learningEnergy;
    private static final class LearnedNoise { final int generation; final double level; LearnedNoise(int generation, double level) { this.generation = generation; this.level = level; } }
    private volatile LearnedNoise learnedNoise;
    Double learnedDb() { LearnedNoise result = this.learnedNoise; return result != null && result.generation == this.learningGeneration ? result.level : null; }

    RecordingEffectsProcessor(android.content.Context service) throws Exception {
        try (InputStream stream = service.getResources().openRawResource(R.raw.shravanam_sleep)) { ByteArrayOutputStream output = new ByteArrayOutputStream(); byte[] buffer = new byte[8192]; int count; while ((count = stream.read(buffer)) != -1) output.write(buffer, 0, count); this.runtimeScript = new String(output.toByteArray(), StandardCharsets.UTF_8); }
    }
    RecordingEffectsProcessor(String runtimeScript) { this.runtimeScript = runtimeScript; }
    private JSONObject compile(String value, int sampleRate) throws Exception {
        try (Context runtime = Context.enter()) {
            runtime.setOptimizationLevel(-1); runtime.setLanguageVersion(Context.VERSION_ES6);
            ScriptableObject scope = runtime.initSafeStandardObjects(); ScriptableObject.putProperty(scope, "globalThis", scope);
            runtime.evaluateString(scope, this.runtimeScript, "audio-effects.js", 1, null);
            Function function = (Function) ScriptableObject.getProperty(scope, "shravanamAudioEffects");
            String input = "{\"settings\":" + value + ",\"sampleRate\":" + sampleRate + "}";
            return new JSONObject(Context.toString(function.call(runtime, scope, scope, new Object[] { input })));
        }
    }
    void validateSettings(JSONObject value) throws Exception { this.compile(value == null ? "null" : value.toString(), 48000); }
    void setSettings(JSONObject value) throws Exception {
        String next = value == null ? "null" : value.toString();
        if (this.settings.equals(next)) return;
        this.compile(next, 48000); this.settings = next;
    }
    void learn(double seconds) { ++this.learningGeneration; this.learnedNoise = null; this.learningRequest = Math.max(1, (int) Math.round(seconds * this.inputAudioFormat.sampleRate)); }
    boolean learning() { return this.learningRequest > 0 || this.learningRemaining > 0; }
    void cancelLearning() { ++this.learningGeneration; this.learningRequest = 0; this.learningRemaining = 0; this.learnedNoise = null; }
    @Override protected AudioFormat onConfigure(AudioFormat format) throws AudioProcessor.UnhandledAudioFormatException {
        if (format.encoding != C.ENCODING_PCM_16BIT && format.encoding != C.ENCODING_PCM_FLOAT) throw new AudioProcessor.UnhandledAudioFormatException(format);
        this.applied = ""; return format;
    }
    private void updateSettings() {
        String next = this.settings;
        if (next.equals(this.applied)) return;
        try {
            JSONObject config = this.compile(next, this.inputAudioFormat.sampleRate);
            JSONArray array = config.getJSONArray("filters"); this.filters = new double[array.length()][5];
            for (int idx = 0; idx < array.length(); idx++) for (int coefficient = 0; coefficient < 5; coefficient++) this.filters[idx][coefficient] = array.getJSONArray(idx).getDouble(coefficient);
            this.compressor = config.getBoolean("compressor"); this.noise = config.getBoolean("noise");
            this.attack = config.getDouble("attack"); this.release = config.getDouble("release"); this.smoothing = config.getDouble("smoothing");
            this.threshold = config.getDouble("thresholdDb"); this.ratio = config.getDouble("ratio"); this.ceiling = config.getDouble("ceiling");
            this.noiseThreshold = config.getDouble("noiseThreshold"); this.noiseGain = config.getDouble("noiseGain");
            this.history = new double[this.inputAudioFormat.channelCount][this.filters.length][2]; this.applied = next;
        } catch (Exception failure) { throw new IllegalStateException("Cannot compile recording audio effects", failure); }
    }
    @Override public void queueInput(ByteBuffer input) {
        // Media3 drains processors with the shared EMPTY_BUFFER, also used by BaseAudioProcessor.
        if (!input.hasRemaining()) return;
        this.updateSettings(); input.order(ByteOrder.nativeOrder());
        ByteBuffer output = this.replaceOutputBuffer(input.remaining()).order(ByteOrder.nativeOrder());
        if (this.filters.length == 0 && !this.compressor && !this.noise && this.ceiling == 1 && this.learningRequest == 0 && this.learningRemaining == 0) { output.put(input); output.flip(); return; }
        boolean floating = this.inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT;
        int channels = this.inputAudioFormat.channelCount, bytes = floating ? 4 : 2;
        double[] samples = new double[channels];
        if (this.learningRequest > 0) { this.activeLearningGeneration = this.learningGeneration; this.learningTotal = this.learningRequest; this.learningRemaining = this.learningRequest; this.learningRequest = 0; this.learningEnergy = 0; }
        while (input.remaining() >= channels * bytes) {
            double peak = 0, energy = 0;
            for (int channel = 0; channel < channels; channel++) { double sample = floating ? input.getFloat() : input.getShort() / 32768.0; samples[channel] = sample; peak = Math.max(peak, Math.abs(sample)); energy += sample * sample; }
            if (this.learningRemaining > 0 && this.activeLearningGeneration == this.learningGeneration) { this.learningEnergy += energy / channels; if (--this.learningRemaining == 0) this.learnedNoise = new LearnedNoise(this.activeLearningGeneration, Math.max(-90, Math.min(-10, 10 * Math.log10(Math.max(1e-9, this.learningEnergy / this.learningTotal))))); }
            double factor = peak > this.envelope ? this.attack : this.release;
            this.envelope = factor * this.envelope + (1 - factor) * peak;
            double level = 20 * Math.log10(Math.max(1e-9, this.envelope));
            double target = this.compressor && level > this.threshold ? Math.pow(10, (this.threshold + (level - this.threshold) / this.ratio - level) / 20) : 1;
            if (this.noise && this.envelope < this.noiseThreshold) target *= this.noiseGain;
            this.gain = this.smoothing * this.gain + (1 - this.smoothing) * target;
            for (int channel = 0; channel < channels; channel++) {
                double sample = samples[channel];
                for (int idx = 0; idx < this.filters.length; idx++) {
                    double[] coefficients = this.filters[idx], memory = this.history[channel][idx];
                    double filtered = coefficients[0] * sample + memory[0];
                    memory[0] = coefficients[1] * sample - coefficients[3] * filtered + memory[1]; memory[1] = coefficients[2] * sample - coefficients[4] * filtered; sample = filtered;
                }
                sample = Math.max(-this.ceiling, Math.min(this.ceiling, sample * this.gain));
                if (floating) output.putFloat((float) sample); else output.putShort((short) Math.round(sample * 32767));
            }
        }
        output.flip();
    }
    @Override protected void onFlush() { this.history = new double[Math.max(0, this.inputAudioFormat.channelCount)][this.filters.length][2]; this.envelope = 0; this.gain = 1; }
}

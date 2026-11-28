package org.karatala.shravanam.player;

import static org.junit.Assert.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import org.json.JSONObject;
import org.junit.Test;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.ScriptableObject;

public final class SpectralNoiseProcessorTest {
    private JSONObject settings() throws Exception { return new JSONObject("{\"tapeRate\":100,\"equalizer\":{\"enabled\":false,\"low\":0,\"mid\":0,\"high\":0},\"compressor\":{\"enabled\":false,\"thresholdDb\":-24,\"ratio\":3,\"attackMs\":10,\"releaseMs\":180},\"limiter\":{\"enabled\":false,\"ceilingDb\":-1},\"noise\":{\"enabled\":false,\"floorDb\":-50,\"reductionDb\":24,\"sampleStart\":0,\"sampleEnd\":1}}"); }
    private JSONObject config(JSONObject settings) throws Exception {
        String path = System.getProperty("shravanam.effectsRuntime", "src/main/res/raw/shravanam_sleep.js"), script = new String(Files.readAllBytes(Paths.get(path)), StandardCharsets.UTF_8);
        try (Context runtime = Context.enter()) {
            runtime.setOptimizationLevel(-1); runtime.setLanguageVersion(Context.VERSION_ES6); ScriptableObject scope = runtime.initSafeStandardObjects(); ScriptableObject.putProperty(scope, "globalThis", scope); runtime.evaluateString(scope, script, "effects.js", 1, null);
            Function compile = (Function) ScriptableObject.getProperty(scope, "shravanamAudioEffects");
            return new JSONObject(Context.toString(compile.call(runtime, scope, scope, new Object[] { "{\"settings\":" + settings + ",\"sampleRate\":16000}" }))).getJSONObject("denoise");
        }
    }
    private JSONObject profile() throws Exception {
        SpectralNoiseProcessor learner = new SpectralNoiseProcessor(this.config(this.settings()), 2); learner.startLearning(1600);
        double[] samples = new double[2];
        for (int idx = 0; idx < 1600; idx++) { samples[0] = .08 * Math.sin(2 * Math.PI * 3000 * idx / 16000); samples[1] = -samples[0]; learner.processFrame(samples, false); }
        assertEquals(20 * Math.log10(.08 / Math.sqrt(2)), learner.learnedDb, .001); assertNotNull(learner.learnedProfile()); assertEquals(257, learner.learnedProfile().getJSONArray("power").length());
        return learner.learnedProfile();
    }
    private double amplitude(double[] samples, int frequency) { double real = 0, imaginary = 0; for (int idx = 16000; idx < samples.length; idx++) { double phase = 2 * Math.PI * frequency * idx / 16000; real += samples[idx] * Math.cos(phase); imaginary += samples[idx] * Math.sin(phase); } return 2 * Math.hypot(real, imaginary) / (samples.length - 16000); }
    @Test public void sharedProfileSuppressesNoiseDuringSpeechWithLinkedStereoAndCompleteTail() throws Exception {
        JSONObject settings = this.settings(), profile = this.profile(); settings.getJSONObject("noise").put("enabled", true).put("floorDb", profile.getDouble("levelDb")).put("profile", profile);
        SpectralNoiseProcessor effect = new SpectralNoiseProcessor(this.config(settings), 2);
        double[][] output = new double[2][32073]; double[] samples = new double[2];
        for (int idx = 0; idx < 32073 + 512; idx++) {
            for (int channel = 0; channel < 2; channel++) samples[channel] = idx < 32073 ? (channel == 0 ? .2 : .1) * Math.sin(2 * Math.PI * 500 * idx / 16000) + .08 * Math.sin(2 * Math.PI * 3000 * idx / 16000) : 0;
            double[] frame = effect.processFrame(samples, idx >= 32073);
            if (idx >= 512) for (int channel = 0; channel < 2; channel++) output[channel][idx - 512] = frame[channel];
        }
        assertEquals(0, effect.tail); assertTrue(this.amplitude(output[0], 3000) < .008); assertTrue(this.amplitude(output[0], 500) > .195); assertEquals(.5, this.amplitude(output[1], 500) / this.amplitude(output[0], 500), .001);
        effect.reset(); assertEquals(0, effect.tail); SpectralNoiseProcessor fresh = new SpectralNoiseProcessor(this.config(settings), 2);
        for (int idx = 0; idx < 512; idx++) { double[] frame = effect.processFrame(new double[] { .1, -.1 }, false), expected = fresh.processFrame(new double[] { .1, -.1 }, false); assertArrayEquals(expected, frame, 1e-12); }
    }
    @Test public void cancelledMeasurementCannotPublishAProfile() throws Exception {
        SpectralNoiseProcessor effect = new SpectralNoiseProcessor(this.config(this.settings()), 1); effect.startLearning(1600); effect.processFrame(new double[] { .1 }, false); effect.cancelLearning();
        for (int idx = 0; idx < 1600; idx++) effect.processFrame(new double[] { .1 }, false);
        assertNull(effect.learnedDb); assertNull(effect.learnedProfile());
    }
}

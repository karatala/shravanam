package org.karatala.shravanam.player;

import static org.junit.Assert.*;

import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.AudioProcessingPipeline;
import androidx.media3.common.util.UnstableApi;
import com.google.common.collect.ImmutableList;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import org.json.JSONObject;
import org.junit.Test;

@UnstableApi
public final class RecordingEffectsProcessorTest {
    private RecordingEffectsProcessor processor() throws Exception {
        String path = System.getProperty("shravanam.effectsRuntime", "src/main/res/raw/shravanam_sleep.js");
        return new RecordingEffectsProcessor(new String(Files.readAllBytes(Paths.get(path)), StandardCharsets.UTF_8));
    }
    private AudioProcessingPipeline pipeline(RecordingEffectsProcessor processor, int encoding) throws Exception {
        AudioProcessingPipeline pipeline = new AudioProcessingPipeline(ImmutableList.of(processor));
        pipeline.configure(new AudioProcessor.AudioFormat(48000, 2, encoding)); pipeline.flush(AudioProcessor.StreamMetadata.DEFAULT);
        return pipeline;
    }
    private ByteBuffer shorts(short... samples) { ByteBuffer buffer = ByteBuffer.allocateDirect(samples.length * 2).order(ByteOrder.nativeOrder()); for (short sample : samples) buffer.putShort(sample); buffer.flip(); return buffer; }
    private ByteBuffer floats(float... samples) { ByteBuffer buffer = ByteBuffer.allocateDirect(samples.length * 4).order(ByteOrder.nativeOrder()); for (float sample : samples) buffer.putFloat(sample); buffer.flip(); return buffer; }
    private byte[] bytes(ByteBuffer buffer) { byte[] bytes = new byte[buffer.remaining()]; buffer.get(bytes); return bytes; }

    @Test public void emptyPipelineDrainsBeforePcmAndAfterResetAreNoOps() throws Exception {
        RecordingEffectsProcessor processor = this.processor(); AudioProcessingPipeline pipeline = this.pipeline(processor, C.ENCODING_PCM_16BIT);
        for (int stream = 0; stream < 3; stream++) {
            assertFalse(pipeline.getOutput().hasRemaining()); pipeline.queueInput(AudioProcessor.EMPTY_BUFFER); assertFalse(pipeline.getOutput().hasRemaining());
            ByteBuffer input = this.shorts((short) -32768, (short) -4096, (short) 0, (short) 8192, (short) 32767, (short) 2000); byte[] expected = this.bytes(input.duplicate());
            pipeline.queueInput(input); assertFalse(input.hasRemaining()); assertArrayEquals(expected, this.bytes(pipeline.getOutput()));
            assertFalse(pipeline.getOutput().hasRemaining()); pipeline.queueEndOfStream(); assertFalse(pipeline.getOutput().hasRemaining()); assertTrue(pipeline.isEnded());
            pipeline.reset(); pipeline = this.pipeline(processor, C.ENCODING_PCM_16BIT);
        }
    }
    @Test public void emptyInputDoesNotClearUnclaimedPcmOutput() throws Exception {
        RecordingEffectsProcessor processor = this.processor(); processor.configure(new AudioProcessor.AudioFormat(48000, 2, C.ENCODING_PCM_16BIT)); processor.flush(AudioProcessor.StreamMetadata.DEFAULT);
        ByteBuffer input = this.shorts((short) 1234, (short) -2345); byte[] expected = this.bytes(input.duplicate()); processor.queueInput(input); processor.queueInput(AudioProcessor.EMPTY_BUFFER);
        assertArrayEquals(expected, this.bytes(processor.getOutput()));
    }
    @Test public void neutralFloatPcmRemainsBitExactBetweenEmptyDrains() throws Exception {
        RecordingEffectsProcessor processor = this.processor(); AudioProcessingPipeline pipeline = this.pipeline(processor, C.ENCODING_PCM_FLOAT);
        assertFalse(pipeline.getOutput().hasRemaining());
        ByteBuffer input = this.floats(-1, -.0f, .125f, 1); byte[] expected = this.bytes(input.duplicate()); pipeline.queueInput(input);
        assertArrayEquals(expected, this.bytes(pipeline.getOutput())); assertFalse(input.hasRemaining()); assertFalse(pipeline.getOutput().hasRemaining());
    }
    @Test public void floatLimiterKeepsFramesAndDrainsWithoutAliasing() throws Exception {
        RecordingEffectsProcessor processor = this.processor();
        processor.setSettings(new JSONObject("{\"tapeRate\":100,\"equalizer\":{\"enabled\":false,\"low\":0,\"mid\":0,\"high\":0},\"compressor\":{\"enabled\":false,\"thresholdDb\":-24,\"ratio\":3,\"attackMs\":10,\"releaseMs\":180},\"limiter\":{\"enabled\":true,\"ceilingDb\":-6.020599913279624},\"noise\":{\"enabled\":false,\"floorDb\":-50,\"reductionDb\":18,\"sampleStart\":0,\"sampleEnd\":1}}"));
        AudioProcessingPipeline pipeline = this.pipeline(processor, C.ENCODING_PCM_FLOAT); assertFalse(pipeline.getOutput().hasRemaining());
        ByteBuffer input = this.floats(-1, .75f, .25f, -.5f); pipeline.queueInput(input); ByteBuffer output = pipeline.getOutput().order(ByteOrder.nativeOrder());
        assertEquals(16, output.remaining()); assertEquals(-.5f, output.getFloat(), .000001); assertEquals(.5f, output.getFloat(), .000001); assertEquals(.25f, output.getFloat(), .000001); assertEquals(-.5f, output.getFloat(), .000001);
        assertFalse(pipeline.getOutput().hasRemaining()); pipeline.queueEndOfStream(); pipeline.getOutput(); assertTrue(pipeline.isEnded());
    }
    @Test public void emptyInputDoesNotConsumeNoiseMeasurementFrames() throws Exception {
        RecordingEffectsProcessor processor = this.processor(); AudioProcessingPipeline pipeline = this.pipeline(processor, C.ENCODING_PCM_FLOAT); processor.learn(.001);
        for (int idx = 0; idx < 5; idx++) { pipeline.queueInput(AudioProcessor.EMPTY_BUFFER); pipeline.getOutput(); }
        assertTrue(processor.learning()); assertNull(processor.learnedDb());
        float[] samples = new float[96]; java.util.Arrays.fill(samples, .1f); pipeline.queueInput(this.floats(samples)); this.bytes(pipeline.getOutput());
        assertFalse(processor.learning()); assertEquals(-20, processor.learnedDb(), .00001); processor.cancelLearning(); assertNull(processor.learnedDb());
    }
    @Test public void spectralOutputDrainsItsFullTailBeforeEndOfStream() throws Exception {
        RecordingEffectsProcessor processor = this.processor(); processor.setSettings(new JSONObject("{\"tapeRate\":100,\"equalizer\":{\"enabled\":false,\"low\":0,\"mid\":0,\"high\":0},\"compressor\":{\"enabled\":false,\"thresholdDb\":-24,\"ratio\":3,\"attackMs\":10,\"releaseMs\":180},\"limiter\":{\"enabled\":false,\"ceilingDb\":-1},\"noise\":{\"enabled\":true,\"floorDb\":-50,\"reductionDb\":18,\"sampleStart\":0,\"sampleEnd\":1}}"));
        AudioProcessingPipeline pipeline = this.pipeline(processor, C.ENCODING_PCM_FLOAT);
        float[] samples = new float[2000]; for (int idx = 0; idx < samples.length; idx++) samples[idx] = (float) (.2 * Math.sin(2 * Math.PI * 500 * (idx / 2) / 48000));
        pipeline.queueInput(this.floats(samples)); int bytes = this.bytes(pipeline.getOutput()).length; pipeline.queueEndOfStream(); int tailBytes = this.bytes(pipeline.getOutput()).length;
        assertEquals(8000, bytes); assertEquals(512 * 2 * 4, tailBytes); assertFalse(pipeline.getOutput().hasRemaining()); assertTrue(pipeline.isEnded());
    }
}

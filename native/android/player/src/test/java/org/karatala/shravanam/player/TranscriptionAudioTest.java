package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

public final class TranscriptionAudioTest {
    @Test
    public void resamplerKeepsTheTimeAcrossBuffers() throws IOException {
        TranscriptionAudio.Resampler resampler = new TranscriptionAudio.Resampler(48000);
        List<Float> out = new ArrayList<>();
        // One second of a rising ramp, given in uneven buffers.
        float[] ramp = new float[48000];
        for (int idx = 0; idx < ramp.length; idx++) ramp[idx] = idx / 48000f;
        int[] sizes = { 1, 999, 4096, 7, 42897 };
        int start = 0;
        for (int size : sizes) { float[] part = new float[size]; System.arraycopy(ramp, start, part, 0, size); resampler.push(part, size, out::add); start += size; }
        assertEquals(48000, start);
        assertTrue(Math.abs(out.size() - 16000) <= 1);
        for (int idx = 0; idx < out.size(); idx++) assertEquals(idx * 3 / 48000f, out.get(idx), 1e-4f);
    }

    @Test
    public void resamplerInterpolatesWhenTheRateIsLower() throws IOException {
        TranscriptionAudio.Resampler resampler = new TranscriptionAudio.Resampler(8000);
        List<Float> out = new ArrayList<>();
        resampler.push(new float[]{ 0f, 1f, 0f }, 3, out::add);
        assertEquals(0f, out.get(0), 1e-6f);
        assertEquals(0.5f, out.get(1), 1e-6f);
        assertEquals(1f, out.get(2), 1e-6f);
        assertEquals(0.5f, out.get(3), 1e-6f);
    }

    @Test
    public void monoMixesChannelsOf16BitAndFloatAudio() {
        ByteBuffer pcm = ByteBuffer.allocate(8).order(ByteOrder.nativeOrder());
        pcm.putShort((short) 16384).putShort((short) 0).putShort((short) -32768).putShort((short) -32768).flip();
        float[][] target = new float[1][];
        assertEquals(2, TranscriptionAudio.mono(pcm, 2, false, target));
        assertEquals(0.25f, target[0][0], 1e-6f);
        assertEquals(-1f, target[0][1], 1e-6f);
        ByteBuffer floats = ByteBuffer.allocate(8).order(ByteOrder.nativeOrder());
        floats.putFloat(0.5f).putFloat(-0.25f).flip();
        assertEquals(2, TranscriptionAudio.mono(floats, 1, true, target));
        assertEquals(-0.25f, target[0][1], 1e-6f);
    }

    @Test
    public void splitterGivesFullPartsAndPadsAShortEnd() throws IOException {
        List<long[]> parts = new ArrayList<>();
        TranscriptionAudio.Splitter splitter = new TranscriptionAudio.Splitter((samples, count, offsetMs) -> parts.add(new long[]{ count, offsetMs, Math.round(samples[count - 1] * 1000) }));
        for (int idx = 0; idx < TranscriptionAudio.PART_SAMPLES + 100; idx++) splitter.sample(0.5f);
        splitter.flush();
        assertEquals(2, parts.size());
        assertEquals(TranscriptionAudio.PART_SAMPLES, parts.get(0)[0]);
        assertEquals(0, parts.get(0)[1]);
        assertEquals(TranscriptionAudio.RATE, parts.get(1)[0]);
        assertEquals(300000, parts.get(1)[1]);
        assertEquals(0, parts.get(1)[2]);
    }

    @Test
    public void cuesUsePartOffsetsAndSkipEmptyText() throws IOException {
        TranscriptionCues cues = new TranscriptionCues();
        assertTrue(cues.empty());
        cues.add("0\t1500\t Hello \n2000\t2500\t   \nbad line\n".getBytes(StandardCharsets.UTF_8), 0);
        cues.add("100\t50\tПривет\n".getBytes(StandardCharsets.UTF_8), 3600000);
        assertEquals("WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello\n\n01:00:00.100 --> 01:00:00.100\nПривет\n\n", cues.text());
    }

    @Test(expected = IOException.class)
    public void cuesStopAtOneMegabyte() throws IOException {
        TranscriptionCues cues = new TranscriptionCues();
        byte[] line = ("0\t1000\t" + "x".repeat(1000) + "\n").getBytes(StandardCharsets.UTF_8);
        for (int idx = 0; idx < 1100; idx++) cues.add(line, idx * 1000L);
    }
}

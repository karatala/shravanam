package org.karatala.shravanam.player;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;

/** Decodes the audio of a local file with the Android codecs into 16 kHz mono parts for whisper.cpp. */
final class TranscriptionAudio {
    static final int RATE = 16000;
    /** One part is five minutes. A smaller part needs less memory, but a word can be cut at each part boundary. */
    static final int PART_SAMPLES = RATE * 300;
    static final long MAX_SECONDS = 6 * 60 * 60;
    interface Parts { void part(float[] samples, int count, long offsetMs) throws IOException; }
    interface Sink { void sample(float value) throws IOException; }
    interface Progress { void decoded(long timeUs, long durationUs); }

    /** Converts mono audio of any sample rate to 16 kHz with linear interpolation. The state continues across buffers. */
    static final class Resampler {
        private final double step;
        private double position = 1;
        private float last;
        private boolean started;
        Resampler(int rate) { this.step = rate / (double) RATE; }
        void push(float[] mono, int count, Sink sink) throws IOException {
            if (count <= 0) return;
            if (!this.started) { this.last = mono[0]; this.started = true; }
            while (this.position <= count) {
                int idx = (int) this.position;
                double fraction = this.position - idx;
                float left = idx == 0 ? this.last : mono[idx - 1];
                float right = idx >= count ? left : mono[idx];
                sink.sample((float) (left + (right - left) * fraction));
                this.position += this.step;
            }
            this.position -= count;
            this.last = mono[count - 1];
        }
    }

    /** Collects samples into parts of PART_SAMPLES and gives each full part with its start time. */
    static final class Splitter implements Sink {
        private final Parts parts;
        private final float[] buffer = new float[PART_SAMPLES];
        private int count;
        private long written;
        Splitter(Parts parts) { this.parts = parts; }
        @Override public void sample(float value) throws IOException {
            if (this.written >= MAX_SECONDS * RATE) throw new IOException("Choose a recording shorter than six hours. / Выберите запись короче шести часов.");
            this.buffer[this.count++] = value; this.written++;
            if (this.count == this.buffer.length) this.flush();
        }
        long seconds() { return this.written / RATE; }
        /** whisper.cpp ignores a part below one second, so a short end gets silence after it. */
        void flush() throws IOException {
            if (this.count == 0) return;
            long offset = (this.written - this.count) * 1000 / RATE;
            int size = Math.max(this.count, RATE);
            for (int idx = this.count; idx < size; idx++) this.buffer[idx] = 0;
            this.count = 0;
            this.parts.part(this.buffer, size, offset);
        }
    }

    /** Mixes interleaved 16-bit or float PCM down to mono floats in -1..1. Returns the number of frames. */
    static int mono(ByteBuffer pcm, int channels, boolean floating, float[][] target) {
        int bytes = floating ? 4 : 2, frames = pcm.remaining() / (bytes * channels);
        if (target[0] == null || target[0].length < frames) target[0] = new float[frames];
        float[] out = target[0];
        for (int frame = 0; frame < frames; frame++) {
            float sum = 0;
            for (int channel = 0; channel < channels; channel++) sum += floating ? pcm.getFloat() : pcm.getShort() / 32768f;
            out[frame] = sum / channels;
        }
        return frames;
    }

    /** Reads the first audio track to its end. Progress gets the decoded time and the duration in microseconds (0 if unknown). */
    static void decode(Context context, Uri uri, BooleanSupplier cancelled, Parts parts, Progress progress) throws IOException {
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec codec = null;
        try {
            extractor.setDataSource(context, uri, null);
            MediaFormat format = null;
            for (int idx = 0; idx < extractor.getTrackCount(); idx++) {
                MediaFormat candidate = extractor.getTrackFormat(idx);
                String mime = candidate.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) { extractor.selectTrack(idx); format = candidate; break; }
            }
            if (format == null) throw new IOException("This file has no audio track. Choose another recording. / В этом файле нет звуковой дорожки. Выберите другую запись.");
            long duration = format.containsKey(MediaFormat.KEY_DURATION) ? format.getLong(MediaFormat.KEY_DURATION) : 0;
            if (duration > MAX_SECONDS * 1000000L) throw new IOException("Choose a recording shorter than six hours. / Выберите запись короче шести часов.");
            codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
            codec.configure(format, null, null, 0);
            codec.start();
            int channels = Math.max(1, format.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
            int rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE);
            boolean floating = false;
            Splitter splitter = new Splitter(parts);
            Resampler resampler = new Resampler(rate);
            float[][] mono = new float[1][];
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean inputDone = false;
            while (true) {
                if (cancelled.getAsBoolean() || Thread.currentThread().isInterrupted()) throw new CancellationException();
                if (!inputDone) {
                    int input = codec.dequeueInputBuffer(10000);
                    if (input >= 0) {
                        ByteBuffer buffer = codec.getInputBuffer(input);
                        int size = buffer == null ? -1 : extractor.readSampleData(buffer, 0);
                        if (size < 0) { codec.queueInputBuffer(input, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inputDone = true; }
                        else { codec.queueInputBuffer(input, 0, size, extractor.getSampleTime(), 0); extractor.advance(); }
                    }
                }
                int output = codec.dequeueOutputBuffer(info, 10000);
                if (output == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat changed = codec.getOutputFormat();
                    channels = Math.max(1, changed.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
                    int changedRate = changed.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    if (changedRate != rate) { rate = changedRate; resampler = new Resampler(rate); }
                    floating = changed.containsKey(MediaFormat.KEY_PCM_ENCODING) && changed.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT;
                } else if (output >= 0) {
                    ByteBuffer buffer = codec.getOutputBuffer(output);
                    if (buffer != null && info.size > 0) {
                        buffer.position(info.offset).limit(info.offset + info.size);
                        int frames = mono(buffer.slice().order(ByteOrder.nativeOrder()), channels, floating, mono);
                        resampler.push(mono[0], frames, splitter);
                        progress.decoded(info.presentationTimeUs, duration);
                    }
                    codec.releaseOutputBuffer(output, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
                }
            }
            splitter.flush();
        } finally {
            if (codec != null) { try { codec.stop(); } catch (RuntimeException ignored) { /* A codec that failed to start cannot stop. */ } codec.release(); }
            extractor.release();
        }
    }
}

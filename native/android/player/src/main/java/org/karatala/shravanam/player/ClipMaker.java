package org.karatala.shravanam.player;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.yausername.ffmpeg.FFmpeg;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import org.json.JSONObject;

/**
 * Saves a part of a recording as its own audio file. The Android codecs read only this part, also from a file of another application, and the packaged ffmpeg gets it
 * as PCM: it applies the filters and writes the file with its metadata. src/clip.ts owns the choices, the filters, the encoder options and the metadata text; this class accepts only the known ones.
 */
final class ClipMaker {
    static final String ENCODE = "Cannot make the clip from this file. Check that the recording plays and that there is free space, then retry. / Не удалось сделать клип из этого файла. Проверьте, что запись воспроизводится и есть свободное место, затем повторите.";
    private static final long MAX_SECONDS = 6 * 60 * 60;
    private static final int RATE = 4000, PEAKS = 240;
    private static ClipMaker instance;
    private final Context context;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(), waves = Executors.newSingleThreadExecutor();
    private int sequence;
    private Job job;
    private volatile int waveSequence;

    /** What the interface asks for, checked before use. */
    static final class Request {
        final String mediaId, filter, metadata, cover, coverMime;
        final double start, seconds;
        final List<String> encoder;
        Request(String mediaId, double start, double seconds, String filter, String metadata, String cover, String coverMime, List<String> encoder) throws IOException {
            if (!mediaId.matches("[a-z][a-z0-9_-]{0,95}") || !validRange(start, seconds, MAX_SECONDS) || !validFilter(filter) || !validEncoder(encoder) || !metadata.startsWith(";FFMETADATA1\n") || metadata.length() > 32 * 1024 * 1024 || !(cover.isEmpty() || coverMime.matches("image/(?:jpeg|png)"))) throw new IOException("Invalid clip request");
            this.mediaId = mediaId; this.start = start; this.seconds = seconds; this.filter = filter; this.metadata = metadata; this.cover = cover; this.coverMime = coverMime; this.encoder = encoder;
        }
    }
    private static final class Job {
        final int id;
        final String mediaId;
        volatile String phase = "saving", error = "", name = "";
        volatile int percent;
        volatile boolean cancelled;
        Job(int id, String mediaId) { this.id = id; this.mediaId = mediaId; }
    }
    interface Pcm { void format(int rate, int channels) throws IOException; void frames(byte[] samples, int length) throws IOException; }

    static boolean validRange(double start, double seconds, double longest) { return start >= 0 && start < 1e9 && seconds >= 0.49 && seconds <= longest + 1; }
    /** Only the filters of src/clip.ts with plain values, so a filter can never open a file or an address. */
    static boolean validFilter(String filter) { return filter.isEmpty() || filter.length() <= 2000 && filter.matches("(?:afftdn|equalizer|acompressor|alimiter|aresample|asetrate|afade)=[A-Za-z0-9.:=|-]+(?:,(?:afftdn|equalizer|acompressor|alimiter|aresample|asetrate|afade)=[A-Za-z0-9.:=|-]+)*"); }
    static boolean validEncoder(List<String> options) {
        if (options.isEmpty() || options.size() > 12 || options.size() % 2 != 0) return false;
        for (int idx = 0; idx < options.size(); idx += 2) if (!options.get(idx).matches("-(?:c:a|b:a|q:a|id3v2_version|f)") || !options.get(idx + 1).matches("[a-z0-9]{1,20}")) return false;
        return true;
    }

    static synchronized ClipMaker get(Context context) {
        if (instance == null) instance = new ClipMaker(context.getApplicationContext());
        return instance;
    }
    private ClipMaker(Context context) { this.context = context; this.worker.execute(() -> clear(this.folder())); }
    private File folder() { return new File(this.context.getCacheDir(), "clip"); }
    private static void clear(File folder) { File[] files = folder.listFiles(); if (files != null) for (File file : files) if (!file.delete()) file.deleteOnExit(); }

    synchronized boolean busy() { return this.job != null && this.job.phase.equals("saving"); }
    synchronized JSObject state() {
        if (this.job == null) return new JSObject().put("job", JSONObject.NULL);
        return new JSObject().put("job", new JSObject().put("id", this.job.id).put("mediaId", this.job.mediaId).put("phase", this.job.phase).put("percent", this.job.percent).put("error", this.job.error).put("name", this.job.name));
    }
    synchronized void cancel() { if (this.busy()) this.job.cancelled = true; }
    synchronized void start(Request request, Uri source, Uri target, String name) throws IOException {
        if (this.busy()) throw new IOException("Another clip is being saved. Wait for it or cancel it. / Другой клип ещё сохраняется. Дождитесь его или отмените.");
        Job current = this.job = new Job(++this.sequence, request.mediaId);
        this.worker.execute(() -> this.run(current, request, source, target, name));
    }

    private void run(Job current, Request request, Uri source, Uri target, String name) {
        File folder = this.folder(), output = new File(folder, "clip.out");
        try {
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Cannot create the clip folder");
            clear(folder);
            this.encode(current, request, source, folder, output);
            if (current.cancelled) throw new CancellationException();
            try (InputStream input = new FileInputStream(output); OutputStream document = this.context.getContentResolver().openOutputStream(target, "wt")) {
                if (document == null) throw new IOException("Cannot open the document");
                byte[] buffer = new byte[1 << 16];
                for (int count; (count = input.read(buffer)) != -1; ) document.write(buffer, 0, count);
            } catch (IOException | RuntimeException failure) { throw new IOException("Cannot write the clip to this folder. Check free space and access, or choose another folder. / Не удалось записать клип в эту папку. Проверьте свободное место и доступ или выберите другую папку.", failure); }
            current.name = name; current.percent = 100; current.phase = "complete";
        } catch (Exception failure) {
            // The system made an empty document when the person chose the place.
            try { android.provider.DocumentsContract.deleteDocument(this.context.getContentResolver(), target); } catch (Exception ignored) { /* The provider keeps the empty document. */ }
            if (!current.cancelled) { PlaybackDiagnostics.record("clip.save.failed", "Clip", failure); String message = failure.getMessage(); current.error = message != null && message.contains(" / ") ? message : ENCODE; }
            current.phase = current.cancelled ? "cancelled" : "failed";
        } finally { clear(folder); }
    }

    private void encode(Job current, Request request, Uri source, File folder, File output) throws Exception {
        YouTubeRuntime.initialize(this.context); FFmpeg.INSTANCE.init(this.context);
        File metadata = new File(folder, "metadata.txt"), cover = request.cover.isEmpty() ? null : new File(folder, request.coverMime.equals("image/png") ? "cover.png" : "cover.jpg");
        try (OutputStream file = new FileOutputStream(metadata)) { file.write(request.metadata.getBytes(StandardCharsets.UTF_8)); }
        if (cover != null) try (OutputStream file = new FileOutputStream(cover)) { file.write(android.util.Base64.decode(request.cover, android.util.Base64.DEFAULT)); }
        Encoder encoder = new Encoder(request, metadata, cover, output);
        try {
            decode(this.context, source, request.start, request.seconds, () -> current.cancelled, encoder, done -> current.percent = (int) Math.min(99, done * 100));
            encoder.finish(() -> current.cancelled);
        } finally { encoder.close(); }
        if (output.length() == 0) throw new IOException("ffmpeg made no file");
    }

    /** The ffmpeg process that gets PCM on its input. It starts when the sample rate and the channels are known. */
    private final class Encoder implements Pcm {
        private final Request request;
        private final File metadata, cover, output;
        private final StringBuilder log = new StringBuilder();
        private Process process;
        private OutputStream input;
        Encoder(Request request, File metadata, File cover, File output) { this.request = request; this.metadata = metadata; this.cover = cover; this.output = output; }
        @Override public void format(int rate, int channels) throws IOException {
            if (this.process != null) throw new IOException("The audio format changed inside the clip");
            Context context = ClipMaker.this.context;
            List<String> command = new ArrayList<>(Arrays.asList(new File(context.getApplicationInfo().nativeLibraryDir, "libffmpeg.so").getPath(), "-hide_banner", "-loglevel", "error", "-y",
                "-f", "s16le", "-ar", String.valueOf(rate), "-ac", String.valueOf(channels), "-i", "pipe:0", "-f", "ffmetadata", "-i", this.metadata.getPath()));
            if (this.cover != null) command.addAll(Arrays.asList("-i", this.cover.getPath()));
            command.addAll(Arrays.asList("-map", "0:a:0"));
            if (this.cover != null) command.addAll(Arrays.asList("-map", "2:v:0", "-c:v", "copy", "-disposition:v:0", "attached_pic"));
            command.addAll(Arrays.asList("-map_metadata", "1", "-map_chapters", "1"));
            if (!this.request.filter.isEmpty()) command.addAll(Arrays.asList("-af", this.request.filter));
            command.addAll(this.request.encoder);
            command.add(this.output.getPath());
            ProcessBuilder builder = new ProcessBuilder(command).redirectErrorStream(true);
            File packages = new File(context.getNoBackupFilesDir(), "youtubedl-android/packages");
            builder.environment().put("LD_LIBRARY_PATH", new File(packages, "ffmpeg/usr/lib").getPath() + ":" + new File(packages, "python/usr/lib").getPath());
            this.process = builder.start();
            this.input = this.process.getOutputStream();
            InputStream messages = this.process.getInputStream();
            new Thread(() -> {
                try (InputStream stream = messages) {
                    byte[] buffer = new byte[4096];
                    for (int read; (read = stream.read(buffer)) >= 0; ) synchronized (this.log) { if (this.log.length() < 4096) this.log.append(new String(buffer, 0, read, StandardCharsets.UTF_8)); }
                } catch (IOException closed) { /* The process ended or was stopped. */ }
            }, "shravanam-clip-output").start();
        }
        @Override public void frames(byte[] samples, int length) throws IOException { this.input.write(samples, 0, length); }
        void finish(BooleanSupplier cancelled) throws IOException, InterruptedException {
            if (this.process == null) throw new IOException("This part of the recording has no sound. Choose another part. / В этом отрезке записи нет звука. Выберите другой отрезок.");
            this.input.close();
            long deadline = System.nanoTime() + TimeUnit.MINUTES.toNanos(5);
            while (!this.process.waitFor(250, TimeUnit.MILLISECONDS)) { if (cancelled.getAsBoolean()) throw new CancellationException(); if (System.nanoTime() > deadline) throw new IOException("ffmpeg did not finish"); }
            if (this.process.exitValue() != 0) { String text; synchronized (this.log) { text = this.log.toString(); } throw new IOException("ffmpeg exit " + this.process.exitValue() + ": " + text); }
        }
        void close() { if (this.process != null) { try { this.input.close(); } catch (IOException ended) { /* The process already closed its input. */ } this.process.destroy(); } }
    }

    interface Share { void done(double share); }
    /** Decodes one part of the first audio track to 16-bit PCM, cut to the exact frame. */
    static void decode(Context context, Uri uri, double start, double seconds, BooleanSupplier cancelled, Pcm target, Share progress) throws IOException {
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
            long startUs = Math.round(start * 1e6), endUs = startUs + Math.round(seconds * 1e6);
            extractor.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
            codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
            codec.configure(format, null, null, 0);
            codec.start();
            int channels = Math.max(1, format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)), rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE);
            boolean floating = false, started = false, inputDone = false;
            byte[] samples = new byte[0];
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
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
                    int nextChannels = Math.max(1, changed.getInteger(MediaFormat.KEY_CHANNEL_COUNT)), nextRate = changed.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    if (started && (nextChannels != channels || nextRate != rate)) throw new IOException("The audio format changed inside the clip");
                    channels = nextChannels; rate = nextRate;
                    floating = changed.containsKey(MediaFormat.KEY_PCM_ENCODING) && changed.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT;
                } else if (output >= 0) {
                    ByteBuffer buffer = codec.getOutputBuffer(output);
                    int width = (floating ? 4 : 2) * channels, frames = info.size / width;
                    // The frames of this block that are inside the part.
                    int from = (int) Math.max(0, Math.min(frames, Math.round((startUs - info.presentationTimeUs) * (double) rate / 1e6))), to = (int) Math.max(from, Math.min(frames, Math.round((endUs - info.presentationTimeUs) * (double) rate / 1e6)));
                    if (buffer != null && to > from) {
                        if (!started) { target.format(rate, channels); started = true; }
                        buffer.limit(info.offset + to * width).position(info.offset + from * width);
                        ByteBuffer part = buffer.slice().order(ByteOrder.nativeOrder());
                        int values = (to - from) * channels;
                        if (samples.length < values * 2) samples = new byte[values * 2];
                        for (int idx = 0; idx < values; idx++) {
                            int value = floating ? Math.max(-32768, Math.min(32767, Math.round(part.getFloat() * 32767f))) : part.getShort();
                            samples[idx * 2] = (byte) value; samples[idx * 2 + 1] = (byte) (value >> 8);
                        }
                        target.frames(samples, values * 2);
                        progress.done((info.presentationTimeUs - startUs) / (double) (endUs - startUs));
                    }
                    boolean last = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0 || info.presentationTimeUs >= endUs;
                    codec.releaseOutputBuffer(output, false);
                    if (last) break;
                }
            }
        } finally {
            if (codec != null) { try { codec.stop(); } catch (RuntimeException ignored) { /* A codec that failed to start cannot stop. */ } codec.release(); }
            extractor.release();
        }
    }

    /** The loudness 0..1 of equal parts of the asked time. A newer request stops an older one; an unreadable part gives an empty list. */
    void waveform(Uri source, double start, double seconds, java.util.function.Consumer<JSArray> answer) {
        int request = ++this.waveSequence;
        this.waves.execute(() -> {
            float[] peaks = new float[PEAKS];
            JSArray result = new JSArray();
            try {
                decode(this.context, source, start, seconds, () -> request != this.waveSequence, new Pcm() {
                    private int rate, channels;
                    private long frame;
                    @Override public void format(int nextRate, int nextChannels) { this.rate = nextRate; this.channels = nextChannels; }
                    @Override public void frames(byte[] samples, int length) {
                        int width = this.channels * 2, step = Math.max(1, this.rate / RATE);
                        for (int offset = 0; offset < length; offset += width, this.frame++) {
                            if (this.frame % step != 0) continue;
                            int slot = (int) (this.frame * PEAKS / (seconds * this.rate));
                            if (slot < PEAKS) peaks[slot] = Math.max(peaks[slot], Math.abs((samples[offset + 1] << 8 | samples[offset] & 0xff) / 32768f));
                        }
                    }
                }, share -> {});
                for (float peak : peaks) result.put(Double.parseDouble(String.format(Locale.ROOT, "%.3f", peak)));
            } catch (Exception failure) { result = new JSArray(); if (!(failure instanceof CancellationException)) PlaybackDiagnostics.record("clip.waveform.failed", "Clip", failure); }
            answer.accept(result);
        });
    }
}

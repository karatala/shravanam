package org.karatala.shravanam.player;

import android.content.Context;
import android.net.Uri;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.cache.CacheWriter;
import androidx.media3.exoplayer.source.TrackGroupArray;
import androidx.media3.inspector.MetadataRetriever;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;
import com.yausername.youtubedl_android.YoutubeDLException;
import java.io.File;
import java.io.IOException;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.TimeUnit;
import kotlin.Unit;

// Platform transfer only. Durable queue decisions stay in the packaged TypeScript reducer.
@OptIn(markerClass = UnstableApi.class)
final class DownloadTransfer {
    private static final AtomicLong processes = new AtomicLong();
    private final Context context;
    private final OfflineDownloads store;
    private final String jobId, processId;
    private final java.util.function.Consumer<OfflineDownloads.Job> progress;
    private volatile boolean cancelled, stopping, downloadStarted;
    private volatile Thread task;
    private volatile CacheWriter writer;
    private volatile Process muxing;
    private boolean siteFallback;
    private long progressAt;
    private static final long MAX_SITE_BYTES = 20L * 1024 * 1024 * 1024;
    private static final long CACHE_CHUNK_BYTES = 10L * 1024 * 1024;
    DownloadTransfer(Context context, String jobId, java.util.function.Consumer<OfflineDownloads.Job> progress) throws IOException {
        this.context = context.getApplicationContext(); this.store = OfflineDownloads.get(context); this.jobId = jobId; this.processId = "shravanam-download-" + processes.incrementAndGet(); this.progress = progress;
    }
    void cancel(boolean interrupted) { this.cancelTransfer(interrupted); }
    /** Only a site link that the person chose to download may ask yt-dlp when its page shows no media. */
    void siteFallback(boolean allowed) { this.siteFallback = allowed; }
    void run() throws DownloadFailure, InterruptedException {
        this.task = Thread.currentThread();
        File completed = null;
        String stage = "initialize";
        try {
            this.checkCancelled();
            OfflineDownloads.Job job = this.store.job(this.jobId);
            File directory = this.store.directory(this.jobId);
            if (!job.source.site) { YouTubeRuntime.initialize(this.context); FFmpeg.INSTANCE.init(this.context); }
            this.checkCancelled();
            stage = "transfer";
            DownloadProtocol.Facts formatFacts = new DownloadProtocol.Facts("0|0");
            if (job.source.site) {
                completed = this.siteFile(job, directory);
                stage = "verify-file";
            } else if (job.audioOnly) {
                completed = this.cacheAudio(job, directory);
                stage = "verify-file";
            } else {
                // Without a known stream length or a working ffmpeg the earlier yt-dlp transfer still saves the video.
                try { completed = this.cacheVideo(job, directory); stage = "verify-file"; }
                catch (Uncacheable unavailable) { PlaybackDiagnostics.record("download.video.cache.unavailable", this.processId + " yt-dlp downloads this video", unavailable); }
            }
            if (!job.source.site && !job.audioOnly && completed == null) {
                PlaybackDiagnostics.record("download.extract.start", this.processId + " audioOnly=" + job.audioOnly + " quality=" + job.quality);
                YoutubeDLResponse response;
                try { response = this.execute(this.request(job, directory, YouTubeRuntime.PRIMARY_CLIENT)); }
                catch (YoutubeDLException failure) {
                    this.checkCancelled();
                    if (this.downloadStarted) throw failure;
                    PlaybackDiagnostics.record("download.client.fallback", this.processId + " visionOS extraction unavailable; trying web_embedded", failure);
                    try { response = this.execute(this.request(job, directory, YouTubeRuntime.FALLBACK_CLIENT)); }
                    catch (YoutubeDLException fallback) { this.checkCancelled(); throw DownloadFailure.afterFallback(failure, fallback); }
                }
                PlaybackDiagnostics.record("download.extract.done", this.processId + " exit=" + response.getExitCode() + "\n" + response.getErr());
                this.checkCancelled();
                stage = "verify-file";
                for (String line : response.getOut().split("\\r?\\n")) {
                    if (line.startsWith(DownloadProtocol.FACTS)) formatFacts = new DownloadProtocol.Facts(line.substring(DownloadProtocol.FACTS.length()));
                    if (line.startsWith(DownloadProtocol.FILE)) {
                        completed = DownloadProtocol.completedFile(directory, job.source.key, DownloadProtocol.string(line.substring(DownloadProtocol.FILE.length())));
                    }
                }
            }
            if (completed == null) throw new IOException("No completed offline file was reported");
            stage = "verify-tracks";
            this.store.finishing(this.jobId);
            try (MetadataRetriever metadata = new MetadataRetriever.Builder(this.context, MediaItem.fromUri(Uri.fromFile(completed))).build()) {
                TrackGroupArray tracks = metadata.retrieveTrackGroups().get(30, TimeUnit.SECONDS);
                boolean audio = false;
                boolean video = false;
                int height = 0;
                double audioBitrateKbps = 0;
                for (int idx = 0; idx < tracks.length; idx++) {
                    audio |= tracks.get(idx).type == C.TRACK_TYPE_AUDIO; video |= tracks.get(idx).type == C.TRACK_TYPE_VIDEO;
                    for (int trackIdx = 0; trackIdx < tracks.get(idx).length; trackIdx++) {
                        Format format = tracks.get(idx).getFormat(trackIdx);
                        if (tracks.get(idx).type == C.TRACK_TYPE_VIDEO) height = Math.max(height, format.height);
                        if (tracks.get(idx).type == C.TRACK_TYPE_AUDIO && format.averageBitrate > 0) audioBitrateKbps = Math.max(audioBitrateKbps, format.averageBitrate / 1000.0);
                    }
                }
                if (!audio || (!job.audioOnly && !video)) throw new IOException("The completed file does not contain the requested media tracks");
                this.store.mediaFacts(this.jobId, height > 0 ? height : formatFacts.height, audioBitrateKbps > 0 ? audioBitrateKbps : formatFacts.audioBitrateKbps, formatFacts.duration);
            }
            this.checkCancelled();
            stage = "save-index";
            this.store.finish(this.jobId, "ready", "", completed);
            if (this.store.job(this.jobId).status.equals("ready")) PlaybackDiagnostics.record("download.ready", this.processId + " bytes=" + completed.length());
        } catch (Exception | LinkageError failure) {
            if (this.cancelled || this.stopping || failure instanceof InterruptedException || Thread.currentThread().isInterrupted()) {
                this.finishIndex(this.jobId, this.cancelled ? "cancelled" : "interrupted", "", null);
                throw new InterruptedException("Download stopped");
            }
            DownloadFailure issue = DownloadFailure.from(stage, failure);
            if (completed != null && !"save-index".equals(stage)) {
                try { this.store.quarantine(this.jobId, completed); }
                catch (IOException retained) { PlaybackDiagnostics.record("download.file.retain.failed", "Cannot move the failed output aside", retained); }
            }
            this.finishIndex(this.jobId, "failed", issue.code, null);
            throw issue;
        } finally {
            this.task = null;
        }
    }

    /** Media that the shared cache cannot save, for example a stream without a known length or tracks that ffmpeg cannot combine. The caller may use another transfer. */
    private static final class Uncacheable extends IOException { Uncacheable(String message) { super(message); } }

    /** One stream that a download fills into the shared cache: "audio" is the playback audio format, "video" the Watch video-only stream. */
    private static final class Part {
        final String name;
        YouTubeResolver.Stream stream;
        String key;
        long position;
        int refreshes;
        Part(String name, YouTubeResolver.Stream stream, String key) { this.name = name; this.stream = stream; this.key = key; }
        double done() { return (double) this.position / this.stream.length; }
    }

    // Audio uses the playback format and the shared cache. Bytes that playback already received are not transferred again.
    private File cacheAudio(OfflineDownloads.Job job, File directory) throws Exception {
        String videoId = job.source.key;
        YouTubeSource youtube = YouTubeSource.parse(job.source.url);
        MediaCache.filling(videoId, true);
        try {
            Part audio = this.audioPart(videoId, youtube);
            List<Part> parts = Collections.singletonList(audio);
            this.startFill(videoId, parts);
            this.fill(parts, videoId, youtube, 0);
            this.checkCancelled();
            this.store.finishing(this.jobId);
            File target = new File(directory, "yt_" + videoId + "." + audio.stream.extension);
            MediaCache.export(this.context, audio.key, audio.stream.length, target);
            File completed = DownloadProtocol.completedFile(directory, videoId, target.getPath());
            this.release(audio.key);
            PlaybackDiagnostics.record("download.audio.cache.done", this.processId + " bytes=" + completed.length());
            return completed;
        } finally { MediaCache.filling(videoId, false); }
    }

    // Video fills the playback audio stream and the Watch video-only stream of the selected quality into the shared cache. Watch playback
    // reads both while they fill, so one network transfer serves playback and the saved file. The file is one Matroska file that ffmpeg
    // combines from the cached tracks without re-encoding, like the yt-dlp merge.
    private File cacheVideo(OfflineDownloads.Job job, File directory) throws Exception {
        String videoId = job.source.key;
        YouTubeSource youtube = YouTubeSource.parse(job.source.url);
        File videoTrack = null, audioTrack = null;
        MediaCache.filling(videoId, true);
        try {
            Part video = this.videoPart(videoId, youtube, job.quality);
            Part audio = this.audioPart(videoId, youtube);
            List<Part> parts = Arrays.asList(video, audio);
            this.startFill(videoId, parts);
            this.fill(parts, videoId, youtube, job.quality);
            this.checkCancelled();
            this.store.finishing(this.jobId);
            videoTrack = new File(directory, "track-video." + video.stream.extension);
            audioTrack = new File(directory, "track-audio." + audio.stream.extension);
            MediaCache.export(this.context, video.key, video.stream.length, videoTrack);
            MediaCache.export(this.context, audio.key, audio.stream.length, audioTrack);
            // The exported tracks are complete; release cache entries that no playback reads before ffmpeg writes a third copy.
            this.release(video.key);
            this.release(audio.key);
            File target = new File(directory, "yt_" + videoId + ".mkv");
            this.mux(videoTrack, audioTrack, target);
            File completed = DownloadProtocol.completedFile(directory, videoId, target.getPath());
            PlaybackDiagnostics.record("download.video.cache.done", this.processId + " bytes=" + completed.length() + " format=" + video.stream.formatId + "+" + audio.stream.formatId);
            return completed;
        } finally {
            MediaCache.filling(videoId, false);
            if (videoTrack != null && videoTrack.exists() && !videoTrack.delete()) PlaybackDiagnostics.record("download.track.cleanup.failed", "Cannot remove the exported video track");
            if (audioTrack != null && audioTrack.exists() && !audioTrack.delete()) PlaybackDiagnostics.record("download.track.cleanup.failed", "Cannot remove the exported audio track");
        }
    }

    private Part audioPart(String videoId, YouTubeSource youtube) throws Exception {
        YouTubeResolver.Stream stream = MediaCache.remembered(videoId);
        if (stream == null || MediaCache.key(videoId, stream) == null || stream.extension.isEmpty()) stream = YouTubeResolver.resolve(this.context, youtube, this.processId);
        String key = MediaCache.key(videoId, stream);
        if (key == null || stream.extension.isEmpty()) throw new Uncacheable("The audio stream has no known length or container");
        MediaCache.remember(videoId, stream);
        MediaCache.describe(this.context, key, stream.title);
        return new Part("audio", stream, key);
    }

    private Part videoPart(String videoId, YouTubeSource youtube, int height) throws Exception {
        YouTubeResolver.Stream stream = MediaCache.rememberedVideo(videoId, height);
        if (stream == null || MediaCache.key(videoId, stream) == null || stream.extension.isEmpty()) stream = YouTubeResolver.resolveVideo(this.context, youtube, this.processId, height);
        String key = MediaCache.key(videoId, stream);
        if (key == null || stream.extension.isEmpty()) throw new Uncacheable("The video stream has no known length or container");
        MediaCache.rememberVideo(videoId, height, stream);
        return new Part("video", stream, key);
    }

    // Playback that writes the same keys reopens as a cache reader, so only this download writes them from now on.
    private void startFill(String fillId, List<Part> parts) throws IOException {
        if (PlaybackService.instance != null) PlaybackService.instance.caching.cacheFillStarted(fillId);
        NativeVideoActivity.cacheFillStarted(fillId);
        this.store.title(this.jobId, parts.get(0).stream.title);
        long reused = 0;
        StringBuilder formats = new StringBuilder();
        for (Part part : parts) { reused += MediaCache.cached(this.context, part.key, part.stream.length); formats.append(formats.length() == 0 ? "" : "+").append(part.stream.formatId); }
        this.store.reused(this.jobId, reused);
        PlaybackDiagnostics.record("download.cache.start", this.processId + " format=" + formats + " reused=" + reused);
    }

    // Fills every part in 10 MiB ranges; with two parts the one that is further behind goes first, so Watch finds both tracks early.
    // Ranges that playback or an earlier attempt cached are skipped. Signed addresses expire; a fresh address of the same format keeps its key.
    private void fill(List<Part> parts, String videoId, YouTubeSource youtube, int height) throws Exception {
        for (int pass = 1; ; pass++) {
            for (Part part : parts) part.position = 0;
            while (true) {
                this.checkCancelled();
                Part next = null;
                for (Part part : parts) if (part.position < part.stream.length && (next == null || part.done() < next.done())) next = part;
                if (next == null) break;
                long length = Math.min(CACHE_CHUNK_BYTES, next.stream.length - next.position);
                try { this.fillRange(next, length, parts); next.position += length; }
                catch (HttpDataSource.InvalidResponseCodeException expired) {
                    if (++next.refreshes >= 3 || this.cancelled || this.stopping) throw expired;
                    PlaybackDiagnostics.record("download.cache.refresh", this.processId + " " + next.name + " HTTP " + expired.responseCode + "; resolving a fresh stream", expired);
                    if (next.name.equals("video")) { MediaCache.forgetVideo(videoId, height); next.stream = this.videoPart(videoId, youtube, height).stream; }
                    else { MediaCache.forget(videoId); next.stream = this.audioPart(videoId, youtube).stream; }
                    String key = MediaCache.key(videoId, next.stream);
                    // Another format starts its own cache entry from the beginning.
                    if (!next.key.equals(key)) { next.key = key; next.position = 0; }
                }
            }
            boolean complete = true;
            for (Part part : parts) complete &= MediaCache.complete(this.context, part.key, part.stream.length);
            if (complete) return;
            // Playback may have held a range while it reopened as a cache reader. The next pass transfers only what is still missing.
            if (pass >= 3) throw new IOException("The cached media is incomplete");
            PlaybackDiagnostics.record("download.cache.retry", this.processId + " pass=" + pass + " filling ranges that were busy");
            Thread.sleep(1000);
        }
    }

    private void fillRange(Part part, long length, List<Part> parts) throws Exception {
        androidx.media3.datasource.cache.CacheDataSource source = MediaCache.writer(this.context, new DefaultDataSource.Factory(this.context, YouTubeHttp.factory(part.stream.headers, "download." + part.name)));
        DataSpec request = new DataSpec.Builder().setUri(part.stream.url).setKey(part.key).setPosition(part.position).setLength(length).build();
        this.writer = new CacheWriter(source, request, null, (requested, cached, added) -> this.cacheProgress(parts));
        try { this.writer.cache(); }
        finally { this.writer = null; }
    }

    /** Deletes the cache entry unless playback still reads it; a reading entry stays until the LRU limit evicts it. */
    private void release(String key) {
        PlaybackService playback = PlaybackService.instance;
        if ((playback == null || !playback.caching.readingCache(key)) && !NativeVideoActivity.readingCache(key)) MediaCache.remove(this.context, key);
    }

    // Combines the exported tracks with the packaged ffmpeg of the extractor runtime. Streams are copied, not re-encoded.
    private void mux(File video, File audio, File target) throws Exception {
        this.checkCancelled();
        File part = new File(target.getPath() + ".part");
        if (part.exists() && !part.delete()) throw new IOException("Cannot replace an incomplete video file");
        File packages = new File(this.context.getNoBackupFilesDir(), "youtubedl-android/packages");
        ProcessBuilder builder = new ProcessBuilder(new File(this.context.getApplicationInfo().nativeLibraryDir, "libffmpeg.so").getPath(), "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
            "-i", video.getPath(), "-i", audio.getPath(), "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-f", "matroska", part.getPath()).redirectErrorStream(true);
        builder.environment().put("LD_LIBRARY_PATH", new File(packages, "ffmpeg/usr/lib").getPath() + ":" + new File(packages, "python/usr/lib").getPath());
        PlaybackDiagnostics.record("download.video.mux.start", this.processId + " video=" + video.length() + " audio=" + audio.length());
        final Process process;
        try { process = builder.start(); }
        catch (IOException failure) { Uncacheable unavailable = new Uncacheable("Cannot start ffmpeg"); unavailable.initCause(failure); throw unavailable; }
        this.muxing = process;
        StringBuilder log = new StringBuilder();
        Thread reader = new Thread(() -> {
            try (java.io.InputStream output = process.getInputStream()) {
                byte[] buffer = new byte[4096];
                for (int read; (read = output.read(buffer)) >= 0; ) synchronized (log) { if (log.length() < 4096) log.append(new String(buffer, 0, read, java.nio.charset.StandardCharsets.UTF_8)); }
            } catch (IOException closed) { /* The process ended or was stopped. */ }
        }, "shravanam-mux-output");
        reader.start();
        try {
            while (!process.waitFor(250, TimeUnit.MILLISECONDS)) this.checkCancelled();
        } catch (InterruptedException stopped) {
            process.destroy();
            if (part.exists() && !part.delete()) PlaybackDiagnostics.record("download.video.mux.cleanup.failed", "Cannot remove an incomplete video file");
            throw stopped;
        } finally { this.muxing = null; }
        reader.join(2000);
        String output; synchronized (log) { output = log.toString(); }
        if (process.exitValue() != 0 || !part.isFile() || part.length() == 0) {
            PlaybackDiagnostics.record("download.video.mux.failed", this.processId + " exit=" + process.exitValue() + "\n" + output);
            if (part.exists() && !part.delete()) PlaybackDiagnostics.record("download.video.mux.cleanup.failed", "Cannot remove an incomplete video file");
            throw new Uncacheable("Cannot combine the video and audio tracks");
        }
        if (target.exists() && !target.delete()) throw new IOException("Cannot replace the previous offline video");
        if (!part.renameTo(target)) throw new IOException("Cannot save the offline video file");
    }

    // A site recording is one HTTPS file, or HTTP when SiteMedia found that the site has no working HTTPS. The page is read again for a fresh
    // media address. The file fills the shared cache under the site recording key, so playback of the same page reads these bytes and a
    // stopped download resumes from the cached ranges.
    private File siteFile(OfflineDownloads.Job job, File directory) throws Exception {
        SiteMedia.Source source = SiteMedia.parse(this.context, job.source.url);
        if (source == null || !source.id.equals(job.source.id)) throw new IOException("The site parsers no longer accept this recording");
        SiteMedia.Stream stream = SiteMedia.resolve(this.context, source, () -> this.cancelled || this.stopping || Thread.currentThread().isInterrupted(), this.siteFallback);
        if (stream.title != null && !stream.title.isEmpty()) this.store.title(this.jobId, stream.title);
        String key = MediaCache.siteKey(source.id);
        if (key == null) throw new IOException("Invalid site recording key");
        MediaCache.describe(this.context, key, stream.title);
        File previousPart = new File(directory, "media.part");
        if (previousPart.exists() && !previousPart.delete()) PlaybackDiagnostics.record("download.site.cleanup.failed", "Cannot remove the partial file of an earlier version");
        MediaCache.filling(source.id, true);
        try {
            if (PlaybackService.instance != null) PlaybackService.instance.caching.cacheFillStarted(source.id);
            long known = MediaCache.length(this.context, key);
            this.store.reused(this.jobId, known > 0 ? MediaCache.cached(this.context, key, known) : 0);
            String[] contentType = { null };
            boolean[] tooLarge = { false };
            long length;
            for (int pass = 1; ; pass++) {
                this.checkCancelled();
                androidx.media3.datasource.cache.CacheDataSource media = MediaCache.writer(this.context, new DefaultDataSource.Factory(this.context, YouTubeHttp.factory(stream.headers, "download.site")));
                DataSpec request = new DataSpec.Builder().setUri(stream.url).setKey(key).build();
                this.writer = new CacheWriter(media, request, null, (total, cached, added) -> {
                    if (total > MAX_SITE_BYTES) { tooLarge[0] = true; CacheWriter active = this.writer; if (active != null) active.cancel(); return; }
                    if (contentType[0] == null) contentType[0] = header(media.getResponseHeaders(), "Content-Type");
                    long now = android.os.SystemClock.elapsedRealtime();
                    if (now - this.progressAt >= 500) { this.progressAt = now; this.siteProgress(cached, Math.max(0, total)); }
                });
                try { this.writer.cache(); }
                catch (java.io.InterruptedIOException stopped) {
                    if (!tooLarge[0]) throw stopped;
                    MediaCache.remove(this.context, key);
                    throw new IOException("The recording is larger than 20 GiB");
                }
                finally { this.writer = null; }
                length = MediaCache.length(this.context, key);
                if (MediaCache.complete(this.context, key, length)) break;
                if (pass >= 3) throw new IOException("The site closed the connection before the end of the file");
                PlaybackDiagnostics.record("download.cache.retry", this.processId + " pass=" + pass + " filling site ranges that were busy");
                Thread.sleep(1000);
            }
            this.siteProgress(length, length);
            this.checkCancelled();
            String extension = stream.extension != null ? stream.extension : SiteMedia.extension(this.context, stream.url, contentType[0]);
            if (extension == null) throw new IOException("The site file has no known audio or video type");
            this.store.finishing(this.jobId);
            File target = new File(directory, "media." + extension);
            if (target.exists()) this.store.quarantine(this.jobId, target);
            MediaCache.export(this.context, key, length, target);
            File completed = DownloadProtocol.completedFile(directory, job.source.key, target.getPath());
            this.release(key);
            return completed;
        } finally { MediaCache.filling(source.id, false); }
    }

    private static String header(Map<String, List<String>> headers, String name) {
        if (headers == null) return null;
        for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
            if (entry.getKey() != null && entry.getKey().toLowerCase(Locale.ROOT).equals(name.toLowerCase(Locale.ROOT)) && entry.getValue() != null && !entry.getValue().isEmpty()) return entry.getValue().get(0);
        }
        return null;
    }

    private void siteProgress(long written, long total) {
        try {
            this.store.progress(this.jobId, new DownloadProtocol.Progress("downloading|" + written + "|" + total + "|0|0|site"));
            OfflineDownloads.Job current = this.store.job(this.jobId); if (current != null) this.progress.accept(current);
        } catch (Exception failure) { PlaybackDiagnostics.record("download.progress.invalid", "Ignored an invalid site progress record", failure); }
    }

    private void cacheProgress(List<Part> parts) {
        if (this.cancelled || this.stopping) return;
        long now = android.os.SystemClock.elapsedRealtime();
        if (now - this.progressAt < 250) return;
        this.progressAt = now;
        try {
            long cached = 0, total = 0;
            StringBuilder formats = new StringBuilder();
            for (Part part : parts) { cached += MediaCache.cached(this.context, part.key, part.stream.length); total += part.stream.length; formats.append(formats.length() == 0 ? "" : "+").append(part.stream.formatId); }
            this.store.progress(this.jobId, new DownloadProtocol.Progress("downloading|" + cached + "|" + total + "|0|0|" + formats));
            OfflineDownloads.Job current = this.store.job(this.jobId); if (current != null) this.progress.accept(current);
        } catch (Exception failure) { PlaybackDiagnostics.record("download.progress.invalid", "Ignored an invalid cache progress record", failure); }
    }

    private void output(String line) {
        try {
            if (line.startsWith(DownloadProtocol.TITLE)) this.store.title(this.jobId, DownloadProtocol.string(line.substring(DownloadProtocol.TITLE.length())));
            else if (line.startsWith(DownloadProtocol.PROGRESS)) {
                DownloadProtocol.Progress update = new DownloadProtocol.Progress(line.substring(DownloadProtocol.PROGRESS.length()));
                if (update.downloaded > 0) this.downloadStarted = true;
                this.store.progress(this.jobId, update);
            }
            else if (line.startsWith(DownloadProtocol.FINISH)) this.store.finishing(this.jobId);
            OfflineDownloads.Job current = this.store.job(this.jobId); if (current != null) this.progress.accept(current);
        } catch (Exception failure) { PlaybackDiagnostics.record("download.progress.invalid", "Ignored an invalid structured progress record", failure); }
    }

    private YoutubeDLRequest request(OfflineDownloads.Job job, File directory, String client) {
        YoutubeDLRequest request = new YoutubeDLRequest(job.source.url);
        YouTubeRuntime.configure(request, client);
        for (String option : new String[] { "--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-playlist", "--no-check-formats", "--no-write-info-json", "--no-write-playlist-metafiles", "--no-write-thumbnail", "--no-write-subs", "--no-write-auto-subs", "--no-mtime", "--continue", "--part", "--newline", "--progress", "--no-simulate" }) request.addOption(option);
        String[] previousOutput = directory.list((folder, name) -> name.startsWith("media."));
        String output = previousOutput != null && previousOutput.length > 0 ? "media.%(ext)s" : "yt_%(id)s.%(ext)s";
        request.addOption("--socket-timeout", "15").addOption("--retries", "2").addOption("--fragment-retries", "2").addOption("--extractor-retries", "1")
            .addOption("--match-filter", "!is_live & !is_upcoming").addOption("-f", DownloadProtocol.format(job.audioOnly, job.quality)).addOption("-o", new File(directory, output).getPath())
            .addOption("--print", "before_dl:" + DownloadProtocol.TITLE + "%(title)j").addOption("--print", "after_move:" + DownloadProtocol.FILE + "%(filepath)j").addOption("--print", "after_move:" + DownloadProtocol.FACTS + "%(height)s|%(abr)s|%(duration)s")
            .addOption("--progress-template", "download:" + DownloadProtocol.PROGRESS + "%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s|%(progress.eta)s|%(progress.speed)s|%(info.format_id)s")
            .addOption("--progress-template", "postprocess:" + DownloadProtocol.FINISH + "%(progress.status)s").addOption("--progress-delta", "0.5");
        if (job.audioOnly) request.addOption("--extract-audio").addOption("--audio-format", "best");
        else request.addOption("--merge-output-format", "mkv").addOption("-S", "res:" + job.quality + ",vcodec:h264,acodec:aac");
        if (PlaybackDiagnostics.enabled(this.context)) request.addOption("--verbose");
        return request;
    }

    private YoutubeDLResponse execute(YoutubeDLRequest request) throws Exception {
        this.checkCancelled();
        return YoutubeDL.INSTANCE.execute(request, this.processId, false, (progress, eta, line) -> {
            if (!this.cancelled && !this.stopping) this.output(line);
            return Unit.INSTANCE;
        });
    }

    private void finishIndex(String id, String status, String error, File file) {
        try { this.store.finish(id, status, error, file); }
        catch (IOException failure) { PlaybackDiagnostics.record("download.index.failed", "Cannot save transfer state", failure); }
    }

    private void checkCancelled() throws InterruptedException { if (this.cancelled || this.stopping || Thread.currentThread().isInterrupted()) throw new InterruptedException("Transfer cancelled"); }

    private void cancelTransfer(boolean interrupted) {
        if (this.cancelled || this.stopping) return;
        this.cancelled = !interrupted;
        this.stopping = interrupted;
        Thread worker = this.task;
        if (worker == null) return;
        CacheWriter cacheWriter = this.writer;
        if (cacheWriter != null) cacheWriter.cancel();
        Process mux = this.muxing;
        if (mux != null) mux.destroy();
        String process = this.processId;
        new Thread(() -> {
            try { YoutubeDL.INSTANCE.destroyProcessById(process); }
            catch (Exception | LinkageError failure) { PlaybackDiagnostics.record("download.process.cancel.failed", "The worker will still be interrupted", failure); }
            finally { if (this.task == worker) worker.interrupt(); }
        }, "shravanam-cancel-download").start();
    }


}

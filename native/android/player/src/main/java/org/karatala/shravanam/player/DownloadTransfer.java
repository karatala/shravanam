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
    private volatile java.net.HttpURLConnection connection;
    private boolean siteFallback;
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
                PlaybackDiagnostics.record("download.extract.start", this.processId + " audioOnly=" + job.audioOnly + " quality=" + job.quality);
                YoutubeDLResponse response;
                try { response = this.execute(this.request(job, directory, YouTubeRuntime.PRIMARY_CLIENT)); }
                catch (YoutubeDLException failure) {
                    this.checkCancelled();
                    if (this.downloadStarted) throw failure;
                    PlaybackDiagnostics.record("download.client.fallback", this.processId + " visionOS extraction unavailable; trying web_embedded", failure);
                    response = this.execute(this.request(job, directory, YouTubeRuntime.FALLBACK_CLIENT));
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
                this.store.mediaFacts(this.jobId, height > 0 ? height : formatFacts.height, audioBitrateKbps > 0 ? audioBitrateKbps : formatFacts.audioBitrateKbps);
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

    // Audio uses the playback format and the shared cache. Bytes that playback already received are not transferred again.
    private File cacheAudio(OfflineDownloads.Job job, File directory) throws Exception {
        String videoId = job.source.key;
        YouTubeSource youtube = YouTubeSource.parse(job.source.url);
        MediaCache.filling(videoId, true);
        try {
            YouTubeResolver.Stream stream = MediaCache.remembered(videoId);
            if (stream == null || MediaCache.key(videoId, stream) == null) stream = YouTubeResolver.resolve(this.context, youtube, this.processId);
            for (int attempt = 1; ; attempt++) {
                this.checkCancelled();
                String key = MediaCache.key(videoId, stream);
                if (key == null || stream.extension.isEmpty()) throw new IOException("The audio stream has no known length or container");
                MediaCache.remember(videoId, stream);
                if (PlaybackService.instance != null) PlaybackService.instance.cacheFillStarted(videoId);
                this.store.title(this.jobId, stream.title);
                this.store.reused(this.jobId, MediaCache.cached(this.context, key, stream.length));
                final YouTubeResolver.Stream selected = stream;
                androidx.media3.datasource.cache.CacheDataSource source = MediaCache.writer(this.context, new DefaultDataSource.Factory(this.context, YouTubeHttp.factory(stream.headers, "download.audio")));
                PlaybackDiagnostics.record("download.audio.cache.start", this.processId + " attempt=" + attempt + " format=" + stream.formatId + " length=" + stream.length);
                try {
                    // YouTube serves bounded range requests faster than one request for the whole file.
                    for (long position = 0; position < stream.length; position += CACHE_CHUNK_BYTES) {
                        DataSpec request = new DataSpec.Builder().setUri(stream.url).setKey(key).setPosition(position).setLength(Math.min(CACHE_CHUNK_BYTES, stream.length - position)).build();
                        this.writer = new CacheWriter(source, request, null, (length, cached, added) -> this.cacheProgress(selected, key));
                        this.writer.cache();
                        this.checkCancelled();
                    }
                    break;
                }
                catch (HttpDataSource.InvalidResponseCodeException expired) {
                    // Signed stream addresses expire. A fresh address for the same format keeps the same cache key.
                    if (attempt >= 3 || this.cancelled || this.stopping) throw expired;
                    PlaybackDiagnostics.record("download.audio.refresh", this.processId + " HTTP " + expired.responseCode + "; resolving a fresh stream", expired);
                    MediaCache.forget(videoId);
                    stream = YouTubeResolver.resolve(this.context, youtube, this.processId);
                }
                finally { this.writer = null; }
            }
            this.checkCancelled();
            String key = MediaCache.key(videoId, stream);
            this.store.finishing(this.jobId);
            File target = new File(directory, "yt_" + videoId + "." + stream.extension);
            MediaCache.export(this.context, key, stream.length, target);
            File completed = DownloadProtocol.completedFile(directory, videoId, target.getPath());
            if (PlaybackService.instance == null || !PlaybackService.instance.readingCache(key)) MediaCache.remove(this.context, key);
            PlaybackDiagnostics.record("download.audio.cache.done", this.processId + " bytes=" + completed.length());
            return completed;
        } finally { MediaCache.filling(videoId, false); }
    }

    // A site recording is one HTTPS file, or HTTP when SiteMedia found that the site has no working HTTPS. The page is read again for a fresh media address; a partial file resumes when the site supports ranges.
    private File siteFile(OfflineDownloads.Job job, File directory) throws Exception {
        SiteMedia.Source source = SiteMedia.parse(this.context, job.source.url);
        if (source == null || !source.id.equals(job.source.id)) throw new IOException("The site parsers no longer accept this recording");
        SiteMedia.Stream stream = SiteMedia.resolve(this.context, source, () -> this.cancelled || this.stopping || Thread.currentThread().isInterrupted(), this.siteFallback);
        if (stream.title != null && !stream.title.isEmpty()) this.store.title(this.jobId, stream.title);
        File part = new File(directory, "media.part");
        long offset = part.isFile() ? part.length() : 0;
        String contentType;
        java.net.HttpURLConnection request = (java.net.HttpURLConnection) new java.net.URL(stream.url).openConnection();
        this.connection = request;
        try {
            request.setInstanceFollowRedirects(false); request.setUseCaches(false); request.setConnectTimeout(30000); request.setReadTimeout(30000);
            request.setRequestProperty("User-Agent", "Mozilla/5.0 Shravanam");
            for (java.util.Map.Entry<String, String> header : stream.headers.entrySet()) request.setRequestProperty(header.getKey(), header.getValue());
            if (offset > 0) request.setRequestProperty("Range", "bytes=" + offset + "-");
            int status = request.getResponseCode();
            contentType = request.getContentType();
            String range = request.getHeaderField("Content-Range");
            boolean complete = status == 416 && offset > 0;
            if (!complete && status != 200 && status != 206) throw new IOException("The site answered " + status);
            boolean append = status == 206 && offset > 0 && range != null && range.startsWith("bytes " + offset + "-");
            if (status == 206 && !append) throw new IOException("The site returned an unexpected part of the file");
            if (!complete) {
                long start = append ? offset : 0, length = request.getContentLengthLong(), total = length >= 0 ? start + length : 0, written = start, reported = 0;
                if (total > MAX_SITE_BYTES) throw new IOException("The recording is larger than 20 GiB");
                try (java.io.InputStream input = request.getInputStream(); java.io.FileOutputStream output = new java.io.FileOutputStream(part, append)) {
                    byte[] buffer = new byte[65536];
                    for (int count; (count = input.read(buffer)) >= 0; ) {
                        this.checkCancelled();
                        written += count;
                        if (written > MAX_SITE_BYTES) throw new IOException("The recording is larger than 20 GiB");
                        output.write(buffer, 0, count);
                        long now = android.os.SystemClock.elapsedRealtime();
                        if (now - reported >= 500) { reported = now; this.siteProgress(written, total); }
                    }
                }
                if (total > 0 && written != total) throw new IOException("The site closed the connection before the end of the file");
                this.siteProgress(written, Math.max(total, written));
            }
        } finally { this.connection = null; request.disconnect(); }
        this.checkCancelled();
        String extension = stream.extension != null ? stream.extension : SiteMedia.extension(this.context, stream.url, contentType);
        if (extension == null) throw new IOException("The site file has no known audio or video type");
        this.store.finishing(this.jobId);
        File target = new File(directory, "media." + extension);
        if (target.exists()) this.store.quarantine(this.jobId, target);
        if (!part.renameTo(target)) throw new IOException("Cannot save the downloaded file");
        return DownloadProtocol.completedFile(directory, job.source.key, target.getPath());
    }

    private void siteProgress(long written, long total) {
        try {
            this.store.progress(this.jobId, new DownloadProtocol.Progress("downloading|" + written + "|" + total + "|0|0|site"));
            OfflineDownloads.Job current = this.store.job(this.jobId); if (current != null) this.progress.accept(current);
        } catch (Exception failure) { PlaybackDiagnostics.record("download.progress.invalid", "Ignored an invalid site progress record", failure); }
    }

    private void cacheProgress(YouTubeResolver.Stream stream, String key) {
        if (this.cancelled || this.stopping) return;
        try {
            long cached = MediaCache.cached(this.context, key, stream.length);
            this.store.progress(this.jobId, new DownloadProtocol.Progress("downloading|" + cached + "|" + stream.length + "|0|0|" + stream.formatId));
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
            .addOption("--print", "before_dl:" + DownloadProtocol.TITLE + "%(title)j").addOption("--print", "after_move:" + DownloadProtocol.FILE + "%(filepath)j").addOption("--print", "after_move:" + DownloadProtocol.FACTS + "%(height)s|%(abr)s")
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
        java.net.HttpURLConnection site = this.connection;
        if (site != null) new Thread(site::disconnect, "shravanam-cancel-site").start();
        String process = this.processId;
        new Thread(() -> {
            try { YoutubeDL.INSTANCE.destroyProcessById(process); }
            catch (Exception | LinkageError failure) { PlaybackDiagnostics.record("download.process.cancel.failed", "The worker will still be interrupted", failure); }
            finally { if (this.task == worker) worker.interrupt(); }
        }, "shravanam-cancel-download").start();
    }


}

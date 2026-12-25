package org.karatala.shravanam.player;

import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import com.getcapacitor.JSObject;
import org.json.JSONObject;
import org.json.JSONArray;

/** Prepares the stream address of the next queued YouTube recording. PlaybackService creates it. Its state belongs to the main thread unless a method says otherwise. */
@OptIn(markerClass = UnstableApi.class)
final class StreamPreload {
    private final PlaybackService service;
    boolean preloadNext = true;
    String preloadId;
    private java.util.concurrent.Future<?> preloadTask;
    private Runnable preloadTimeout;
    private volatile PreparedStream preparedStream;
    /** The stream address of the next queued YouTube recording. It stays in memory only. */
    private static final class PreparedStream {
        final String id; final YouTubeResolver.Stream stream; final long at = android.os.SystemClock.elapsedRealtime();
        PreparedStream(String id, YouTubeResolver.Stream stream) { this.id = id; this.stream = stream; }
    }

    StreamPreload(PlaybackService service) { this.service = service; }

    /** Reads the stream address of the next queued YouTube recording shortly before the current one ends, so it starts without a long wait. A failure is only logged: opening the recording asks again. */
    void checkPreload() {
        if (!this.preloadNext || this.service.resolvingYouTube || this.service.openingFile || this.service.current == null || !this.service.player.isPlaying() || !this.service.queue.hasPlaylist() || "one".equals(this.service.queue.repeat)) return;
        long duration = this.service.player.getDuration();
        if (duration <= 0) return;
        double remaining = Math.max(0, duration - this.service.player.getCurrentPosition()) / 1000.0 / Math.max(0.1, this.service.player.getPlaybackParameters().speed);
        try {
            if (!Boolean.TRUE.equals(this.service.mode(new JSObject().put("type", "preload").put("remaining", remaining)))) return;
            JSONArray sequence = this.service.queue.playlistSequence(1);
            JSONObject item = sequence.length() == 0 ? null : this.service.queue.playlistItems.optJSONObject(sequence.optInt(0, -1));
            String url = item == null ? "" : item.optString("url");
            if (url.isEmpty()) return;
            YouTubeSource source;
            try { source = YouTubeSource.parse(url); } catch (IllegalArgumentException site) { return; }
            if (source.id.equals(this.service.current.id) || source.id.equals(this.preloadId)) return;
            this.cancelPreload();
            this.preloadId = source.id;
            String processId = "shravanam-preload-" + PlaybackService.youtubeJobs.incrementAndGet();
            this.preloadTask = this.service.youtubeWorker.submit(() -> {
                try {
                    if (OfflineDownloads.get(this.service).ready(source.id, false, null) != null) return;
                    this.preparedStream = new PreparedStream(source.id, YouTubeResolver.resolve(this.service, source, processId));
                    PlaybackDiagnostics.record("youtube.preload.ready", processId);
                } catch (Exception failure) { PlaybackDiagnostics.record("youtube.preload.failed", processId, failure); }
            });
            java.util.concurrent.Future<?> task = this.preloadTask;
            this.preloadTimeout = () -> task.cancel(true);
            this.service.handler.postDelayed(this.preloadTimeout, 60000);
        } catch (RuntimeException failure) { PlaybackDiagnostics.record("youtube.preload.failed", "The next recording opens in the usual way", failure); }
    }

    void cancelPreload() {
        if (this.preloadTimeout != null) this.service.handler.removeCallbacks(this.preloadTimeout);
        if (this.preloadTask != null) this.preloadTask.cancel(true);
        this.preloadTimeout = null; this.preloadTask = null; this.preloadId = null; this.preparedStream = null;
    }

    /** Runs on the YouTube worker, after a preload of the same recording has finished. Returns the prepared stream once. */
    YouTubeResolver.Stream takePrepared(String id) {
        PreparedStream prepared = this.preparedStream;
        this.preparedStream = null;
        return prepared != null && prepared.id.equals(id) && android.os.SystemClock.elapsedRealtime() - prepared.at < 30 * 60 * 1000 ? prepared.stream : null;
    }
}

package org.karatala.shravanam.player;

import androidx.annotation.OptIn;
import androidx.media3.common.MediaItem;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultDataSource;

/** The shared audio cache of the opened stream, and the start of an audio save after real listening. PlaybackService creates it. Its state belongs to the main thread unless a method says otherwise. */
@OptIn(markerClass = UnstableApi.class)
final class PlaybackCache {
    private final PlaybackService service;
    // Shared cache state of the opened YouTube or site audio stream. Playback writes to the cache until a download fills the same key.
    // cacheFillId is the YouTube video ID or the site recording ID that a download marks with MediaCache.filling.
    java.util.Map<String, String> cacheHeaders;
    private String cacheStage = "youtube.audio";
    String cacheFillId;
    volatile String cacheKey;
    boolean cacheWriting;
    /** The opened stream has only its cached part: its site did not answer. */
    private boolean savedOnly;
    private String audioSaveVideoId = "";
    private long audioSaveListenedMs;
    private long audioSaveCheckedAt;
    /** The selection whose site recording saves its audio after listening, or -1. */
    private long audioSaveSiteVersion = -1;

    PlaybackCache(PlaybackService service) { this.service = service; }

    androidx.media3.exoplayer.source.MediaSource cachedAudioSource(MediaItem item, java.util.Map<String, String> headers, String stage, String key, String fillId) {
        DataSource.Factory upstream = new DefaultDataSource.Factory(this.service, YouTubeHttp.factory(headers, stage));
        this.cacheHeaders = headers;
        this.cacheStage = stage;
        this.cacheFillId = fillId;
        this.cacheKey = key;
        this.cacheWriting = false;
        this.savedOnly = false;
        if (key != null) {
            try { this.cacheWriting = !MediaCache.filling(fillId); upstream = MediaCache.factory(this.service, upstream, this.cacheWriting); }
            catch (java.io.IOException | RuntimeException failure) { PlaybackDiagnostics.record("cache.open.failed", "Streaming without the shared cache", failure); this.cacheKey = null; this.cacheWriting = false; }
        }
        return new DefaultMediaSourceFactory(this.service).setDataSourceFactory(upstream).createMediaSource(item);
    }

    /** Plays cached audio without its site. A missing part ends playback with an error at that position, and Play then asks the site again. */
    androidx.media3.exoplayer.source.MediaSource savedAudioSource(MediaItem item, String key, String fillId) throws java.io.IOException {
        this.cacheHeaders = null;
        this.cacheFillId = fillId;
        this.cacheKey = key;
        this.cacheWriting = false;
        this.savedOnly = true;
        return new DefaultMediaSourceFactory(this.service).setDataSourceFactory(MediaCache.factory(this.service, androidx.media3.datasource.PlaceholderDataSource.FACTORY, false)).createMediaSource(item);
    }
    /** Playback stopped because the next part is not in the cache. */
    boolean stoppedAtGap() { return this.savedOnly && this.cacheKey != null; }

    String cacheKey() { return this.cacheKey; }
    boolean readingCache(String key) { return key.equals(this.cacheKey); }

    // A download fills the key of the opened stream. Reopen playback as a reader at the same position, so only the download writes these bytes.
    void cacheFillStarted(String fillId) {
        this.service.handler.post(() -> {
            if (this.service.destroyed || !this.cacheWriting || this.cacheHeaders == null || this.cacheKey == null || this.service.resolvingYouTube || this.service.current == null || !this.service.offlineDownload.isEmpty()) return;
            MediaItem item = this.service.player.getCurrentMediaItem();
            if (item == null || !fillId.equals(this.cacheFillId)) return;
            long position = Math.max(0, this.service.player.getCurrentPosition());
            boolean play = this.service.player.getPlayWhenReady();
            this.service.changingMedia = true;
            try {
                ((ExoPlayer) this.service.player).setMediaSource(this.cachedAudioSource(item, this.cacheHeaders, this.cacheStage, this.cacheKey, fillId), position);
                this.service.applyAudioRate();
                this.service.player.prepare();
                this.service.player.setPlayWhenReady(play);
                PlaybackDiagnostics.record("cache.playback.reader", "Playback reads the shared cache while the download fills it");
            } catch (RuntimeException failure) { PlaybackDiagnostics.record("cache.playback.reader.failed", "Playback keeps its current source", failure); }
            finally { this.service.changingMedia = false; }
        });
    }

    // Save Audio starts after real listening, so a recording that was only opened does not start a full download.
    // A start from a headset or the notification after the app was closed does not save.
    void armAudioSave(String url) {
        boolean saves = this.service.resuming == null || this.service.interfaceCommand, site = false; String videoId = "";
        // The canonical address of a site recording is known only after its page is read.
        try { videoId = YouTubeSource.parse(url).videoId; } catch (IllegalArgumentException other) { site = this.service.resolvingYouTube; }
        this.audioSaveVideoId = saves ? videoId : "";
        this.audioSaveSiteVersion = saves && site ? this.service.selectionVersion : -1;
        this.audioSaveListenedMs = 0;
        this.audioSaveCheckedAt = android.os.SystemClock.elapsedRealtime();
    }

    private void checkSiteAudioSave(long elapsed) {
        try {
            MediaFile file = this.service.current;
            if (this.audioSaveSiteVersion != this.service.selectionVersion) { this.audioSaveSiteVersion = -1; return; }
            if (this.service.resolvingYouTube || file == null || !file.site || !this.service.player.isPlaying()) return;
            this.audioSaveListenedMs += Math.max(0, Math.min(elapsed, 10000));
            if (this.audioSaveListenedMs < MediaCache.saveAfterMs(this.service)) return;
            this.audioSaveSiteVersion = -1;
            if (!this.service.offlineDownload.isEmpty()) return;
            String url = file.uri.toString();
            // The queue reads the site parsers again; keep that work off the playback thread.
            new Thread(() -> {
                try {
                    OfflineDownloads store = OfflineDownloads.get(this.service);
                    OfflineDownloads.Source source = OfflineDownloads.Source.of(url);
                    if (!store.autoAudio() || !MediaCache.enabled(this.service) || store.ready(source.id, false, null) != null || store.job(source.downloadId(true, 0)) != null) return;
                    DownloadService.enqueue(this.service, source.url, true, 0, null, true);
                    PlaybackDiagnostics.record("download.auto.start", "Site audio save started after listening");
                } catch (Exception | LinkageError failure) { PlaybackDiagnostics.record("download.auto.failed", "Site audio save was not started; playback stays available", failure); }
            }, "shravanam-site-audio-save").start();
        } catch (Exception | LinkageError failure) { this.audioSaveSiteVersion = -1; PlaybackDiagnostics.record("download.auto.failed", "Site audio save was not started; playback stays available", failure); }
    }

    void checkAudioSave() {
        long now = android.os.SystemClock.elapsedRealtime(), elapsed = now - this.audioSaveCheckedAt;
        this.audioSaveCheckedAt = now;
        if (this.audioSaveSiteVersion >= 0) { this.checkSiteAudioSave(elapsed); return; }
        if (this.audioSaveVideoId.isEmpty() || this.service.resolvingYouTube) return;
        try {
            YouTubeSource source = this.service.current == null || !this.service.current.youtube() ? null : YouTubeSource.parse(this.service.current.uri.toString());
            if (source == null || this.service.videoRequested || !this.audioSaveVideoId.equals(source.videoId)) { this.audioSaveVideoId = ""; return; }
            if (!this.service.player.isPlaying()) return;
            this.audioSaveListenedMs += Math.max(0, Math.min(elapsed, 10000));
            if (this.audioSaveListenedMs < MediaCache.saveAfterMs(this.service)) return;
            String url = source.url;
            this.audioSaveVideoId = "";
            if (!this.service.offlineDownload.isEmpty()) return;
            OfflineDownloads store = OfflineDownloads.get(this.service);
            if (!store.autoAudio() || !MediaCache.enabled(this.service) || store.ready(source.id, false, null) != null || store.job(source.videoId + "-audio") != null) return;
            DownloadService.enqueue(this.service, url, true, 720, null, true);
            PlaybackDiagnostics.record("download.auto.start", "Audio save started after listening");
        } catch (Exception | LinkageError failure) { this.audioSaveVideoId = ""; PlaybackDiagnostics.record("download.auto.failed", "Audio save was not started; playback stays available", failure); }
    }
}

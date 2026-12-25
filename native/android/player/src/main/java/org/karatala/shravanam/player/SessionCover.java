package org.karatala.shravanam.player;

import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The cover of the shown recording for the notification and the lock screen. PlaybackService creates it. Its state belongs to the main thread unless a method says otherwise. */
@OptIn(markerClass = UnstableApi.class)
final class SessionCover {
    private final PlaybackService service;
    final ExecutorService coverWorker = Executors.newSingleThreadExecutor();
    /** Cover of the shown recording for the notification and the lock screen. */
    String coverId = "";
    byte[] cover;

    SessionCover(PlaybackService service) { this.service = service; }

    /** Starts one cover read when the shown recording changes. Playback never waits for it. */
    void updateCover() {
        MediaFile file = this.service.resuming != null ? this.service.resuming : this.service.current;
        if (this.service.destroyed || this.service.session == null || file == null || this.coverId.equals(file.id)) return;
        this.coverId = file.id;
        this.cover = null;
        this.loadCover(file, 3);
    }

    /** The library can get the cover soon after the first play, and the network can be absent, so a missing cover is read again. */
    private void loadCover(MediaFile file, int attempts) {
        this.coverWorker.execute(() -> {
            byte[] picture = null;
            try { picture = RecordingCovers.read(this.service, file); }
            catch (Exception | OutOfMemoryError failure) { PlaybackDiagnostics.record("cover.load.failed", "The notification stays without a cover", failure); }
            byte[] loaded = picture;
            this.service.handler.post(() -> {
                if (this.service.destroyed || !this.coverId.equals(file.id)) return;
                if (loaded == null) {
                    if (attempts > 1) this.service.handler.postDelayed(() -> { if (!this.service.destroyed && this.coverId.equals(file.id)) this.loadCover(file, attempts - 1); }, 20000);
                    return;
                }
                this.cover = loaded;
                this.service.controls.refresh();
                if (this.service.resumeForeground) this.service.triggerNotificationUpdate();
            });
        });
    }
}

package org.karatala.shravanam.player;

import androidx.annotation.OptIn;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.util.UnstableApi;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** The cover and the title of the shown recording for the notification and the lock screen. PlaybackService creates it. Its state belongs to the main thread unless a method says otherwise. */
@OptIn(markerClass = UnstableApi.class)
final class SessionCover {
    private final PlaybackService service;
    final ExecutorService coverWorker = Executors.newSingleThreadExecutor();
    /** Cover of the shown recording for the notification and the lock screen. */
    String coverId = "";
    byte[] cover;
    /** The title without the playlist name and the playlist, as in the Player (AndroidTables.shownTitle). null: the library has not answered, and the name of the file is shown. */
    String title, album;

    SessionCover(PlaybackService service) { this.service = service; }

    /** Starts one cover read when the shown recording changes. Playback never waits for it. */
    void updateCover() {
        MediaFile file = this.service.resuming != null ? this.service.resuming : this.service.current;
        if (this.service.destroyed || this.service.session == null || file == null || this.coverId.equals(file.id)) return;
        this.coverId = file.id;
        this.cover = null; this.title = null; this.album = null;
        this.loadTitle(file, this.service.queue.listId());
        this.loadCover(file, 3);
    }

    /** Puts the known title, playlist and cover of this recording into the metadata; of another recording nothing changes. */
    boolean describe(String id, MediaMetadata.Builder result) {
        if (!this.coverId.equals(id) || this.title == null && this.cover == null) return false;
        if (this.title != null) { result.setTitle(this.title).setDisplayTitle(this.title); if (!this.album.isEmpty()) result.setSubtitle(this.album).setArtist(this.album); }
        if (this.cover != null) result.setArtworkData(this.cover, MediaMetadata.PICTURE_TYPE_FRONT_COVER);
        return true;
    }

    /** Before the cover, which can wait for the network. */
    private void loadTitle(MediaFile file, String queueId) {
        this.coverWorker.execute(() -> {
            try {
                JSONObject shown = ProfileData.ask(this.service, new JSONObject().put("type", "title").put("key", file.id).put("queueId", queueId).putOpt("url", file.online() ? file.uri.toString() : null)).optJSONObject("shown");
                if (shown == null) return;
                String title = shown.getString("title"), album = shown.getString("album");
                this.service.handler.post(() -> {
                    if (this.service.destroyed || !this.coverId.equals(file.id)) return;
                    this.title = title; this.album = album;
                    this.service.controls.refresh();
                    if (this.service.resumeForeground) this.service.triggerNotificationUpdate();
                });
            } catch (Exception failure) { PlaybackDiagnostics.record("title.load.failed", "The notification shows the name of the file", failure); }
        });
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

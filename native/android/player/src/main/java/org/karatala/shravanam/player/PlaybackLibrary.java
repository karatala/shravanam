package org.karatala.shravanam.player;

import android.content.SharedPreferences;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.util.LinkedHashMap;
import org.json.JSONArray;
import org.json.JSONObject;

/** The boundary between the player and the shared library: the positions, bookmarks and listening history that the library collects, the values that it gives back, and opening a recording of the library. PlaybackService creates it; use it on the main thread. */
final class PlaybackLibrary {
    private final PlaybackService service;

    PlaybackLibrary(PlaybackService service) { this.service = service; }

    void openLibraryTarget(JSObject values) {
        Long start = values.has("time") ? (long) (PlaybackService.number(values, "time", 0, Long.MAX_VALUE / 1000.0) * 1000) : null;
        if (values.has("url")) {
            String requested = values.getString("url", "");
            String url = SiteMedia.storedUrl(requested) ? requested : YouTubeSource.parse(requested).url;
            this.service.dismissResumption(false);
            this.service.openYouTube(url, true, start);
        } else {
            String key = values.getString("key", "");
            if (!this.service.files.containsKey(key) && this.service.recent.stream().noneMatch(file -> file.id.equals(key))) throw new IllegalArgumentException("Select this file again");
            this.service.dismissResumption(false);
            ++this.service.selectionVersion;
            if (this.service.files.containsKey(key)) this.service.select(key, true, start); else this.service.openRecent(key, false, start);
        }
    }

    JSObject libraryFacts() throws Exception {
        this.service.saveProgress();
        LinkedHashMap<String, MediaFile> known = new LinkedHashMap<>();
        for (MediaFile file : this.service.recent) known.put(file.id, file);
        for (MediaFile file : this.service.recentLinks) known.put(file.id, file);
        known.putAll(this.service.files);
        if (this.service.current != null) known.put(this.service.current.id, this.service.current);
        JSArray items = new JSArray();
        JSArray bookmarks = new JSArray();
        for (MediaFile file : known.values()) {
            JSObject descriptor = file.portable().put("position", this.service.settings.getLong("position." + file.id, 0) / 1000.0)
                .put("duration", this.service.settings.getLong("duration." + file.id, 0) / 1000.0).put("completed", this.service.settings.getBoolean("ended." + file.id, false));
            items.put(descriptor);
            JSONArray markers = this.service.sleepTimer == null ? new JSONArray() : this.service.sleepTimer.bookmarks(file.id);
            for (int idx = 0; idx < markers.length(); idx++) bookmarks.put(new JSObject().put("file", descriptor).put("marker", markers.getJSONObject(idx)));
        }
        JSArray history = new JSArray();
        for (Object span : this.service.listeningLog.getAll().values()) if (span instanceof String) history.put(new JSONObject((String) span));
        return new JSObject().put("revision", "r" + this.service.settings.getLong("activityRevision", 0)).put("currentId", this.service.resuming != null ? this.service.resuming.id : this.service.current == null ? JSONObject.NULL : this.service.current.id).put("files", items).put("history", history).put("bookmarks", bookmarks)
            .put("settings", new JSObject().put("speed", PlaybackService.steppedSpeed(this.service.listeningSpeed)).put("backward", this.service.backward).put("forward", this.service.forward));
    }

    void acknowledgeHistory(JSONObject records) throws Exception {
        SharedPreferences.Editor edit = this.service.listeningLog.edit();
        for (java.util.Iterator<String> keys = records.keys(); keys.hasNext();) {
            String id = keys.next();
            String current = this.service.listeningLog.getString(id, null);
            if (current != null && new JSONObject(current).getJSONObject("value").getLong("endedAt") == records.getLong(id)) edit.remove(id);
        }
        edit.apply();
    }

    boolean canApplyLibraryValues() { return !this.service.openingMedia() && !this.service.resumeForeground && !this.service.selectionAutoplay && !this.service.resumePlayRequested && !this.service.player.getPlayWhenReady(); }

    void applyLibraryValues(JSObject values) throws Exception {
        if (this.service.openingMedia() || this.service.resumeForeground) throw new IllegalStateException("Wait for the current media to open");
        JSONObject positions = values.getJSONObject("positions");
        JSObject settings = values.getJSObject("settings");
        SharedPreferences.Editor edit = this.service.settings.edit();
        for (java.util.Iterator<String> keys = positions.keys(); keys.hasNext();) {
            String key = keys.next();
            if (!key.matches("[a-f0-9]{64}")) throw new IllegalArgumentException("Invalid media id");
            JSONObject progress = positions.getJSONObject(key);
            double seconds = progress.getDouble("position");
            double duration = progress.getDouble("duration");
            if (!(seconds >= 0 && duration >= 0 && seconds <= Long.MAX_VALUE / 1000.0 && duration <= Long.MAX_VALUE / 1000.0)) throw new IllegalArgumentException("Invalid position");
            edit.putLong("position." + key, Math.round(seconds * 1000)).putLong("duration." + key, Math.round(duration * 1000)).putBoolean("ended." + key, progress.getBoolean("completed"));
        }
        if (settings != null) {
            float speed = (float) PlaybackService.number(settings, "speed", 0.25, 3);
            int backward = (int) PlaybackService.number(settings, "backward", 1, 600), forward = (int) PlaybackService.number(settings, "forward", 1, 600);
            edit.putFloat("speed", speed).putInt("backward", backward).putInt("forward", forward);
        }
        if (!edit.commit()) throw new java.io.IOException("Cannot save playback data");
        if (this.service.resuming != null && positions.has(this.service.resuming.id)) { this.service.resumePosition = SavedPlayback.pausedPosition(this.service.settings, this.service.resuming); this.service.controls.refresh(); }
        if (settings != null) {
            this.service.listeningSpeed = this.service.settings.getFloat("speed", 1);
            this.service.backward = this.service.settings.getInt("backward", 15);
            this.service.forward = this.service.settings.getInt("forward", 30);
            this.service.applyAudioRate();
            this.service.buttons.updateButtons();
        }
        if (this.service.current != null && positions.has(this.service.current.id)) {
            long target = Math.round(positions.getJSONObject(this.service.current.id).getDouble("position") * 1000);
            this.service.changingMedia = true;
            try { this.service.controls.pause(); this.service.player.seekTo(target); }
            finally { this.service.changingMedia = false; }
        }
    }
}

package org.karatala.shravanam.player;

import android.content.SharedPreferences;
import androidx.annotation.OptIn;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import com.getcapacitor.JSObject;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONObject;
import org.json.JSONArray;

/** The playback queue of the service: its entries and order, repeat and shuffle, the next recording and the saved copy for a restart. PlaybackService creates it. Its state belongs to the main thread unless a method says otherwise. */
@OptIn(markerClass = UnstableApi.class)
final class PlaybackQueue {
    private final PlaybackService service;
    String repeat = "off";
    boolean shuffle;
    SharedPreferences savedQueue;
    long playlistVersion = -1;
    long playlistRevision;
    private boolean checkingNextRecording;
    private String playlistId;
    /** The playlist that plays, or an empty text. */
    String listId() { return this.hasPlaylist() && this.playlistId != null ? this.playlistId : ""; }
    JSONArray playlistItems;
    private int playlistIndex;
    /** Shuffled play order of indexes into playlistItems, or null for the saved order. */
    private JSONArray playlistOrder;

    PlaybackQueue(PlaybackService service) { this.service = service; }

    void setRepeat(String value) {
        this.repeat = value;
        this.service.settings.edit().putString("repeat", value).apply();
        this.service.buttons.updateButtons();
    }

    void setShuffle(boolean value) {
        this.shuffle = value;
        this.service.settings.edit().putBoolean("shuffle", value).apply();
        if (this.hasPlaylist()) this.setPlaylist(this.playlistId, this.playlistItems, this.playlistIndex);
        this.service.buttons.updateButtons();
    }

    String playlistRevision() { return this.service.selectionVersion + ":" + this.playlistRevision; }

    boolean hasPlaylist() { return this.playlistItems != null && this.playlistVersion == this.service.selectionVersion; }

    Object playlistSnapshot() {
        if (!this.hasPlaylist()) return JSONObject.NULL;
        JSONArray ids = new JSONArray();
        for (int idx = 0; idx < this.playlistItems.length(); idx++) ids.put(this.playlistItems.optJSONObject(idx).optString("mediaId"));
        return new JSObject().put("id", this.playlistId).put("mediaIds", ids).put("idx", this.playlistIndex);
    }

    private boolean endedWhilePlaying() {
        return !this.service.destroyed && this.service.player.getPlaybackState() == Player.STATE_ENDED && this.service.player.getPlayWhenReady() && !this.service.openingFile && !this.service.resolvingYouTube;
    }

    private boolean canAdvancePlaylist() { return this.hasPlaylist() && this.endedWhilePlaying(); }

    void playbackEnded() {
        if ("one".equals(this.repeat) || ("queue".equals(this.repeat) && !this.hasPlaylist())) this.replayCurrent();
        else this.advancePlaylist();
    }

    /** Repeat is not an action of the person, so the sleep timer keeps its countdown. */
    private void replayCurrent() {
        if (!this.endedWhilePlaying()) return;
        this.service.player.seekTo(0);
        this.service.saveProgress();
    }

    JSONArray playlistSequence(int direction) {
        return (JSONArray) this.service.mode(new JSObject().put("type", "sequence").put("length", this.playlistItems.length()).put("idx", this.playlistIndex).put("order", this.playlistOrder == null ? JSONObject.NULL : this.playlistOrder).put("repeat", this.repeat).put("direction", direction));
    }

    /** The first available entry of the sequence, or -1. */
    private int playableIndex(JSONArray sequence, Set<String> playable) {
        for (int place = 0; place < sequence.length(); place++) {
            int index = sequence.optInt(place, -1);
            JSONObject item = this.playlistItems.optJSONObject(index);
            if (item != null && playable.contains(item.optString("mediaId"))) return index;
        }
        return -1;
    }

    /** Previous or Next recording from the notification. Without an earlier recording, Previous returns to the start of the current one. */
    void skipRecording(int direction) {
        if (this.checkingNextRecording) return;
        if (!this.hasPlaylist() || this.playlistSequence(direction).length() == 0) { if (direction < 0) this.service.seekTo(0); return; }
        String revision = this.playlistRevision();
        this.checkingNextRecording = true;
        this.service.fileWorker.execute(() -> {
            Set<String> playable = null;
            Exception problem = null;
            try { playable = this.playableLibraryRecordings(); } catch (Exception failure) { problem = failure; }
            Set<String> available = playable;
            Exception readFailure = problem;
            this.service.handler.post(() -> {
                this.checkingNextRecording = false;
                if (this.service.destroyed) return;
                if (available == null) this.failedPlaylistAdvance(readFailure);
                else if (this.hasPlaylist() && this.playlistRevision().equals(revision)) {
                    int index = this.playableIndex(this.playlistSequence(direction), available);
                    try {
                        if (index >= 0 && index != this.playlistIndex) { this.playQueuedItem(index, false); return; }
                        if (index >= 0 || direction < 0) { this.service.seekTo(0); return; }
                    } catch (Exception failure) { this.failedPlaylistAdvance(failure); return; }
                }
                // The recording may have ended while the library was read.
                this.advancePlaylist();
            });
        });
    }

    private void advancePlaylist() {
        if (this.checkingNextRecording || !this.canAdvancePlaylist()) return;
        if (this.playlistSequence(1).length() == 0) { this.setPlaylist("", null, -1); return; }
        String revision = this.playlistRevision();
        this.checkingNextRecording = true;
        this.service.fileWorker.execute(() -> {
            try {
                Set<String> playable = this.playableLibraryRecordings();
                this.service.handler.post(() -> {
                    this.checkingNextRecording = false;
                    if (!this.canAdvancePlaylist()) return;
                    if (!this.playlistRevision().equals(revision)) { this.advancePlaylist(); return; }
                    try {
                        int index = this.playableIndex(this.playlistSequence(1), playable);
                        if (index < 0) this.setPlaylist("", null, -1);
                        else if (index == this.playlistIndex) this.replayCurrent();
                        else this.playQueuedItem(index, false);
                    } catch (Exception failure) { this.failedPlaylistAdvance(failure); }
                });
            } catch (Exception failure) {
                this.service.handler.post(() -> {
                    this.checkingNextRecording = false;
                    if (this.canAdvancePlaylist()) {
                        if (this.playlistRevision().equals(revision)) this.failedPlaylistAdvance(failure);
                        else this.advancePlaylist();
                    }
                });
            }
        });
    }

    private Set<String> playableLibraryRecordings() throws Exception {
        JSONArray media = ProfileData.ask(this.service, new JSONObject().put("type", "playable")).getJSONArray("media");
        Set<String> result = new HashSet<>();
        for (int index = 0; index < media.length(); index++) result.add(media.getString(index));
        return result;
    }

    private void failedPlaylistAdvance(Exception failure) {
        PlaybackDiagnostics.record("playlist.play.failed", "Cannot start the next recording", failure);
        this.service.error = PlaybackService.failure("play", null);
    }

    void playLibrary(JSObject values) {
        JSONObject playlist = values.optJSONObject("playlist");
        JSONArray items = playlist == null ? null : playlist.optJSONArray("items");
        int idx = playlist == null ? -1 : playlist.optInt("idx", -1);
        String id = playlist == null ? "" : playlist.optString("id");
        if (playlist != null && (items == null || items.length() > 20000 || idx < 0 || idx >= items.length() || !id.matches("[a-z][a-z0-9_-]{0,95}"))) throw new IllegalArgumentException("Invalid playlist");
        if (items != null) this.validatePlaylistTargets(items);
        this.service.library.openLibraryTarget(values);
        this.setPlaylist(id, items, idx);
    }

    boolean updatePlaylistQueue(JSObject values) throws org.json.JSONException {
        if (!this.playlistRevision().equals(values.optString("revision"))) return false;
        if (values.has("edit")) return this.editPlaylistQueue(values.optJSONObject("edit"));
        int idx = values.optInt("index", -1);
        JSONArray previous = this.hasPlaylist() ? this.playlistItems : new JSONArray();
        if (values.has("mediaId")) {
            JSONObject item = previous.optJSONObject(idx);
            if (item == null || !item.optString("mediaId").equals(values.optString("mediaId"))) return false;
            this.playQueuedItem(idx, true);
        } else {
            String id = values.optString("id");
            JSONArray added = values.optJSONArray("items");
            int currentIndex = this.hasPlaylist() ? this.playlistIndex : -1;
            if (added == null || added.length() == 0 || previous.length() + added.length() > 20000 || idx <= currentIndex || idx > previous.length() || !id.matches("[a-z][a-z0-9_-]{0,95}")) throw new IllegalArgumentException("Invalid playback queue update");
            this.validatePlaylistTargets(added);
            JSONArray next = new JSONArray();
            for (int index = 0; index < idx; index++) next.put(previous.optJSONObject(index));
            for (int index = 0; index < added.length(); index++) next.put(added.optJSONObject(index));
            for (int index = idx; index < previous.length(); index++) next.put(previous.optJSONObject(index));
            if (this.hasPlaylist() && this.playlistOrder != null) this.setPlaylist(id, next, currentIndex, (JSONArray) this.service.mode(new JSObject().put("type", "insert").put("order", this.playlistOrder).put("idx", currentIndex).put("insertion", idx).put("count", added.length())));
            else this.setPlaylist(id, next, currentIndex);
        }
        return true;
    }

    private boolean editPlaylistQueue(JSONObject edit) throws org.json.JSONException {
        if (edit == null || !this.hasPlaylist() || !this.playlistId.equals(edit.optString("queueId"))) return false;
        int index = this.queuedPosition(edit);
        if (index < 0) return false;
        JSObject move = new JSObject().put("type", "move").put("order", this.playlistOrder).put("from", index);
        JSONArray next = new JSONArray();
        for (int position = 0; position < this.playlistItems.length(); position++) {
            if (position != index) next.put(this.playlistItems.getJSONObject(position));
        }
        if (edit.has("destination")) {
            int destination = this.queuedPosition(edit.optJSONObject("destination"));
            if (destination < 0) return false;
            JSONObject item = this.playlistItems.getJSONObject(index);
            for (int position = next.length(); position > destination; position--) next.put(position, next.getJSONObject(position - 1));
            next.put(destination, item);
            move.put("to", destination);
        }
        if (next.length() == 0) this.setPlaylist(this.playlistId, null, this.playlistIndex);
        else this.setPlaylist(this.playlistId, next, this.playlistIndex, this.playlistOrder == null ? null : (JSONArray) this.service.mode(move));
        return true;
    }

    private int queuedPosition(JSONObject position) {
        if (position == null) return -1;
        int index = position.optInt("index", -1);
        JSONObject item = this.playlistItems.optJSONObject(index);
        return index > this.playlistIndex && item != null && item.optString("mediaId").equals(position.optString("mediaId")) ? index : -1;
    }

    private void validatePlaylistTargets(JSONArray items) {
        for (int index = 0; index < items.length(); index++) {
            JSONObject item = items.optJSONObject(index);
            if (item == null || !item.optString("mediaId").matches("[a-z][a-z0-9_-]{0,95}")) throw new IllegalArgumentException("Invalid playlist entry");
            if (item.has("url") && !SiteMedia.storedUrl(item.optString("url"))) YouTubeSource.parse(item.optString("url"));
            else if (!item.optString("key").matches("[a-f0-9]{64}")) throw new IllegalArgumentException("Invalid playlist entry");
        }
    }

    /** picked: the person chose this entry; with shuffle the entries that wait stay after it. */
    private void playQueuedItem(int index, boolean picked) throws org.json.JSONException {
        JSONArray order = this.playlistOrder == null || !picked ? this.playlistOrder : (JSONArray) this.service.mode(new JSObject().put("type", "pick").put("order", this.playlistOrder).put("idx", this.playlistIndex).put("chosen", index));
        JSObject item = new JSObject(this.playlistItems.optJSONObject(index).toString());
        item.put("time", 0);
        this.service.library.openLibraryTarget(item);
        this.setPlaylist(this.playlistId, this.playlistItems, index, order);
    }

    private void setPlaylist(String id, JSONArray items, int currentIndex) { this.setPlaylist(id, items, currentIndex, this.shuffle && items != null ? this.shuffledOrder(items.length(), currentIndex) : null); }

    private JSONArray shuffledOrder(int length, int currentIndex) { return (JSONArray) this.service.mode(new JSObject().put("type", "shuffle").put("length", length).put("idx", currentIndex)); }

    private void setPlaylist(String id, JSONArray items, int currentIndex, JSONArray order) {
        this.playlistOrder = order;
        this.playlistId = id;
        this.playlistItems = items;
        this.playlistIndex = currentIndex;
        this.playlistVersion = this.service.selectionVersion;
        this.playlistRevision++;
        this.savePlaylist();
    }

    // The queue outlives the service so startup restores the whole queue around the last recording.
    private void savePlaylist() {
        if (this.savedQueue == null) return;
        if (this.playlistItems == null || this.playlistItems.length() == 0) { this.savedQueue.edit().remove("queue").apply(); return; }
        try { this.savedQueue.edit().putString("queue", new JSONObject().put("id", this.playlistId).put("idx", this.playlistIndex).put("items", this.playlistItems).put("order", this.playlistOrder).toString()).apply(); }
        catch (org.json.JSONException failure) { PlaybackDiagnostics.record("playlist.save.failed", "Cannot save the playback queue", failure); }
    }

    // An explicit selection outside the queue replaces it, including after restart.
    void forgetSavedPlaylist() {
        if (this.savedQueue != null && !this.hasPlaylist()) this.savedQueue.edit().remove("queue").apply();
    }

    void restoreSavedPlaylist(MediaFile last) {
        if (this.savedQueue == null || last == null || !last.id.equals(this.service.settings.getString("last-media", ""))) return;
        String saved = this.savedQueue.getString("queue", "");
        if (saved.isEmpty()) return;
        try {
            JSONObject value = new JSONObject(saved);
            JSONArray items = value.getJSONArray("items");
            int idx = value.getInt("idx");
            String id = value.getString("id");
            if (items.length() == 0 || items.length() > 20000 || idx < -1 || idx >= items.length() || !id.matches("[a-z][a-z0-9_-]{0,95}")) throw new IllegalArgumentException("Invalid saved playback queue");
            this.validatePlaylistTargets(items);
            if (idx >= 0 && !last.id.equals(PlaybackQueue.playlistTargetId(items.getJSONObject(idx)))) { this.savedQueue.edit().remove("queue").apply(); return; }
            Object order = this.shuffle ? this.service.mode(new JSObject().put("type", "order").put("order", value.optJSONArray("order")).put("length", items.length())) : JSONObject.NULL;
            this.playlistOrder = !this.shuffle ? null : order instanceof JSONArray ? (JSONArray) order : this.shuffledOrder(items.length(), idx);
            this.playlistId = id;
            this.playlistItems = items;
            this.playlistIndex = idx;
            this.playlistVersion = this.service.selectionVersion;
            this.playlistRevision++;
        } catch (Exception failure) {
            PlaybackDiagnostics.record("playlist.restore.failed", "Cannot restore the playback queue", failure);
            this.savedQueue.edit().remove("queue").apply();
        }
    }

    private static String playlistTargetId(JSONObject item) {
        if (!item.has("url")) return item.optString("key");
        String url = item.optString("url");
        if (!SiteMedia.storedUrl(url)) return YouTubeSource.parse(url).id;
        try { return SiteMedia.id(url); } catch (Exception failure) { throw new IllegalArgumentException("Invalid playlist entry", failure); }
    }
}

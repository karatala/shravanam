package org.karatala.shravanam.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import java.util.LinkedHashMap;
import java.util.concurrent.Callable;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

// Capture and projection do not start the playback service or a WebView.
final class BackgroundPlayback {
    static final class Sample { final JSObject facts; final boolean paused; Sample(JSObject facts, boolean paused) { this.facts = facts; this.paused = paused; } }
    static <Value> Value main(Callable<Value> operation) throws Exception {
        if (Looper.myLooper() == Looper.getMainLooper()) return operation.call();
        FutureTask<Value> result = new FutureTask<>(operation); new Handler(Looper.getMainLooper()).post(result); try { return result.get(10, TimeUnit.SECONDS); } catch (InterruptedException | java.util.concurrent.TimeoutException stopped) { result.cancel(false); throw stopped; }
    }
    static Sample capture(Context context) throws Exception { return main(() -> {
        PlaybackService service = PlaybackService.instance;
        if (service == null) return new Sample(withDownloads(context, cold(context)), true);
        JSObject state = service.snapshot(); return new Sample(withDownloads(context, service.library.libraryFacts()), state.getBoolean("paused", false) && !state.getBoolean("loading", true));
    }); }
    private static JSObject withDownloads(Context context, JSObject facts) throws Exception {
        JSONArray files = facts.getJSONArray("files"); SharedPreferences settings = ProfilePreferences.get(context, "shravanam.playback");
        for (OfflineDownloads.Copy copy : OfflineDownloads.get(context).readyCopies()) {
            JSONObject descriptor = null; for (int idx = 0; idx < files.length(); idx++) if (copy.sourceId.equals(files.getJSONObject(idx).optString("id"))) descriptor = files.getJSONObject(idx);
            if (descriptor == null) { descriptor = MediaFile.download(copy).portable().put("position", settings.getLong("position." + copy.sourceId, 0) / 1000.0).put("duration", settings.getLong("duration." + copy.sourceId, 0) / 1000.0).put("completed", settings.getBoolean("ended." + copy.sourceId, false)); files.put(descriptor); }
            if (!descriptor.has("file")) descriptor.put("file", new JSONObject().put("name", copy.file.getName()).put("size", copy.file.length()).put("lastModified", Math.max(0, copy.file.lastModified())));
        }
        return facts;
    }
    private static JSObject cold(Context context) throws Exception {
        SharedPreferences settings = ProfilePreferences.get(context, "shravanam.playback");
        LinkedHashMap<String, MediaFile> known = new LinkedHashMap<>();
        for (String key : new String[] { "recent", "recent-youtube" }) { JSONArray recent = new JSONArray(settings.getString(key, "[]")); for (int idx = 0; idx < Math.min(20, recent.length()); idx++) { MediaFile file = MediaFile.fromStored(recent.getJSONObject(idx)); known.put(file.id, file); } }
        JSONArray items = new JSONArray(), bookmarks = new JSONArray(), history = new JSONArray();
        JSONObject timer = new JSONObject(ProfilePreferences.get(context, "shravanam.sleep").getString("state", "{}")); JSONObject markers = timer.optJSONObject("timelineMarkers");
        for (MediaFile file : known.values()) {
            JSObject descriptor = file.portable().put("position", settings.getLong("position." + file.id, 0) / 1000.0).put("duration", settings.getLong("duration." + file.id, 0) / 1000.0).put("completed", settings.getBoolean("ended." + file.id, false)); items.put(descriptor);
            JSONArray timeline = markers == null ? null : markers.optJSONArray(file.id);
            if (timeline != null) for (int idx = 0; idx < timeline.length(); idx++) { if (bookmarks.length() >= 20000) throw new IllegalStateException("Too many bookmarks"); JSONObject marker = timeline.getJSONObject(idx); if ("bookmark".equals(marker.optString("kind"))) bookmarks.put(new JSONObject().put("file", descriptor).put("marker", marker)); }
        }
        for (Object value : ProfilePreferences.get(context, "shravanam.listening").getAll().values()) if (value instanceof String) { if (history.length() >= 20000) throw new IllegalStateException("Too many listening spans"); history.put(new JSONObject((String) value)); }
        return new JSObject().put("revision", "r" + settings.getLong("activityRevision", 0)).put("currentId", JSONObject.NULL).put("files", items).put("history", history).put("bookmarks", bookmarks).put("settings", new JSONObject().put("speed", PlaybackService.steppedSpeed(settings.getFloat("speed", 1))).put("backward", settings.getInt("backward", 15)).put("forward", settings.getInt("forward", 30)));
    }
    static void acknowledge(Context context, JSONObject records) throws Exception { main(() -> {
        if (PlaybackService.instance != null) { PlaybackService.instance.library.acknowledgeHistory(records); return null; }
        SharedPreferences history = ProfilePreferences.get(context, "shravanam.listening"); SharedPreferences.Editor edit = history.edit();
        for (java.util.Iterator<String> keys = records.keys(); keys.hasNext();) { String id = keys.next(), current = history.getString(id, null); if (current != null && new JSONObject(current).getJSONObject("value").getLong("endedAt") == records.getLong(id)) edit.remove(id); }
        if (!edit.commit()) throw new IllegalStateException("Cannot acknowledge listening history"); return null;
    }); }
    static void cacheRestored(Context context, String key, JSONObject pending) throws Exception {
        if (!key.matches("[a-f0-9]{64}") || pending == null || !pending.getJSONObject("positions").has(key)) return;
        main(() -> {
            if (PlaybackService.instance != null && PlaybackService.instance.currentMedia() != null && key.equals(PlaybackService.instance.currentMedia().id)) return null;
            JSONObject value = pending.getJSONObject("positions").getJSONObject(key); double time = value.getDouble("position"), duration = value.getDouble("duration");
            if (!Double.isFinite(time) || !Double.isFinite(duration) || time < 0 || duration < 0 || Math.max(time, duration) > Long.MAX_VALUE / 1000.0) throw new IllegalArgumentException("Invalid restored position");
            if (!ProfilePreferences.get(context, "shravanam.playback").edit().putLong("position." + key, Math.round(time * 1000)).putLong("duration." + key, Math.round(duration * 1000)).putBoolean("ended." + key, value.getBoolean("completed")).commit()) throw new IllegalStateException("Cannot retain the restored position");
            return null;
        });
    }
    /** Speed and seek steps of another device. False: the player is busy. */
    static boolean applySettings(Context context, JSONObject settings) throws Exception { return main(() -> {
        if (PlaybackService.instance != null) { if (!PlaybackService.instance.library.canApplyLibraryValues()) return false; PlaybackService.instance.library.applyLibraryValues(new JSObject().put("positions", new JSObject()).put("settings", new JSObject(settings.toString()))); return true; }
        return ProfilePreferences.get(context, "shravanam.playback").edit().putFloat("speed", (float) settings.getDouble("speed")).putInt("backward", settings.getInt("backward")).putInt("forward", settings.getInt("forward")).commit();
    }); }
    static boolean project(Context context, JSONObject pending, Sample expected) throws Exception { return main(() -> {
        if (BackgroundTransfers.interfaceVisible()) return false;
        Sample current = capture(context);
        if (!current.paused || !current.facts.toString().equals(expected.facts.toString()) || pending.has("expectedRevision") && !pending.getString("expectedRevision").equals(current.facts.optString("revision"))) return false;
        if (PlaybackService.instance != null) { if (!PlaybackService.instance.library.canApplyLibraryValues()) return false; PlaybackService.instance.library.applyLibraryValues(new JSObject(pending.toString())); return true; }
        SharedPreferences.Editor edit = ProfilePreferences.get(context, "shravanam.playback").edit(); JSONObject positions = pending.getJSONObject("positions"), settings = pending.optJSONObject("settings");
        for (java.util.Iterator<String> keys = positions.keys(); keys.hasNext();) {
            String key = keys.next(); if (!key.matches("[a-f0-9]{64}")) throw new IllegalArgumentException("Invalid media identity"); JSONObject value = positions.getJSONObject(key); double time = value.getDouble("position"), duration = value.getDouble("duration");
            if (!Double.isFinite(time) || !Double.isFinite(duration) || time < 0 || duration < 0 || Math.max(time, duration) > Long.MAX_VALUE / 1000.0) throw new IllegalArgumentException("Invalid saved position");
            edit.putLong("position." + key, Math.round(time * 1000)).putLong("duration." + key, Math.round(duration * 1000)).putBoolean("ended." + key, value.getBoolean("completed"));
        }
        if (settings != null) { double speed = settings.getDouble("speed"); int backward = settings.getInt("backward"), forward = settings.getInt("forward"); if (speed < .25 || speed > 3 || backward < 1 || backward > 600 || forward < 1 || forward > 600) throw new IllegalArgumentException("Invalid player settings"); edit.putFloat("speed", (float) speed).putInt("backward", backward).putInt("forward", forward); }
        if (!edit.commit()) throw new IllegalStateException("Cannot project saved positions"); return true;
    }); }
}

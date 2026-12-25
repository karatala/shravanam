package org.karatala.shravanam.player;

import android.content.Context;
import com.getcapacitor.JSObject;
import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** Deletes old cached audio and old files in Trash. src/storage-policy.ts owns the rules, [Cache] and [Trash] of config.ini the limits. The files of the person are never deleted. */
final class StorageCleanup {
    /** What plays now. Its files stay. */
    static final class Playing {
        final String downloadId, sourceId, cacheKey;
        private Playing(String downloadId, String sourceId, String cacheKey) { this.downloadId = downloadId; this.sourceId = sourceId; this.cacheKey = cacheKey; }
        static Playing now() throws Exception {
            return BackgroundPlayback.main(() -> {
                PlaybackService service = PlaybackService.instance; MediaFile current = service == null ? null : service.currentMedia();
                return new Playing(service == null ? "" : service.offlineDownload(), current != null && current.online() ? current.id : "", service == null ? null : service.caching.cacheKey());
            });
        }
    }
    private static final long MEGABYTE = 1024 * 1024, EVERY_MS = 3600000;
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static volatile long checkedAt;
    private StorageCleanup() { }

    private static int number(String store, String key, int usual) { Object saved = ProfileData.values(store).get(key); return saved != null && saved.toString().matches("\\d{1,6}") ? Integer.parseInt(saved.toString()) : usual; }
    static long cacheBytes(Context context) throws java.io.IOException { return number("cache", "MaxMb", (int) (MediaCache.policy(context).optLong("cacheBytes") / MEGABYTE)) * MEGABYTE; }
    private static int cacheDays(Context context) throws java.io.IOException { return number("cache", "KeepDays", MediaCache.policy(context).optInt("keepDays")); }
    static int trashDays() { return number("trash", "KeepDays", 0); }

    static JSObject cacheState(Context context) {
        try { return new JSObject().put("limitBytes", cacheBytes(context)).put("usedBytes", MediaCache.usedBytes() + OfflineDownloads.get(context).cachedBytes()).put("keepDays", cacheDays(context)); }
        catch (java.io.IOException unavailable) { return null; }
    }
    /** A command of the interface, see src/playback.ts. */
    static void command(Context context, JSObject command) {
        String type = command.optString("type");
        if (type.equals("clear-cache")) { worker.execute(() -> { try { clean(context, true); } catch (Exception failure) { PlaybackDiagnostics.record("storage.clear.failed", "Cannot clear the cache", failure); } }); return; }
        double value = command.optDouble("value", -1);
        if (!(value >= 0 && value == Math.rint(value) && value <= (type.equals("stream-cache") ? 256.0 * 1024 * MEGABYTE : 3650))) throw new IllegalArgumentException("Invalid storage setting");
        if (type.equals("stream-cache")) { ProfileData.edit("cache", false, Collections.singletonMap("MaxMb", Long.toString((long) value / MEGABYTE))); MediaCache.limit((long) value); }
        else ProfileData.edit(type.equals("trash-days") ? "trash" : "cache", false, Collections.singletonMap("KeepDays", Integer.toString((int) value)));
        soon(context, true);
    }

    /** At most one check in an hour, or at once after a change. */
    static void soon(Context context, boolean now) {
        long time = android.os.SystemClock.elapsedRealtime();
        if (!now && checkedAt != 0 && time - checkedAt < EVERY_MS) return;
        checkedAt = Math.max(1, time);
        worker.execute(() -> { try { clean(context, false); } catch (Exception failure) { PlaybackDiagnostics.record("storage.clean.failed", "Cannot delete old files; the next check tries again", failure); } });
    }
    private static void clean(Context context, boolean clear) throws Exception {
        Playing playing = Playing.now(); OfflineDownloads store = OfflineDownloads.get(context); MediaCache.get(context);
        JSONArray cache = store.cachedFiles(playing); int downloads = cache.length();
        for (JSONObject file : MediaCache.files(playing.cacheKey)) cache.put(file);
        JSONObject result = BackgroundTransfers.get(context).storage(new JSONObject().put("cache", cache).put("trash", store.trashedFiles()).put("now", System.currentTimeMillis()).put("keepDays", cacheDays(context)).put("limitBytes", cacheBytes(context)).put("trashDays", trashDays()));
        Set<Integer> old = new HashSet<>(); JSONArray places = result.getJSONArray("cache"); for (int idx = 0; idx < places.length(); idx++) old.add(places.getInt(idx));
        for (int idx = 0; idx < cache.length(); idx++) {
            JSONObject file = cache.getJSONObject(idx); if (clear ? file.getBoolean("busy") : !old.contains(idx)) continue;
            if (idx < downloads) remove(context, store, file.getString("id"), playing); else MediaCache.remove(context, file.getString("id"));
        }
        JSONArray trash = result.getJSONArray("trash");
        if (!clear) for (int idx = 0; idx < trash.length(); idx++) remove(context, store, trash.getString(idx), playing);
    }
    private static void remove(Context context, OfflineDownloads store, String id, Playing playing) throws Exception { BackgroundTransfers.get(context).forgetDownload(id); store.remove(Collections.singletonList(id), playing.downloadId, playing.sourceId); }

    /** Deletes the files that this application made for recordings that the person deleted for ever: downloads, cached audio and files that came from the library folder. */
    static void removeRecordings(Context context, JSONArray urls, JSONArray keys) throws Exception {
        Playing playing = Playing.now(); OfflineDownloads store = OfflineDownloads.get(context); MediaCache.get(context);
        for (int idx = 0; idx < urls.length(); idx++) {
            OfflineDownloads.Source source; try { source = OfflineDownloads.Source.of(urls.getString(idx)); } catch (IllegalArgumentException other) { continue; /* No download can have this address. */ }
            for (String id : store.ofSource(source.id)) { store.favorite(id, false); remove(context, store, id, playing); }
            for (JSONObject file : MediaCache.files(playing.cacheKey)) if (!file.getBoolean("busy") && MediaCache.belongs(file.getString("id"), source.site ? source.id : source.key)) MediaCache.remove(context, file.getString("id"));
        }
        Set<String> removed = new HashSet<>(); for (int idx = 0; idx < keys.length(); idx++) removed.add(keys.getString(idx));
        File[] folders = LibraryMedia.folder(context).listFiles(); List<File> files = new ArrayList<>();
        if (folders != null) for (File folder : folders) { File[] list = folder.listFiles(); if (list != null) Collections.addAll(files, list); }
        for (File file : files) if (removed.contains(MediaFile.id(LibraryMedia.uri(file), file.length()))) { if (!file.delete()) throw new java.io.IOException("Cannot delete a file of a deleted recording"); file.getParentFile().delete(); }
    }
}

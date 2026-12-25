package org.karatala.shravanam.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.MediaMetadataRetriever;
import android.os.CancellationSignal;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.json.JSONArray;
import org.json.JSONObject;

/** The playback service, the downloads and the opened files for the exchange with the library folder. */
final class LibraryPlayer implements LibraryExchange.Player {
    private final Context context;
    private final BackgroundLibrary library;
    LibraryPlayer(Context context) throws Exception { this.context = context; this.library = new BackgroundLibrary(context, new BackgroundRuntime(context)); }

    @Override public void collect() throws Exception { this.library.collect(); }
    @Override public BackgroundPlayback.Sample capture() throws Exception { return BackgroundPlayback.capture(this.context); }
    @Override public void project(BackgroundPlayback.Sample playback) throws Exception { this.library.project(playback); }
    @Override public boolean apply(JSONObject settings) throws Exception { return BackgroundPlayback.applySettings(this.context, settings); }

    /** Opened files, downloads and the cache of played recordings. */
    @Override public JSONArray files() throws Exception {
        JSONArray result = OfflineDownloads.get(this.context).deviceFiles(), recent = new JSONArray(ProfilePreferences.get(this.context, "shravanam.playback").getString("recent", "[]"));
        for (int idx = 0; idx < recent.length(); idx++) {
            MediaFile file; try { file = MediaFile.fromStored(recent.getJSONObject(idx)); } catch (Exception invalid) { continue; }
            if (!file.online()) result.put(entry(file.id, file.name, "own", "video".equals(file.kind), MediaFile.persistedRead(this.context.getContentResolver(), file.uri) ? "ready" : "error", file.uri.toString(), Math.max(0, file.stored().optLong("byteSize"))));
        }
        JSONArray cached = MediaCache.streams("", "", false);
        for (int idx = 0; idx < cached.length(); idx++) { JSONObject item = cached.getJSONObject(idx); String url = item.getString("url"); long size = item.getLong("bytes"), total = item.getLong("total"); result.put(entry(YouTubeSource.parse(url).id, "", "cache", false, size >= total ? "ready" : "waiting", "cache:" + url + "#" + total, size).put("url", url)); }
        return result;
    }
    static JSONObject entry(String key, String title, String kind, boolean video, String status, String path, long size) throws Exception { return new JSONObject().put("key", key).put("title", title).put("kind", kind).put("video", video).put("status", status).put("path", path).put("size", size).put("used", 0); }

    private static boolean hasVideo(File file) throws Exception { MediaMetadataRetriever facts = new MediaMetadataRetriever(); try { facts.setDataSource(file.getPath()); return "yes".equals(facts.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO)); } finally { facts.release(); } }
    /** A copy of a web recording becomes its download. Another copy becomes an opened file. */
    @Override public void attach(JSONObject recording, File file, String extension) throws Exception {
        boolean video = hasVideo(file); String url = recording.isNull("url") ? "" : recording.optString("url");
        if (!url.isEmpty()) try { OfflineDownloads.get(this.context).adopt(url, recording.getString("title"), !video, file, extension); this.library.collect(); return; } catch (IllegalArgumentException other) { /* No download can have this address. */ }
        JSONObject types; try (InputStream input = this.context.getResources().openRawResource(R.raw.shravanam_media_types)) { types = new JSONObject(new String(LibraryPlugin.readBounded(input, 131072), StandardCharsets.UTF_8)); }
        JSONObject opened = MediaFile.read(this.context.getContentResolver(), LibraryMedia.uri(file), types, new CancellationSignal()).stored(); MediaFile media = MediaFile.fromStored(opened.put("kind", video ? "video" : "audio"));
        SharedPreferences settings = ProfilePreferences.get(this.context, "shravanam.playback"); JSONArray before = new JSONArray(settings.getString("recent", "[]")), recent = new JSONArray().put(media.stored());
        for (int idx = 0; idx < before.length() && recent.length() < 20; idx++) if (!media.id.equals(before.getJSONObject(idx).optString("id"))) recent.put(before.getJSONObject(idx));
        if (!settings.edit().putString("recent", recent.toString()).commit()) throw new java.io.IOException("Cannot save the opened file");
        BackgroundPlayback.main(() -> { if (PlaybackService.instance != null) PlaybackService.instance.registerRelink(media); return null; });
        MessageDigest digest = MessageDigest.getInstance("SHA-256"); try (InputStream input = new FileInputStream(file)) { byte[] buffer = new byte[65536]; int count; while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count); }
        this.library.bind(new JSObject().put("mediaId", recording.getString("mediaId")).put("key", media.id).put("kind", media.kind).put("file", new JSObject().put("name", file.getName()).put("size", file.length()).put("lastModified", file.lastModified()).put("sha256", FolderCrypto.hex(digest.digest()))));
    }
}

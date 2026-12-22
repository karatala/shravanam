package org.karatala.shravanam.player;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Cover for the notification and the lock screen with the rules of src/recording-cover.ts: the saved cover of the recording or its source, then the public YouTube picture. Never matches by title. */
final class RecordingCovers {
    private static final int SIZE = 512;
    private static final int MAX_DOWNLOAD = 2 * 1024 * 1024;
    private RecordingCovers() {}

    /** Reads the library and may use the network, so call it on a worker thread. Returns a small JPEG or null. */
    static byte[] read(Context context, MediaFile file) throws Exception {
        String videoId = file.youtube() ? YouTubeSource.parse(file.uri.toString()).videoId : null;
        try {
            JSONObject store = LibraryPlugin.portableLibrary(context), bindings = store.optJSONObject("bindings"), binding = bindings == null ? null : bindings.optJSONObject(file.id);
            JSONArray records = store.getJSONObject("library").getJSONArray("records");
            Set<String> seen = new HashSet<>();
            Map<String, String> sources = new HashMap<>(), media = new HashMap<>(), covers = new HashMap<>();
            for (int idx = 0; idx < records.length(); idx++) {
                JSONObject record = records.optJSONObject(idx), value = record == null ? null : record.optJSONObject("value");
                if (value == null || !seen.add(record.optString("id"))) continue;
                String kind = record.optString("kind");
                if (kind.equals("source")) sources.put(record.optString("id"), value.optString("url"));
                else if (kind.equals("media")) media.put(record.optString("id"), value.isNull("sourceId") ? "" : value.optString("sourceId"));
                else if (kind.equals("image") && value.optString("role").equals("cover")) covers.putIfAbsent(value.optString("targetId"), value.optString("dataUrl"));
            }
            String mediaId = binding == null ? "" : binding.optString("mediaId");
            if (!media.containsKey(mediaId)) mediaId = file.online() ? RecordingCovers.bySource(media, sources, RecordingCovers.key(file.uri.toString())) : "";
            String sourceId = media.getOrDefault(mediaId, ""), saved = covers.containsKey(mediaId) ? covers.get(mediaId) : covers.get(sourceId);
            byte[] picture = saved == null ? null : RecordingCovers.scaled(Base64.decode(saved.substring(saved.indexOf(',') + 1), Base64.DEFAULT), false);
            if (picture != null) return picture;
            if (videoId == null && sources.containsKey(sourceId)) {
                try { videoId = YouTubeSource.parse(sources.get(sourceId)).videoId; } catch (IllegalArgumentException notYouTube) { /* Other sites have no public picture address. */ }
            }
        } catch (Exception failure) { PlaybackDiagnostics.record("cover.library.failed", "Cannot read the saved cover", failure); }
        return videoId == null ? null : RecordingCovers.scaled(RecordingCovers.download("https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg"), true);
    }

    private static String bySource(Map<String, String> media, Map<String, String> sources, String key) {
        String found = "";
        for (Map.Entry<String, String> entry : media.entrySet()) {
            String url = sources.get(entry.getValue());
            if (url == null || !key.equals(RecordingCovers.key(url))) continue;
            if (!found.isEmpty()) return "";
            found = entry.getKey();
        }
        return found;
    }

    private static String key(String url) {
        try { return "youtube:" + YouTubeSource.parse(url).videoId; }
        catch (IllegalArgumentException notYouTube) { return url.split("#", 2)[0]; }
    }

    private static byte[] download(String address) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(8000);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("Cover status " + connection.getResponseCode());
            ByteArrayOutputStream result = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            try (InputStream input = connection.getInputStream()) {
                for (int count; (count = input.read(buffer)) >= 0;) {
                    if (result.size() + count > MAX_DOWNLOAD || Thread.currentThread().isInterrupted()) throw new IOException("Cover download stopped");
                    result.write(buffer, 0, count);
                }
            }
            return result.toByteArray();
        } finally { connection.disconnect(); }
    }

    /** The YouTube picture is 4:3 with black bars above and below the frame; wide keeps only the 16:9 frame. */
    private static byte[] scaled(byte[] source, boolean wide) {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(source, 0, source.length, options);
        if (options.outWidth <= 0 || options.outHeight <= 0) return null;
        int largest = Math.max(options.outWidth, options.outHeight);
        options.inJustDecodeBounds = false;
        options.inSampleSize = 1;
        while (largest / (options.inSampleSize * 2) >= SIZE) options.inSampleSize *= 2;
        Bitmap bitmap = BitmapFactory.decodeByteArray(source, 0, source.length, options);
        if (bitmap == null) return null;
        int width = bitmap.getWidth(), height = bitmap.getHeight();
        if (wide && height * 16 > width * 9) {
            int frame = width * 9 / 16;
            bitmap = Bitmap.createBitmap(bitmap, 0, (height - frame) / 2, width, frame);
            height = frame;
        }
        if (Math.max(width, height) > SIZE) {
            float scale = (float) SIZE / Math.max(width, height);
            bitmap = Bitmap.createScaledBitmap(bitmap, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), true);
        }
        ByteArrayOutputStream result = new ByteArrayOutputStream();
        return bitmap.compress(Bitmap.CompressFormat.JPEG, 85, result) ? result.toByteArray() : null;
    }
}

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
import org.json.JSONObject;

/** Cover for the notification and the lock screen with the rules of src/recording-cover.ts: the saved cover of the recording or its source, then the public YouTube picture. Never matches by title. */
final class RecordingCovers {
    private static final int SIZE = 512;
    private static final int MAX_DOWNLOAD = 2 * 1024 * 1024;
    private RecordingCovers() {}

    /** Reads the library and may use the network, so call it on a worker thread. Returns a small JPEG or null. */
    static byte[] read(Context context, MediaFile file) throws Exception {
        String address = file.youtube() ? "https://i.ytimg.com/vi/" + YouTubeSource.parse(file.uri.toString()).videoId + "/hqdefault.jpg" : null;
        try {
            String found = ProfileData.ask(context, new JSONObject().put("type", "cover").put("key", file.id).putOpt("url", file.online() ? file.uri.toString() : null)).optString("cover", "");
            if (found.startsWith("data:")) { byte[] picture = RecordingCovers.scaled(Base64.decode(found.substring(found.indexOf(',') + 1), Base64.DEFAULT), false); if (picture != null) return picture; }
            else if (found.startsWith("https://i.ytimg.com/vi/")) address = found;
        } catch (Exception failure) { PlaybackDiagnostics.record("cover.library.failed", "Cannot read the saved cover", failure); }
        return address == null ? null : RecordingCovers.scaled(RecordingCovers.download(address), true);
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

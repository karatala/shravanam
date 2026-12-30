package org.karatala.shravanam.player;

import android.content.Context;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLException;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Iterator;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

final class YouTubeLibraryMetadata {
    private static String boundedText(InputStream input, int limit) throws IOException {
        try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = stream.read(buffer)) != -1) {
                if (output.size() + count > limit) throw new IOException("Subtitle text exceeds the import limit");
                output.write(buffer, 0, count);
            }
            return new String(output.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    static JSObject read(Context context, String url, String language, String processId) throws Exception { return read(context, url, language, processId, false, 50); }

    /**
     * The large cover of the chosen quality from the cover cache of this device (src/cover-cache.ts): one file with the data URL per source and quality in cacheDir,
     * never in the library. The page gives the size limit; the files that were not opened for the longest time go first.
     */
    static synchronized JSObject coverOnly(Context context, String videoId, long limitBytes) throws Exception {
        if (videoId == null || !videoId.matches("[\\w-]{11}")) throw new IllegalArgumentException("Invalid video ID");
        JSObject result = new JSObject();
        String quality = coverQuality();
        if ("normal".equals(quality)) { result.put("thumbnail", JSONObject.NULL); return result; }
        File folder = new File(context.getCacheDir(), "cover-cache");
        File file = new File(folder, videoId + "-" + quality + ".cover");
        if (file.isFile()) {
            file.setLastModified(System.currentTimeMillis());
            result.put("thumbnail", new String(java.nio.file.Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
            return result;
        }
        JSONObject options = new JSONObject(boundedText(context.getResources().openRawResource(R.raw.shravanam_youtube_metadata), 4096));
        Object found = cover(videoId, options.getJSONObject("artwork"), quality);
        if (found instanceof String) {
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Cannot create the cover cache");
            File part = new File(folder, file.getName() + ".part");
            java.nio.file.Files.write(part.toPath(), ((String) found).getBytes(StandardCharsets.UTF_8));
            if (!part.renameTo(file)) throw new IOException("Cannot save the cover");
            evict(folder, limitBytes);
        }
        result.put("thumbnail", found);
        return result;
    }

    private static void evict(File folder, long limitBytes) {
        File[] files = folder.listFiles((parent, name) -> name.endsWith(".cover"));
        if (files == null) return;
        java.util.Arrays.sort(files, (first, second) -> Long.compare(first.lastModified(), second.lastModified()));
        long total = 0;
        for (File item : files) total += item.length();
        for (File item : files) { if (total <= limitBytes) break; long size = item.length(); if (item.delete()) total -= size; }
    }

    static boolean validQuality(String quality) { return "normal".equals(quality) || "720".equals(quality) || "max".equals(quality); }
    /** `[Covers] Quality` of config.ini, 720 by default (src/youtube-library.ts). */
    static String coverQuality() { Object saved = ProfileData.values("covers").get("Quality"); return saved != null && validQuality(saved.toString()) ? saved.toString() : "720"; }

    /** Tries the sizes of the quality from the largest; a missing (404 placeholder), wrong or too large reply goes to the next size, within one deadline. The library always gets the normal 320 px cover. */
    private static Object cover(String videoId, JSONObject policy, String quality) {
        try {
            org.json.JSONArray templates = policy.getJSONObject("urlTemplates").getJSONArray(quality);
            long deadline = android.os.SystemClock.elapsedRealtime() + policy.optInt("timeoutMs", 8000);
            for (int idx = 0; idx < templates.length(); idx++) {
                long left = deadline - android.os.SystemClock.elapsedRealtime();
                if (left <= 0 || Thread.currentThread().isInterrupted()) break;
                Object found = coverOnce(templates.getString(idx).replace("{id}", videoId), policy, (int) left);
                if (found != JSONObject.NULL) return found;
            }
        } catch (Exception failure) { return JSONObject.NULL; }
        return JSONObject.NULL;
    }

    private static Object coverOnce(String address, JSONObject policy, int timeout) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(address).openConnection(); connection.setConnectTimeout(timeout); connection.setReadTimeout(timeout); connection.setInstanceFollowRedirects(false);
            int limit = policy.getInt("maxBytes");
            if (connection.getResponseCode() != 200 || connection.getContentLengthLong() > limit) return JSONObject.NULL;
            String type = connection.getContentType();
            if (type == null) return JSONObject.NULL;
            type = type.split(";")[0].trim().toLowerCase(java.util.Locale.ROOT);
            if (!"image/jpeg".equals(type) && !"image/png".equals(type) && !"image/webp".equals(type)) return JSONObject.NULL;
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                long deadline = android.os.SystemClock.elapsedRealtime() + timeout;
                while ((count = input.read(buffer)) != -1) {
                    if (Thread.currentThread().isInterrupted() || android.os.SystemClock.elapsedRealtime() > deadline || output.size() + count > limit) return JSONObject.NULL;
                    output.write(buffer, 0, count);
                }
                return "data:" + type + ";base64," + Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP);
            }
        } catch (Exception failure) { return JSONObject.NULL; }
        finally { if (connection != null) connection.disconnect(); }
    }

    static JSObject read(Context context, String url, String language, String processId, boolean comments, int limit) throws Exception {
        YouTubeSource source = YouTubeSource.parse(url);
        if (language == null || language.equalsIgnoreCase("all") || !language.matches("[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}")) throw new IllegalArgumentException("Invalid subtitle language");
        YouTubeRuntime.initialize(context);
        JSONObject options = new JSONObject(boundedText(context.getResources().openRawResource(R.raw.shravanam_youtube_metadata), 4096));
        boolean validLimit = false;
        JSONArray limits = options.getJSONObject("comments").getJSONArray("limits");
        for (int idx = 0; idx < limits.length(); idx++) if (limits.getInt(idx) == limit) validLimit = true;
        if (comments && !validLimit) throw new IllegalArgumentException("Invalid comment limit");
        File directory = new File(context.getCacheDir(), "yt-text-" + UUID.randomUUID());
        if (!directory.mkdir()) throw new IOException("Cannot create subtitle directory");
        try {
            String metadata;
            try { metadata = extract(source, language, directory, processId, options, YouTubeRuntime.PRIMARY_CLIENT, comments, limit, false); }
            catch (YoutubeDLException failure) {
                if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
                metadata = extract(source, language, directory, processId, options, YouTubeRuntime.FALLBACK_CLIENT, comments, limit, false);
            }
            if (metadata.length() > 4000000) throw new IOException("Too much YouTube text");
            JSONObject info = new JSONObject(metadata);
            if (!source.videoId.equals(info.getString("id"))) throw new IOException("Unexpected source");
            JSObject result = new JSObject();
            result.put("videoId", source.videoId);
            if (comments) {
                JSONArray input = info.optJSONArray("comments"), output = new JSONArray();
                if (input != null) for (int idx = 0; idx < Math.min(input.length(), limit); idx++) {
                    JSONObject item = input.optJSONObject(idx);
                    if (item != null) output.put(new JSONObject().put("id", item.optString("id")).put("author", item.optString("author")).put("text", item.optString("text")).put("is_pinned", item.optBoolean("is_pinned")).put("author_is_uploader", item.optBoolean("author_is_uploader")));
                }
                result.put("comments", output); result.put("chapters", new JSONArray()); result.put("subtitles", JSONObject.NULL);
                return result;
            }
            boolean captionFailed = false; java.util.concurrent.atomic.AtomicBoolean captionDone = new java.util.concurrent.atomic.AtomicBoolean(); java.util.Timer captionDeadline = new java.util.Timer(true);
            captionDeadline.schedule(new java.util.TimerTask() { @Override public void run() { if (!captionDone.get()) { try { YoutubeDL.INSTANCE.destroyProcessById(processId); } catch (Exception ignored) { /* The outer request retains its own deadline. */ } } } }, 15000);
            try { extract(source, language, directory, processId, options, YouTubeRuntime.PRIMARY_CLIENT, false, limit, true); }
            catch (Exception failure) { if (Thread.currentThread().isInterrupted()) throw new InterruptedException(); captionFailed = true; PlaybackDiagnostics.record("metadata.subtitles.partial", "Description and chapters retained; optional captions unavailable", failure); }
            finally { captionDone.set(true); captionDeadline.cancel(); }
            File track = captionFile(directory, language); String subtitleLanguage = language;
            if (!track.isFile() && !"en".equalsIgnoreCase(language)) { track = captionFile(directory, "en"); subtitleLanguage = "en"; }
            JSONArray chapters = info.optJSONArray("chapters");
            JSONArray clean = new JSONArray();
            if (chapters != null) {
                if (chapters.length() > 2000) throw new IOException("Too many chapters");
                for (int idx = 0; idx < chapters.length(); idx++) {
                    JSONObject chapter = chapters.optJSONObject(idx);
                    if (chapter == null) continue;
                    JSONObject item = new JSONObject();
                    item.put("start_time", chapter.opt("start_time"));
                    item.put("end_time", chapter.opt("end_time"));
                    item.put("title", chapter.optString("title"));
                    clean.put(item);
                }
            }
            result.put("chapters", clean);
            result.put("duration", info.opt("duration"));
            String description = info.optString("description", "");
            result.put("description", description.substring(0, Math.min(description.length(), 1000000)));
            Object subtitles = JSONObject.NULL;
            try { if (track.isFile()) subtitles = boundedText(new FileInputStream(track), 1000000); } catch (IOException failure) { captionFailed = true; PlaybackDiagnostics.record("metadata.subtitles.partial", "Optional subtitle file could not be read", failure); }
            result.put("subtitles", subtitles);
            result.put("subtitleLanguage", subtitleLanguage);
            Object thumbnail = cover(source.videoId, options.getJSONObject("artwork"), "normal");
            if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
            result.put("thumbnail", thumbnail);
            result.put("acquisition", new JSONObject().put("subtitles", subtitles != JSONObject.NULL ? "ready" : captionFailed ? "failed" : "missing").put("cover", thumbnail != JSONObject.NULL ? "ready" : "missing"));
            return result;
        } finally {
            File[] files = directory.listFiles();
            if (files != null) for (File file : files) file.delete();
            directory.delete();
        }
    }

    /** The caption file of this language: SRT, or WebVTT when YouTube gave no SRT. */
    static File captionFile(File directory, String language) {
        File srt = new File(directory, "track." + language + ".srt");
        return srt.isFile() ? srt : new File(directory, "track." + language + ".vtt");
    }

    private static String extract(YouTubeSource source, String language, File directory, String processId, JSONObject options, String client, boolean comments, int limit, boolean captions) throws Exception {
        if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
        YoutubeDLRequest request = new YoutubeDLRequest(source.url);
        YouTubeRuntime.configure(request, client);
        JSONArray flags = options.getJSONArray("flags");
        for (int idx = 0; idx < flags.length(); idx++) request.addOption(flags.getString(idx));
        JSONObject values = options.getJSONObject("values");
        for (Iterator<String> keys = values.keys(); keys.hasNext();) {
            String option = keys.next();
            request.addOption(option, comments && "--print".equals(option) ? options.getJSONObject("comments").getString("print") : values.getString(option));
        }
        if (comments) {
            JSONObject policy = options.getJSONObject("comments");
            JSONArray commentFlags = policy.getJSONArray("flags");
            for (int idx = 0; idx < commentFlags.length(); idx++) request.addOption(commentFlags.getString(idx));
            request.addOption("--extractor-args", "youtube:player_client=" + client + ";" + policy.getString("arguments").replace("{limit}", String.valueOf(limit)));
        }
        if (captions) { JSONArray captionFlags = options.getJSONArray("captionFlags"); for (int index = 0; index < captionFlags.length(); index++) request.addOption(captionFlags.getString(index)); }
        request.addOption("--sub-langs", "en".equalsIgnoreCase(language) ? language : language + ",en").addOption("-P", directory.getAbsolutePath());
        return YoutubeDL.INSTANCE.execute(request, processId).getOut();
    }
}

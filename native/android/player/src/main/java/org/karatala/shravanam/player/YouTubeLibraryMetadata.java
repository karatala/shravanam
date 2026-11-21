package org.karatala.shravanam.player;

import android.content.Context;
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

    static JSObject read(Context context, String url, String language, String processId) throws Exception {
        YouTubeSource source = YouTubeSource.parse(url);
        if (language == null || language.equalsIgnoreCase("all") || !language.matches("[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}")) throw new IllegalArgumentException("Invalid subtitle language");
        YouTubeRuntime.initialize(context);
        JSONObject options = new JSONObject(boundedText(context.getResources().openRawResource(R.raw.shravanam_youtube_metadata), 4096));
        File directory = new File(context.getCacheDir(), "yt-text-" + UUID.randomUUID());
        if (!directory.mkdir()) throw new IOException("Cannot create subtitle directory");
        try {
            String metadata;
            try { metadata = extract(source, language, directory, processId, options, YouTubeRuntime.PRIMARY_CLIENT); }
            catch (YoutubeDLException failure) {
                if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
                metadata = extract(source, language, directory, processId, options, YouTubeRuntime.FALLBACK_CLIENT);
            }
            if (metadata.length() > 1000000) throw new IOException("Too many chapters");
            JSONObject info = new JSONObject(metadata);
            if (!source.videoId.equals(info.getString("id"))) throw new IOException("Unexpected source");
            File track = new File(directory, "track." + language + ".vtt");
            JSObject result = new JSObject();
            result.put("videoId", source.videoId);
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
            result.put("subtitles", track.isFile() ? boundedText(new FileInputStream(track), 1000000) : JSONObject.NULL);
            return result;
        } finally {
            File[] files = directory.listFiles();
            if (files != null) for (File file : files) file.delete();
            directory.delete();
        }
    }

    private static String extract(YouTubeSource source, String language, File directory, String processId, JSONObject options, String client) throws Exception {
        if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
        YoutubeDLRequest request = new YoutubeDLRequest(source.url);
        YouTubeRuntime.configure(request, client);
        JSONArray flags = options.getJSONArray("flags");
        for (int idx = 0; idx < flags.length(); idx++) request.addOption(flags.getString(idx));
        JSONObject values = options.getJSONObject("values");
        for (Iterator<String> keys = values.keys(); keys.hasNext();) {
            String option = keys.next();
            request.addOption(option, values.getString(option));
        }
        request.addOption("--sub-langs", language).addOption("-P", directory.getAbsolutePath());
        return YoutubeDL.INSTANCE.execute(request, processId).getOut();
    }
}

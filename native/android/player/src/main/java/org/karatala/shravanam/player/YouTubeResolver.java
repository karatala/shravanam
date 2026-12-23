package org.karatala.shravanam.player;

import android.content.Context;
import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;
import com.yausername.youtubedl_android.YoutubeDLException;
import java.net.URI;
import java.io.IOException;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Iterator;
import java.util.HashSet;
import java.util.Set;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

@OptIn(markerClass = UnstableApi.class)
final class YouTubeResolver {
    static final class UnsupportedLive extends Exception {}
    /** refused: YouTube answered HTTP 403 to every probed stream, so the link was found but this network or device was not allowed to read it. */
    /** True when the extractor could not reach YouTube at all: no DNS answer, no route or a socket timeout. Such a failure says nothing about the video. */
    static boolean offline(Throwable failure) {
        int depth = 0;
        for (Throwable cause = failure; cause != null && depth++ < 8; cause = cause.getCause()) {
            String message = String.valueOf(cause.getMessage()).toLowerCase(java.util.Locale.ROOT);
            if (cause instanceof java.net.UnknownHostException || message.contains("no address associated with hostname") || message.contains("temporary failure in name resolution") || message.contains("network is unreachable") || message.contains("failed to resolve")) return true;
        }
        return false;
    }
    static final class UnavailableStream extends IOException { final boolean refused; UnavailableStream(String message, boolean refused) { super(message); this.refused = refused; } }
    static final class Stream {
        final String url;
        final String title;
        final Map<String, String> headers;
        final String formatId;
        final String extension;
        final long length;
        Stream(String url, String title, Map<String, String> headers) { this(url, title, headers, "", "", 0); }
        Stream(String url, String title, Map<String, String> headers, String formatId, String extension, long length) { this.url = url; this.title = title; this.headers = Collections.unmodifiableMap(headers); this.formatId = formatId; this.extension = extension; this.length = length; }
    }

    static Stream resolve(Context context, YouTubeSource source, String processId) throws Exception {
        return resolve(context, source, processId, 0);
    }

    static Stream resolveVideo(Context context, YouTubeSource source, String processId) throws Exception {
        return resolve(context, source, processId, 1080);
    }

    /** The video-only stream up to maxHeight (480, 720 or 1080): the same choice for Watch playback and for a video download of that quality. */
    static Stream resolveVideo(Context context, YouTubeSource source, String processId, int maxHeight) throws Exception {
        return resolve(context, source, processId, DownloadProtocol.quality(maxHeight));
    }

    // height 0 selects the shared audio format; otherwise the video-only stream up to that height.
    private static Stream resolve(Context context, YouTubeSource source, String processId, int height) throws Exception {
        boolean video = height > 0;
        PlaybackDiagnostics.initialize(context);
        String stage = video ? "youtube.video" : "youtube.audio";
        PlaybackDiagnostics.record(stage + ".init", processId);
        try { YouTubeRuntime.initialize(context); }
        catch (LinkageError failure) { throw new IOException("Cannot initialize the packaged YouTube runtime", failure); }
        try { return extract(context, source, processId, height, YouTubeRuntime.PRIMARY_CLIENT); }
        catch (YoutubeDLException | UnavailableStream failure) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
            PlaybackDiagnostics.record(stage + ".client.fallback", processId + " visionOS unavailable; trying web_embedded", failure);
            try { return extract(context, source, processId, height, YouTubeRuntime.FALLBACK_CLIENT); }
            catch (YoutubeDLException | UnavailableStream fallback) { if (Thread.currentThread().isInterrupted()) throw new InterruptedException(); throw DownloadFailure.afterFallback(failure, fallback); }
        }
    }

    private static Stream extract(Context context, YouTubeSource source, String processId, int height, String client) throws Exception {
        boolean video = height > 0;
        String stage = video ? "youtube.video" : "youtube.audio";
        if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
        YoutubeDLRequest request = new YoutubeDLRequest(source.url);
        YouTubeRuntime.configure(request, client);
        for (String option : new String[] { "--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-playlist", "--no-check-formats", "--skip-download", "--dump-single-json" }) request.addOption(option);
        request.addOption("--socket-timeout", "15").addOption("--retries", "1").addOption("--extractor-retries", "1").addOption("-f", video ? "bestvideo[protocol=https][height<=" + height + "]/best[protocol=https][height<=" + height + "]" : MediaCache.audioFormat(context));
        if (video) request.addOption("-S", "res:" + height + ",vcodec:h264");
        if (PlaybackDiagnostics.enabled(context)) request.addOption("--verbose");
        PlaybackDiagnostics.record(stage + ".extract", processId + " client=" + client + "; network timeout 15s");
        YoutubeDLResponse response = YoutubeDL.INSTANCE.execute(request, processId);
        PlaybackDiagnostics.record(stage + ".extract.done", processId + " exit=" + response.getExitCode() + " elapsedMs=" + response.getElapsedTime() + "\n" + response.getErr());
        String output = response.getOut();
        PlaybackDiagnostics.record(stage + ".parse", processId + " metadataChars=" + output.length());
        Stream selected = parse(output, source, height);
        int status = probe(selected, stage, processId, 1);
        if (status == 0) return selected;
        boolean refused = status == 403;
        JSONObject info = new JSONObject(output);
        JSONArray formats = info.optJSONArray("formats");
        Set<String> tried = new HashSet<>();
        tried.add(selected.url);
        // yt-dlp format checks use a temporary media file. Probe alternatives in memory instead.
        if (formats != null) for (int pass = 0; pass < 2; pass++) for (int idx = formats.length() - 1; idx >= 0; idx--) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
            JSONObject candidate = formats.getJSONObject(idx);
            String otherCodec = candidate.optString(video ? "acodec" : "vcodec", "none");
            if (candidate.optBoolean("has_drm") || (otherCodec.equals("none") != (pass == 0))) continue;
            Stream alternative;
            try { alternative = stream(info, candidate, height); }
            catch (Exception failure) { continue; }
            if (!tried.add(alternative.url)) continue;
            if (tried.size() > 3) throw new UnavailableStream("No available " + (video ? "video" : "audio") + " stream after 3 probes; see HTTP probe results", refused);
            status = probe(alternative, stage, processId, tried.size());
            if (status == 0) return alternative;
            refused &= status == 403;
        }
        throw new UnavailableStream("No available " + (video ? "video" : "audio") + " stream after " + tried.size() + " probes; see HTTP probe results", refused);
    }

    private static int probe(Stream stream, String stage, String processId, int attempt) throws InterruptedException {
        return YouTubeHttp.probe(YouTubeHttp.factory(stream.headers, stage + ".probe").createDataSource(), stream.url, stage, processId, attempt);
    }

    static Stream parse(String output, YouTubeSource source) throws Exception {
        return parse(output, source, 0);
    }

    static Stream parse(String output, YouTubeSource source, boolean video) throws Exception {
        return parse(output, source, video ? 1080 : 0);
    }

    static Stream parse(String output, YouTubeSource source, int height) throws Exception {
        boolean video = height > 0;
        if (output.length() > 8 * 1024 * 1024) throw new IllegalArgumentException("YouTube metadata is too large");
        JSONObject info = new JSONObject(output);
        if (!source.videoId.equals(info.optString("id")) || "playlist".equals(info.optString("_type"))) throw new IllegalArgumentException("Unexpected source");
        if (info.optBoolean("is_live") || "is_upcoming".equals(info.optString("live_status"))) throw new UnsupportedLive();
        JSONObject format = info;
        JSONArray formats = info.optJSONArray("requested_formats");
        if (formats != null) {
            format = null;
            for (int idx = 0; idx < formats.length(); idx++) {
                JSONObject candidate = formats.getJSONObject(idx);
                String codec = candidate.optString(video ? "vcodec" : "acodec");
                if (!codec.isEmpty() && !codec.equals("none")) { format = candidate; break; }
            }
        }
        return stream(info, format, height);
    }

    private static Stream stream(JSONObject info, JSONObject format, int height) throws Exception {
        boolean video = height > 0;
        String codec = format == null ? "" : format.optString(video ? "vcodec" : "acodec");
        if (format == null || codec.isEmpty() || codec.equals("none") || !"https".equals(format.optString("protocol")) || (video && format.optInt("height") > height)) throw new IllegalArgumentException("Missing supported stream");
        URI uri = new URI(format.getString("url"));
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || !uri.getHost().endsWith(".googlevideo.com") || uri.getPort() != -1 || uri.getRawUserInfo() != null || uri.getRawFragment() != null) throw new IllegalArgumentException("Unsupported stream address");
        JSONObject headerValues = format.optJSONObject("http_headers");
        if (headerValues == null) headerValues = info.optJSONObject("http_headers");
        Map<String, String> headers = new LinkedHashMap<>();
        if (headerValues != null) {
            if (headerValues.length() > 32) throw new IllegalArgumentException("Too many stream headers");
            for (Iterator<String> names = headerValues.keys(); names.hasNext();) {
                String name = names.next();
                Object value = headerValues.get(name);
                if (!name.matches("[A-Za-z0-9-]+") || !(value instanceof String) || ((String) value).length() > 8192 || ((String) value).matches("(?s).*[\\r\\n\\x00].*")) throw new IllegalArgumentException("Invalid stream header");
                headers.put(name, (String) value);
            }
        }
        String title = info.optString("title", info.getString("id"));
        if (title.trim().isEmpty()) title = info.getString("id");
        PlaybackDiagnostics.record(video ? "youtube.video.format" : "youtube.audio.format", "format=" + format.optString("format_id") + " acodec=" + format.optString("acodec") + " vcodec=" + format.optString("vcodec") + " protocol=https height=" + format.optInt("height"));
        long length = format.optLong("filesize", 0);
        if (length <= 0) {
            String query = uri.getRawQuery() == null ? "" : uri.getRawQuery();
            java.util.regex.Matcher clen = java.util.regex.Pattern.compile("(?:^|&)clen=(\\d{1,15})(?:&|$)").matcher(query);
            if (clen.find()) length = Long.parseLong(clen.group(1));
        }
        String extension = format.optString("ext");
        return new Stream(uri.toString(), title.substring(0, Math.min(300, title.length())), headers, format.optString("format_id"), extension.matches("m4a|mp4|webm|opus|ogg|mp3|aac") ? extension : "", length);
    }
}

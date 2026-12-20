package org.karatala.shravanam.player;

import android.content.Context;
import android.net.Uri;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import com.getcapacitor.JSObject;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

// One private byte cache for streamed media. Playback and downloads share it, so the same bytes are not transferred twice.
// YouTube keys contain the video ID, selected format and length; site keys contain the private site recording ID. Keys never contain signed stream addresses.
@OptIn(markerClass = UnstableApi.class)
final class MediaCache {
    private static SimpleCache cache;
    private static JSONObject policy;
    private static final Set<String> filling = new HashSet<>();
    private static final Map<String, YouTubeResolver.Stream> streams = new LinkedHashMap<>();
    private static final Map<String, YouTubeResolver.Stream> videoStreams = new LinkedHashMap<>();

    private MediaCache() {}

    static synchronized JSONObject policy(Context context) throws IOException {
        if (policy == null) {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(context.getResources().openRawResource(R.raw.shravanam_download_policy), StandardCharsets.UTF_8))) { policy = new JSONObject(reader.readLine()); }
            catch (org.json.JSONException failure) { throw new IOException("Cannot read download defaults", failure); }
        }
        return policy;
    }

    static String audioFormat(Context context) throws IOException { return policy(context).optString("audioFormat", "bestaudio[protocol=https]/best[protocol=https]"); }

    static long saveAfterMs(Context context) throws IOException { return Math.max(0, policy(context).optLong("saveAfterSeconds", 30)) * 1000; }

    static synchronized SimpleCache get(Context context) throws IOException {
        if (cache == null) {
            long limit = policy(context).optLong("cacheBytes", 0);
            if (limit <= 0) throw new IOException("Invalid media cache limit");
            cache = new SimpleCache(new File(context.getApplicationContext().getNoBackupFilesDir(), "media-cache"), new LeastRecentlyUsedCacheEvictor(limit), new StandaloneDatabaseProvider(context.getApplicationContext()));
        }
        return cache;
    }

    static String key(String videoId, YouTubeResolver.Stream stream) {
        if (!videoId.matches("[A-Za-z0-9_-]{11}") || !stream.formatId.matches("[A-Za-z0-9_-]{1,40}") || stream.length <= 0) return null;
        return "yt:" + videoId + ":" + stream.formatId + ":" + stream.length;
    }

    /** The key of a site recording; the ID is the SHA-256 from SiteMedia.id. Its length is learned from the first response. */
    static String siteKey(String siteId) { return siteId != null && siteId.matches("[a-f0-9]{64}") ? "site:" + siteId : null; }

    // A reading source does not write. It reads cached ranges and switches to the cache when a download fills the range it streams.
    static DataSource.Factory factory(Context context, DataSource.Factory upstream, boolean writing) throws IOException {
        CacheDataSource.Factory factory = new CacheDataSource.Factory().setCache(get(context)).setUpstreamDataSourceFactory(upstream).setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
        if (!writing) factory.setCacheWriteDataSinkFactory(null);
        return factory;
    }

    static CacheDataSource writer(Context context, DataSource.Factory upstream) throws IOException {
        return new CacheDataSource.Factory().setCache(get(context)).setUpstreamDataSourceFactory(upstream).createDataSource();
    }

    static synchronized boolean filling(String videoId) { return filling.contains(videoId); }

    static synchronized void filling(String videoId, boolean active) { if (active) filling.add(videoId); else filling.remove(videoId); }

    static synchronized void remember(String videoId, YouTubeResolver.Stream stream) {
        streams.remove(videoId);
        streams.put(videoId, stream);
        while (streams.size() > 20) streams.remove(streams.keySet().iterator().next());
    }

    static synchronized YouTubeResolver.Stream remembered(String videoId) { return streams.get(videoId); }

    static synchronized void forget(String videoId) { streams.remove(videoId); }

    /** The video-only stream of a video download, by video ID and maximum height, so playback in Watch reads the same key that the download fills. */
    static synchronized void rememberVideo(String videoId, int height, YouTubeResolver.Stream stream) {
        String id = videoId + "@" + height;
        videoStreams.remove(id);
        videoStreams.put(id, stream);
        while (videoStreams.size() > 10) videoStreams.remove(videoStreams.keySet().iterator().next());
    }

    static synchronized YouTubeResolver.Stream rememberedVideo(String videoId, int height) { return videoStreams.get(videoId + "@" + height); }

    static synchronized void forgetVideo(String videoId, int height) { videoStreams.remove(videoId + "@" + height); }

    /** Content length that the cache learned from the response, or -1 while it is unknown. */
    static long length(Context context, String key) throws IOException { return androidx.media3.datasource.cache.ContentMetadata.getContentLength(get(context).getContentMetadata(key)); }

    static boolean complete(Context context, String key, long length) throws IOException { return length > 0 && get(context).isCached(key, 0, length); }

    static long cached(Context context, String key, long length) throws IOException { return get(context).getCachedBytes(key, 0, length); }

    /** Cached media by web address, for the cache icon on recording cards. The list stays empty until playback or a download opens the cache. */
    static synchronized JSONArray streams(String currentKey, String currentUrl, boolean active) {
        JSONArray streams = new JSONArray();
        if (cache == null) return streams;
        for (String key : cache.getKeys()) {
            boolean current = key.equals(currentKey), youtube = key.startsWith("yt:");
            String url = youtube ? "https://www.youtube.com/watch?v=" + key.split(":")[1] : current ? currentUrl : "";
            long total = youtube ? Long.parseLong(key.substring(key.lastIndexOf(':') + 1)) : androidx.media3.datasource.cache.ContentMetadata.getContentLength(cache.getContentMetadata(key));
            if (url.isEmpty() || total <= 0) continue;
            streams.put(new JSObject().put("url", url).put("bytes", cache.getCachedBytes(key, 0, total)).put("total", total).put("active", current && active));
        }
        return streams;
    }

    static void export(Context context, String key, long length, File target) throws IOException {
        SimpleCache store = get(context);
        if (!store.isCached(key, 0, length)) throw new IOException("The cached media is incomplete");
        File part = new File(target.getPath() + ".part");
        DataSource source = new CacheDataSource.Factory().setCache(store).setUpstreamDataSourceFactory(null).setCacheWriteDataSinkFactory(null).createDataSource();
        long copied = 0;
        try (FileOutputStream output = new FileOutputStream(part)) {
            source.open(new DataSpec.Builder().setUri(Uri.parse("shravanam-cache://" + key)).setKey(key).setLength(length).build());
            byte[] buffer = new byte[64 * 1024];
            for (int read; (read = source.read(buffer, 0, buffer.length)) != C.RESULT_END_OF_INPUT;) {
                if (Thread.currentThread().isInterrupted()) throw new java.io.InterruptedIOException("Export cancelled");
                output.write(buffer, 0, read);
                copied += read;
            }
            output.getFD().sync();
        } finally { source.close(); }
        if (copied != length) { if (!part.delete()) PlaybackDiagnostics.record("cache.export.cleanup.failed", "Cannot remove an incomplete export"); throw new IOException("The cached media length changed"); }
        if (target.exists() && !target.delete()) throw new IOException("Cannot replace the previous offline file");
        if (!part.renameTo(target)) throw new IOException("Cannot save the offline media file");
    }

    static void remove(Context context, String key) {
        try { get(context).removeResource(key); }
        catch (IOException | RuntimeException failure) { PlaybackDiagnostics.record("cache.remove.failed", "The cache will release the bytes later", failure); }
    }
}

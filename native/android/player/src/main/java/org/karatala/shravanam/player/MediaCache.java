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
import androidx.media3.datasource.cache.Cache;
import androidx.media3.datasource.cache.CacheEvictor;
import androidx.media3.datasource.cache.CacheSpan;
import androidx.media3.datasource.cache.SimpleCache;
import com.getcapacitor.JSObject;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONObject;

// One private byte cache for streamed media. Playback and downloads share it, so the same bytes are not transferred twice.
// YouTube keys contain the video ID, selected format and length; site keys contain the private site recording ID. Keys never contain signed stream addresses.
@OptIn(markerClass = UnstableApi.class)
final class MediaCache {
    private static SimpleCache cache;
    private static JSONObject policy;
    // The evictor reads these two while the cache is locked, so they need no lock of this class.
    private static final Set<String> filling = ConcurrentHashMap.newKeySet();
    private static volatile long limitBytes;
    private static final Map<String, YouTubeResolver.Stream> streams = new LinkedHashMap<>();
    private static final Map<String, YouTubeResolver.Stream> videoStreams = new LinkedHashMap<>();

    /** Removes the least recently used bytes over the limit. The bytes that a download fills now stay until the download takes them. */
    private static final class Evictor implements CacheEvictor {
        private final TreeSet<CacheSpan> spans = new TreeSet<>((first, second) -> first.lastTouchTimestamp == second.lastTouchTimestamp ? first.compareTo(second) : Long.compare(first.lastTouchTimestamp, second.lastTouchTimestamp));
        private long size;
        @Override public boolean requiresCacheSpanTouches() { return true; }
        @Override public void onCacheInitialized() { }
        @Override public void onStartFile(Cache cache, String key, long position, long length) { if (length != C.LENGTH_UNSET) this.evict(cache, length); }
        @Override public void onSpanAdded(Cache cache, CacheSpan span) { this.spans.add(span); this.size += span.length; this.evict(cache, 0); }
        @Override public void onSpanRemoved(Cache cache, CacheSpan span) { this.spans.remove(span); this.size -= span.length; }
        @Override public void onSpanTouched(Cache cache, CacheSpan oldSpan, CacheSpan newSpan) { this.onSpanRemoved(cache, oldSpan); this.onSpanAdded(cache, newSpan); }
        private void evict(Cache cache, long required) {
            List<CacheSpan> old = new ArrayList<>(); long rest = this.size + required;
            for (CacheSpan span : this.spans) { if (rest <= limitBytes) break; if (filled(span.key)) continue; old.add(span); rest -= span.length; }
            for (CacheSpan span : old) cache.removeSpan(span);
        }
    }

    /** Audio in the cache that plays without its site. */
    static final class Saved { final String key, title; Saved(String key, String title) { this.key = key; this.title = title; } }
    private static final String TITLE = androidx.media3.datasource.cache.ContentMetadata.KEY_CUSTOM_PREFIX + "title";
    /** The beginning of a file that must be present: the player reads the format there. */
    private static final long HEAD_BYTES = 64 * 1024;

    private MediaCache() {}
    /** Keeps the title with an audio stream, so it can open later without a network. A video track gets no title and is never opened as audio. */
    static void describe(Context context, String key, String title) {
        if (key == null || title == null || title.isEmpty()) return;
        try { get(context).applyContentMetadataMutations(key, new androidx.media3.datasource.cache.ContentMetadataMutations().set(TITLE, title)); }
        catch (IOException | RuntimeException failure) { PlaybackDiagnostics.record("cache.describe.failed", "This recording will need the network to open", failure); }
    }
    /** The best cached audio of a recording: a complete one, or one with the beginning of the file. Null: open it from its site. */
    static Saved saved(Context context, String recordingId, boolean complete) {
        try {
            if (!enabled(context)) return null;
            SimpleCache store = get(context); Saved best = null; long most = 0;
            for (String key : store.getKeys()) {
                if (!belongs(key, recordingId)) continue;
                androidx.media3.datasource.cache.ContentMetadata facts = store.getContentMetadata(key); String title = facts.get(TITLE, "");
                long length = key.startsWith("yt:") ? Long.parseLong(key.substring(key.lastIndexOf(':') + 1)) : androidx.media3.datasource.cache.ContentMetadata.getContentLength(facts);
                if (title == null || title.isEmpty() || length <= 0) continue;
                long bytes = store.getCachedBytes(key, 0, length);
                if (complete ? bytes < length : !store.isCached(key, 0, Math.min(length, HEAD_BYTES))) continue;
                if (bytes > most) { most = bytes; best = new Saved(key, title); }
            }
            return best;
        } catch (IOException | RuntimeException failure) { PlaybackDiagnostics.record("cache.saved.failed", "Opening the recording from its site", failure); return null; }
    }
    static boolean belongs(String key, String recordingId) { return key.startsWith("yt:" + recordingId + ":") || key.equals("site:" + recordingId); }
    private static boolean filled(String key) { for (String recordingId : filling) if (belongs(key, recordingId)) return true; return false; }
    static void limit(long bytes) { limitBytes = bytes; }
    static boolean enabled(Context context) throws IOException { return StorageCleanup.cacheBytes(context) > 0; }
    static synchronized long usedBytes() { return cache == null ? 0 : cache.getCacheSpace(); }
    /** Cached streams for the rules of the cache. */
    static synchronized List<JSONObject> files(String currentKey) throws Exception {
        List<JSONObject> result = new ArrayList<>(); if (cache == null) return result;
        for (String key : cache.getKeys()) {
            long bytes = 0, used = 0; for (CacheSpan span : cache.getCachedSpans(key)) { bytes += span.length; used = Math.max(used, span.lastTouchTimestamp); }
            if (bytes > 0) result.add(new JSONObject().put("id", key).put("bytes", bytes).put("used", used).put("busy", key.equals(currentKey) || filled(key) || NativeVideoActivity.readingCache(key)));
        }
        return result;
    }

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
            limitBytes = StorageCleanup.cacheBytes(context);
            cache = new SimpleCache(new File(context.getApplicationContext().getNoBackupFilesDir(), "media-cache"), new Evictor(), new StandaloneDatabaseProvider(context.getApplicationContext()));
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
        if (!enabled(context)) throw new IOException("The cache is off");
        CacheDataSource.Factory factory = new CacheDataSource.Factory().setCache(get(context)).setUpstreamDataSourceFactory(upstream).setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
        if (!writing) factory.setCacheWriteDataSinkFactory(null);
        return factory;
    }

    static CacheDataSource writer(Context context, DataSource.Factory upstream) throws IOException {
        return new CacheDataSource.Factory().setCache(get(context)).setUpstreamDataSourceFactory(upstream).createDataSource();
    }

    static boolean filling(String videoId) { return filling.contains(videoId); }

    static void filling(String videoId, boolean active) { if (active) filling.add(videoId); else filling.remove(videoId); }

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

    /** The cached parts of a file as shares (0 to 1) for the timeline. Gaps under half a percent are joined, so the list stays short. The spans come in the order of the file. */
    static JSONArray savedShares(Iterable<long[]> spans, long total) {
        List<double[]> shares = new ArrayList<>();
        for (long[] span : spans) {
            double from = Math.round(span[0] * 1000.0 / total) / 1000.0, to = Math.min(1, Math.round((span[0] + span[1]) * 1000.0 / total) / 1000.0);
            double[] last = shares.isEmpty() ? null : shares.get(shares.size() - 1);
            if (last != null && from - last[1] <= 0.005) last[1] = Math.max(last[1], to); else shares.add(new double[] { from, to });
        }
        JSONArray result = new JSONArray();
        for (double[] share : shares) result.put(new JSONArray(java.util.Arrays.asList(share[0], share[1])));
        return result;
    }

    /** Cached media by web address, for the cache icon on recording cards. The current recording also has the cached parts of its file. The list stays empty until playback or a download opens the cache. */
    static synchronized JSONArray streams(String currentKey, String currentUrl, boolean active) {
        JSONArray streams = new JSONArray();
        if (cache == null) return streams;
        for (String key : cache.getKeys()) {
            boolean current = key.equals(currentKey), youtube = key.startsWith("yt:");
            String url = youtube ? "https://www.youtube.com/watch?v=" + key.split(":")[1] : current ? currentUrl : "";
            long total = youtube ? Long.parseLong(key.substring(key.lastIndexOf(':') + 1)) : androidx.media3.datasource.cache.ContentMetadata.getContentLength(cache.getContentMetadata(key));
            if (url.isEmpty() || total <= 0) continue;
            JSObject stream = new JSObject().put("url", url).put("bytes", cache.getCachedBytes(key, 0, total)).put("total", total).put("active", current && active);
            if (current) { List<long[]> spans = new ArrayList<>(); for (CacheSpan span : cache.getCachedSpans(key)) spans.add(new long[] { span.position, span.length }); stream.put("ranges", savedShares(spans, total)); }
            streams.put(stream);
        }
        return streams;
    }

    /** The key of a completely cached audio stream of this YouTube video, or null. Only when the cache is on: a closed cache is not opened for this. */
    static String completeYouTube(Context context, String videoId) throws IOException {
        if (!videoId.matches("[A-Za-z0-9_-]{11}") || !enabled(context)) return null;
        SimpleCache store = get(context);
        for (String key : store.getKeys()) {
            if (!key.startsWith("yt:" + videoId + ":")) continue;
            long length; try { length = Long.parseLong(key.substring(key.lastIndexOf(':') + 1)); } catch (NumberFormatException failure) { continue; }
            if (length > 0 && store.isCached(key, 0, length)) return key;
        }
        return null;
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

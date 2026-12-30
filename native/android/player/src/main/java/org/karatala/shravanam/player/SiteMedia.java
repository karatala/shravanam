package org.karatala.shravanam.player;

import android.content.Context;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Recordings on sites other than YouTube. Packaged TypeScript matches links, parses pages and decides redirects and
 * cookie eligibility; this class only reads pages and finds the final media address. Media addresses and cookies stay
 * in memory and never reach preferences, snapshots or logs.
 */
final class SiteMedia {
    private SiteMedia() {}
    private static BackgroundRuntime runtime;
    /** Texts of the pages that were read in this process, by recording ID. The interface saves them in the library; the page is not read again for them. */
    private static final java.util.Map<String, JSONObject> texts = new java.util.LinkedHashMap<>();
    private static synchronized void rememberTexts(String id, JSONObject found) throws Exception {
        if (!found.has("item") && !found.has("description")) return;
        texts.remove(id); texts.put(id, new JSONObject().put("item", found.opt("item")).put("description", found.opt("description")));
        while (texts.size() > 20) texts.remove(texts.keySet().iterator().next());
    }
    /** The description and the timed transcript of the page of this recording, or an empty object when the page was not read yet. */
    static synchronized JSONObject texts(String url) throws Exception { JSONObject found = storedUrl(url) ? texts.get(id(url)) : null; return found == null ? new JSONObject() : found; }

    static final class Source {
        final String id, url, provider, auth;
        final boolean direct;
        Source(JSONObject value) throws Exception {
            this.url = value.getString("url"); this.provider = value.getString("provider"); this.auth = value.getString("auth"); this.direct = value.getBoolean("direct");
            this.id = SiteMedia.id(this.url);
        }
        JSONObject json() throws Exception { return new JSONObject().put("url", this.url).put("provider", this.provider).put("auth", this.auth).put("direct", this.direct).put("mediaType", "audio"); }
    }
    static final class Stream {
        final String url, title, extension;
        /** Request headers for the media address: the site cookie, or the headers that yt-dlp chose. */
        final java.util.Map<String, String> headers;
        /** True when the page or media came over plain HTTP because the site has no working HTTPS. */
        final boolean insecure;
        Stream(String url, java.util.Map<String, String> headers, String title, String extension) { this(url, headers, title, extension, false); }
        Stream(String url, java.util.Map<String, String> headers, String title, String extension, boolean insecure) { this.url = url; this.headers = headers; this.title = title; this.extension = extension; this.insecure = insecure || url.startsWith("http://"); }
    }
    /** A failure with a code that the interface explains: auth, missing, network or format. */
    static final class Failure extends Exception {
        final String code;
        Failure(String code) { super("Site recording failed: " + code); this.code = code; }
    }

    /** The private key of a site recording; desktop uses the same SHA-256 of "site\0" and the canonical address. */
    static String id(String url) throws Exception {
        StringBuilder digest = new StringBuilder();
        for (byte value : MessageDigest.getInstance("SHA-256").digest(("site\0" + url).getBytes(StandardCharsets.UTF_8))) digest.append(Character.forDigit((value & 255) >> 4, 16)).append(Character.forDigit(value & 15, 16));
        return digest.toString();
    }
    /** A stored site address is canonical HTTPS without credentials or a fragment. */
    static boolean storedUrl(String url) { return url != null && url.length() <= 2048 && url.matches("https://[A-Za-z0-9.-]+/[^\\s#]*") && !isYouTube(url); }
    static boolean isYouTube(String url) { try { YouTubeSource.parse(url); return true; } catch (IllegalArgumentException failure) { return false; } }

    private static synchronized BackgroundRuntime runtime(Context context) throws Exception {
        if (runtime == null) runtime = new BackgroundRuntime(context.getApplicationContext());
        return runtime;
    }
    private static SiteHttp.Policy policy(Context context) throws Exception {
        BackgroundRuntime shared = runtime(context);
        JSONArray configs = SiteConfigs.load(context);
        return input -> shared.sitePolicy(input.put("siteConfigs", configs));
    }

    /** The site source of a link, or null when no site parser or the generic fallback accepts it. */
    static Source parse(Context context, String input) throws Exception {
        if (input == null || input.length() > 2048 || isYouTube(input)) return null;
        JSONObject found = policy(context).decide(new JSONObject().put("type", "source").put("url", input.trim())).optJSONObject("source");
        return found == null ? null : new Source(found);
    }

    /** File extension of a downloaded site recording, from its address or Content-Type, or null when neither is known. */
    static String extension(Context context, String url, String contentType) throws Exception {
        Object value = policy(context).decide(new JSONObject().put("type", "extension").put("url", url).put("contentType", contentType == null ? JSONObject.NULL : contentType)).opt("extension");
        return value instanceof String && ((String) value).matches("[a-z0-9]{2,5}") ? (String) value : null;
    }

    static Stream resolve(Context context, Source source, BooleanSupplier stopped) throws Exception { return resolve(context, source, stopped, false); }

    /**
     * Reads the recording page and follows media redirects without downloading the media. fallback is true only for a
     * link that the person pasted, opened or chose to download: when the generic provider finds no media on an unknown
     * site, packaged yt-dlp tries that page once, without cookies. Subscriptions, queue advance and headset restoration pass false.
     */
    static Stream resolve(Context context, Source source, BooleanSupplier stopped, boolean fallback) throws Exception {
        SiteHttp.Policy policy = policy(context);
        String media = source.url, auth = source.auth, title = null;
        boolean insecure = false;
        try {
            if (!source.direct) {
                SiteHttp.Page page = SiteHttp.fetch(source.url, source.auth, policy, SiteCookies::header, stopped, true);
                insecure = page.insecure;
                if (page.media != null) media = page.media;
                else {
                    JSONObject found = policy.decide(new JSONObject().put("type", "media").put("source", source.json()).put("html", page.text));
                    if (found.has("error") && fallback && "missing".equals(found.getString("error")) && "generic".equals(source.provider)) return extract(context, source.url, stopped);
                    if (found.has("error")) throw new Failure(found.getString("error"));
                    media = found.getJSONObject("media").getString("url"); auth = found.getJSONObject("media").getString("auth"); title = found.optString("title", null);
                    rememberTexts(source.id, found);
                }
            }
            JSONObject limits = policy.decide(new JSONObject().put("type", "limits"));
            int timeout = limits.getInt("timeoutMs"), maxRedirects = limits.getInt("maxRedirects");
            for (int redirects = 0; ; redirects++) {
                if (stopped.getAsBoolean()) throw new InterruptedException("Site read stopped");
                // An address that came over the HTTP fallback is tried over HTTPS first again.
                media = SourceBrowserUrl.upgrade(media);
                if (!media.startsWith("https://")) throw new Failure("network");
                final String mediaAuth = auth;
                final String[] cookie = { null };
                // The cookie is decided for the address actually used; the shared rule never allows it for plain HTTP.
                HttpURLConnection connection = SiteHttp.connect(media, policy, timeout, stopped, (request, used) -> {
                    request.setRequestProperty("Range", "bytes=0-0");
                    boolean session = policy.decide(new JSONObject().put("type", "session").put("url", used).put("auth", mediaAuth)).getBoolean("allowed");
                    cookie[0] = session ? SiteCookies.header(used) : null;
                    if (cookie[0] != null && !cookie[0].isEmpty() && cookie[0].indexOf('\r') < 0 && cookie[0].indexOf('\n') < 0) request.setRequestProperty("Cookie", cookie[0]);
                    else cookie[0] = null;
                });
                try {
                    media = connection.getURL().toString();
                    int status = connection.getResponseCode();
                    if (status >= 300 && status < 400) {
                        String location = connection.getHeaderField("Location");
                        String next = policy.decide(new JSONObject().put("type", "media-redirect").put("from", media).put("location", location == null ? JSONObject.NULL : location)).optString("url", "");
                        if (next.isEmpty() || "null".equals(next) || redirects >= maxRedirects) throw new Failure("network");
                        media = next; continue;
                    }
                    if (status == 401 || status == 403) throw new Failure("site-session".equals(auth) ? "auth" : "network");
                    if (status < 200 || status >= 300) throw new Failure("network");
                    if (title == null || title.isEmpty()) { String path = new URL(media).getPath(); title = path.substring(path.lastIndexOf('/') + 1); if (title.isEmpty()) title = new URL(media).getHost(); }
                    java.util.Map<String, String> headers = cookie[0] == null ? java.util.Collections.emptyMap() : java.util.Collections.singletonMap("Cookie", cookie[0]);
                    return new Stream(media, headers, title.substring(0, Math.min(300, title.length())), null, insecure);
                } finally { connection.disconnect(); }
            }
        } catch (Failure | InterruptedException failure) { throw failure; }
        catch (com.yausername.youtubedl_android.YoutubeDLException failure) { throw new Failure("missing"); }
        catch (java.io.IOException failure) { throw new Failure("network"); }
        catch (IllegalArgumentException failure) { throw new Failure("format"); }
    }

    // One bounded metadata-only run of the packaged yt-dlp generic extractor. Its output stays in memory and is never logged.
    private static Stream extract(Context context, String url, BooleanSupplier stopped) throws Exception {
        if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
        YouTubeRuntime.initialize(context);
        com.yausername.youtubedl_android.YoutubeDLRequest request = new com.yausername.youtubedl_android.YoutubeDLRequest(url);
        for (String option : new String[] { "--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-playlist", "--no-check-formats", "--skip-download", "--dump-single-json" }) request.addOption(option);
        request.addOption("--socket-timeout", "15").addOption("--retries", "1").addOption("--extractor-retries", "1").addOption("-f", "bestaudio[protocol=https]/best[protocol=https]");
        String processId = "shravanam-site-fallback-" + android.os.SystemClock.elapsedRealtime();
        PlaybackDiagnostics.record("site.fallback.extract", processId);
        // The owner stops by flag or interrupt, which do not end the extractor process; this watcher ends it, also after 60 seconds.
        long deadline = android.os.SystemClock.elapsedRealtime() + 60000;
        java.util.concurrent.atomic.AtomicBoolean done = new java.util.concurrent.atomic.AtomicBoolean();
        Thread watcher = new Thread(() -> {
            try { while (!done.get() && !stopped.getAsBoolean() && android.os.SystemClock.elapsedRealtime() < deadline) Thread.sleep(250); }
            catch (InterruptedException ignored) { return; }
            if (!done.get()) { try { com.yausername.youtubedl_android.YoutubeDL.INSTANCE.destroyProcessById(processId); } catch (Exception | LinkageError ignored) { /* Only this metadata process is owned here. */ } }
        }, "shravanam-site-fallback-watch");
        watcher.start();
        String output;
        try { output = com.yausername.youtubedl_android.YoutubeDL.INSTANCE.execute(request, processId).getOut(); }
        finally { done.set(true); watcher.interrupt(); }
        if (stopped.getAsBoolean()) throw new InterruptedException();
        if (output.length() > 8 * 1024 * 1024) throw new Failure("format");
        JSONObject info = new JSONObject(output);
        if ("playlist".equals(info.optString("_type")) || info.optBoolean("is_live") || "is_upcoming".equals(info.optString("live_status"))) throw new Failure("missing");
        JSONObject format = info;
        JSONArray requested = info.optJSONArray("requested_formats");
        if (requested != null) for (int idx = 0; idx < requested.length(); idx++) { JSONObject candidate = requested.getJSONObject(idx); if (!"none".equals(candidate.optString("acodec", "none"))) { format = candidate; break; } }
        String address = format.optString("url", "");
        java.net.URI checked = new java.net.URI(address);
        if (!"https".equalsIgnoreCase(checked.getScheme()) || checked.getHost() == null || checked.getRawUserInfo() != null) throw new Failure("missing");
        java.util.Map<String, String> headers = new java.util.LinkedHashMap<>();
        JSONObject supplied = format.optJSONObject("http_headers") != null ? format.optJSONObject("http_headers") : info.optJSONObject("http_headers");
        if (supplied != null) for (java.util.Iterator<String> keys = supplied.keys(); keys.hasNext(); ) {
            String name = keys.next(), value = supplied.optString(name, "");
            if (name.equalsIgnoreCase("cookie") || !name.matches("[A-Za-z0-9-]{1,64}") || value.length() > 4096 || value.matches("(?s).*[\\r\\n\\x00].*")) continue;
            headers.put(name, value);
        }
        String title = info.optString("title", checked.getHost());
        String extension = format.optString("ext", "");
        return new Stream(address, headers, title.substring(0, Math.min(300, title.length())), extension.matches("[a-z0-9]{2,5}") ? extension : null);
    }
}
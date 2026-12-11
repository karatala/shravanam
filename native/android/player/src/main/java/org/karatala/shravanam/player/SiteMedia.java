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
        final String url, cookie, title;
        Stream(String url, String cookie, String title) { this.url = url; this.cookie = cookie; this.title = title; }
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

    /** Reads the recording page and follows media redirects without downloading the media. */
    static Stream resolve(Context context, Source source, BooleanSupplier stopped) throws Exception {
        SiteHttp.Policy policy = policy(context);
        String media = source.url, auth = source.auth, title = null;
        try {
            if (!source.direct) {
                SiteHttp.Page page = SiteHttp.fetch(source.url, source.auth, policy, SiteCookies::header, stopped, true);
                if (page.media != null) media = page.media;
                else {
                    JSONObject found = policy.decide(new JSONObject().put("type", "media").put("source", source.json()).put("html", page.text));
                    if (found.has("error")) throw new Failure(found.getString("error"));
                    media = found.getJSONObject("media").getString("url"); auth = found.getJSONObject("media").getString("auth"); title = found.optString("title", null);
                }
            }
            JSONObject limits = policy.decide(new JSONObject().put("type", "limits"));
            int timeout = limits.getInt("timeoutMs"), maxRedirects = limits.getInt("maxRedirects");
            for (int redirects = 0; ; redirects++) {
                if (stopped.getAsBoolean()) throw new InterruptedException("Site read stopped");
                if (!media.startsWith("https://")) throw new Failure("network");
                boolean session = policy.decide(new JSONObject().put("type", "session").put("url", media).put("auth", auth)).getBoolean("allowed");
                String cookie = session ? SiteCookies.header(media) : null;
                HttpURLConnection connection = (HttpURLConnection) new URL(media).openConnection();
                try {
                    connection.setInstanceFollowRedirects(false); connection.setUseCaches(false); connection.setConnectTimeout(timeout); connection.setReadTimeout(timeout);
                    connection.setRequestProperty("Range", "bytes=0-0"); connection.setRequestProperty("User-Agent", "Mozilla/5.0 Shravanam");
                    if (cookie != null && !cookie.isEmpty() && cookie.indexOf('\r') < 0 && cookie.indexOf('\n') < 0) connection.setRequestProperty("Cookie", cookie);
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
                    return new Stream(media, cookie == null || cookie.isEmpty() ? null : cookie, title.substring(0, Math.min(300, title.length())));
                } finally { connection.disconnect(); }
            }
        } catch (Failure | InterruptedException failure) { throw failure; }
        catch (java.io.IOException failure) { throw new Failure("network"); }
        catch (IllegalArgumentException failure) { throw new Failure("format"); }
    }
}

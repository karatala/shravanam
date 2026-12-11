package org.karatala.shravanam.player;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import org.json.JSONObject;

/** Bounded page reads for shared site parsers. Packaged TypeScript decides redirects, cookie eligibility and character sets. */
final class SiteHttp {
    private SiteHttp() {}

    interface Policy { JSONObject decide(JSONObject input) throws Exception; }

    /** A page text, or the final media address when detectMedia is set and the address answers with media. */
    static final class Page {
        final String text, media;
        Page(String text, String media) { this.text = text; this.media = media; }
    }

    /**
     * Reads one HTTPS page. cookies returns the built-in browser Cookie header for an address, or null.
     * stopped is checked between reads so cancellation and deadlines end the transfer.
     */
    static String read(String address, String auth, Policy policy, Function<String, String> cookies, BooleanSupplier stopped) throws Exception { return fetch(address, auth, policy, cookies, stopped, false).text; }

    static Page fetch(String address, String auth, Policy policy, Function<String, String> cookies, BooleanSupplier stopped, boolean detectMedia) throws Exception {
        JSONObject limits = policy.decide(new JSONObject().put("type", "limits"));
        int maxBytes = limits.getInt("maxBytes"), timeout = limits.getInt("timeoutMs"), maxRedirects = limits.getInt("maxRedirects");
        String current = address;
        for (int redirects = 0; ; redirects++) {
            if (!current.startsWith("https://")) throw new IllegalArgumentException("Site pages must use HTTPS");
            HttpURLConnection connection = (HttpURLConnection) new URL(current).openConnection();
            try {
                connection.setInstanceFollowRedirects(false); connection.setUseCaches(false); connection.setConnectTimeout(timeout); connection.setReadTimeout(timeout);
                connection.setRequestProperty("Accept", limits.getString("accept")); connection.setRequestProperty("User-Agent", "Mozilla/5.0 Shravanam");
                if (policy.decide(new JSONObject().put("type", "session").put("url", current).put("auth", auth)).getBoolean("allowed") && cookies != null) {
                    String cookie = cookies.apply(current);
                    if (cookie != null && !cookie.isEmpty() && cookie.indexOf('\r') < 0 && cookie.indexOf('\n') < 0) connection.setRequestProperty("Cookie", cookie);
                }
                int status = connection.getResponseCode();
                if (status >= 300 && status < 400) {
                    String next = policy.decide(new JSONObject().put("type", "redirect").put("from", current).put("location", connection.getHeaderField("Location") == null ? JSONObject.NULL : connection.getHeaderField("Location"))).optString("url", "");
                    if (next.isEmpty() || "null".equals(next) || redirects >= maxRedirects) throw new IOException("The site redirected to another address");
                    current = next; continue;
                }
                if (status == 404) throw new IllegalArgumentException("The site page was not found");
                if (status < 200 || status >= 300) throw new IOException("The site answered " + status);
                if (detectMedia && policy.decide(new JSONObject().put("type", "media-content").put("contentType", connection.getContentType() == null ? JSONObject.NULL : connection.getContentType())).optBoolean("media")) return new Page(null, current);
                if (connection.getContentLengthLong() > maxBytes) throw new IllegalArgumentException("The site page is too large");
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                try (InputStream input = connection.getInputStream()) {
                    byte[] buffer = new byte[16384];
                    for (int count; (count = input.read(buffer)) >= 0; ) {
                        if (stopped.getAsBoolean()) throw new InterruptedException("Site read stopped");
                        if (output.size() + count > maxBytes) throw new IllegalArgumentException("The site page is too large");
                        output.write(buffer, 0, count);
                    }
                }
                byte[] bytes = output.toByteArray();
                String head = new String(bytes, 0, Math.min(bytes.length, 2048), StandardCharsets.ISO_8859_1);
                String charset = policy.decide(new JSONObject().put("type", "charset").put("contentType", connection.getContentType() == null ? JSONObject.NULL : connection.getContentType()).put("head", head)).getString("charset");
                return new Page(new String(bytes, Charset.forName(charset)), null);
            } finally { connection.disconnect(); }
        }
    }
}

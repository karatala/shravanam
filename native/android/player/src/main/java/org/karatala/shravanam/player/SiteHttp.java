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

    /** A page text, or the final media address when detectMedia is set and the address answers with media. insecure means plain HTTP was used. */
    static final class Page {
        final String text, media;
        final boolean insecure;
        Page(String text, String media, boolean insecure) { this.text = text; this.media = media; this.insecure = insecure; }
    }

    interface Prepare { void apply(HttpURLConnection connection, String address) throws Exception; }

    /**
     * Opens an https:// address and reads its status. Only when it does not connect at all (refused, TLS error, timeout) and the
     * work is not stopped, the same http:// address from the shared "http-fallback" rule is tried once. prepare sets request
     * headers for the address actually used; the shared session rule never allows cookies for http://.
     */
    static HttpURLConnection connect(String address, Policy policy, int timeout, BooleanSupplier stopped, Prepare prepare) throws Exception {
        HttpURLConnection connection = open(address, timeout, prepare);
        try { connection.getResponseCode(); return connection; }
        catch (IOException failure) {
            connection.disconnect();
            if (stopped.getAsBoolean() || !address.startsWith("https://")) throw failure;
            String plain = policy.decide(new JSONObject().put("type", "http-fallback").put("url", address)).optString("url", "");
            if (plain.isEmpty() || "null".equals(plain)) throw failure;
            HttpURLConnection retry = open(plain, timeout, prepare);
            try { retry.getResponseCode(); return retry; }
            catch (IOException second) { retry.disconnect(); throw failure; }
        }
    }

    private static HttpURLConnection open(String address, int timeout, Prepare prepare) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setInstanceFollowRedirects(false); connection.setUseCaches(false); connection.setConnectTimeout(timeout); connection.setReadTimeout(timeout);
        connection.setRequestProperty("User-Agent", "Mozilla/5.0 Shravanam");
        prepare.apply(connection, address);
        return connection;
    }

    /**
     * Reads one HTTPS page, or its HTTP address when HTTPS does not connect. cookies returns the built-in browser Cookie header for an address, or null.
     * stopped is checked between reads so cancellation and deadlines end the transfer.
     */
    static String read(String address, String auth, Policy policy, Function<String, String> cookies, BooleanSupplier stopped) throws Exception { return fetch(address, auth, policy, cookies, stopped, false).text; }

    static Page fetch(String address, String auth, Policy policy, Function<String, String> cookies, BooleanSupplier stopped, boolean detectMedia) throws Exception {
        JSONObject limits = policy.decide(new JSONObject().put("type", "limits"));
        int maxBytes = limits.getInt("maxBytes"), timeout = limits.getInt("timeoutMs"), maxRedirects = limits.getInt("maxRedirects");
        String current = address;
        boolean insecure = false;
        for (int redirects = 0; ; redirects++) {
            if (!current.startsWith("https://")) throw new IllegalArgumentException("Site pages must use HTTPS");
            HttpURLConnection connection = connect(current, policy, timeout, stopped, (request, used) -> {
                request.setRequestProperty("Accept", limits.getString("accept"));
                if (policy.decide(new JSONObject().put("type", "session").put("url", used).put("auth", auth)).getBoolean("allowed") && cookies != null) {
                    String cookie = cookies.apply(used);
                    if (cookie != null && !cookie.isEmpty() && cookie.indexOf('\r') < 0 && cookie.indexOf('\n') < 0) request.setRequestProperty("Cookie", cookie);
                }
            });
            try {
                current = connection.getURL().toString();
                insecure |= current.startsWith("http://");
                int status = connection.getResponseCode();
                if (status >= 300 && status < 400) {
                    String next = policy.decide(new JSONObject().put("type", "redirect").put("from", current).put("location", connection.getHeaderField("Location") == null ? JSONObject.NULL : connection.getHeaderField("Location"))).optString("url", "");
                    if (next.isEmpty() || "null".equals(next) || redirects >= maxRedirects) throw new IOException("The site redirected to another address");
                    current = next; continue;
                }
                if (status == 404) throw new IllegalArgumentException("The site page was not found");
                if (status < 200 || status >= 300) throw new IOException("The site answered " + status);
                if (detectMedia && policy.decide(new JSONObject().put("type", "media-content").put("contentType", connection.getContentType() == null ? JSONObject.NULL : connection.getContentType())).optBoolean("media")) return new Page(null, current, insecure);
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
                return new Page(new String(bytes, Charset.forName(charset)), null, insecure);
            } finally { connection.disconnect(); }
        }
    }
}

package org.karatala.shravanam.player;

import java.net.URI;
import java.net.URLEncoder;

final class SourceBrowserUrl {
    static String address(String input) {
        try {
            String value = input == null ? "" : input.trim();
            if (value.length() > 8192) throw new IllegalArgumentException();
            if (value.isEmpty()) return "https://m.youtube.com";
            if (!value.matches("[A-Za-z][A-Za-z0-9+.-]*:.*")) {
                if (value.contains(".") && !value.matches("(?s).*\\s.*")) value = "https://" + value;
                else return "https://m.youtube.com/results?search_query=" + URLEncoder.encode(value, "UTF-8");
            }
            URI uri = new URI(upgrade(value));
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getHost().isEmpty() || uri.getRawUserInfo() != null || uri.getPort() != -1) throw new IllegalArgumentException();
            return uri.toASCIIString();
        } catch (Exception failure) { throw new IllegalArgumentException("Use an HTTPS address or a YouTube search", failure); }
    }

    static String playlist(String value) {
        try {
            URI uri = URI.create(address(value));
            String host = uri.getHost().toLowerCase(java.util.Locale.ROOT), path = uri.getPath();
            if (!(host.equals("youtu.be") && path.matches("/[A-Za-z0-9_-]{11}") || java.util.Arrays.asList("www.youtube.com", "m.youtube.com", "youtube.com").contains(host) && (path.equals("/playlist") || path.equals("/watch")))) return null;
            String id = null;
            for (String part : uri.getQuery().split("&")) {
                if (!part.startsWith("list=")) continue;
                if (id != null || !part.substring(5).matches("[A-Za-z0-9_-]{10,100}")) return null;
                id = part.substring(5);
            }
            return id == null ? null : "https://www.youtube.com/playlist?list=" + id;
        } catch (Exception invalid) { return null; }
    }

    /**
     * Automatic HTTPS upgrade, the same rule as src/sites/https.ts: http:// becomes https://, and port 80 is dropped. Sites such
     * as audioveda.ru redirect to http:// after sign-in but serve the same pages over HTTPS. Other addresses stay unchanged.
     */
    static String upgrade(String value) {
        if (value == null) return null;
        java.util.regex.Matcher match = java.util.regex.Pattern.compile("^(?i:http)://([^/?#:]*)(:80)?(?=[/?#]|$)").matcher(value);
        return match.find() ? "https://" + match.group(1) + value.substring(match.end()) : value;
    }

    /**
     * The plain http:// address to try after the https:// address did not connect at all, the same rule as httpFallback in
     * src/sites/https.ts. Null for anything else.
     */
    static String plain(String value) {
        if (value == null) return null;
        java.util.regex.Matcher match = java.util.regex.Pattern.compile("^(?i:https)://([A-Za-z0-9.-]+)(?=[/?#]|$)").matcher(value);
        return match.find() ? "http://" + match.group(1) + value.substring(match.end()) : null;
    }

    /** The site key of Browser page modes, the same rule as pageModeHost in src/source-page-modes.ts: lower-case host without "www.". */
    static String modeHost(String url) {
        try {
            URI uri = new URI(url);
            String scheme = uri.getScheme(), host = uri.getHost();
            if (scheme == null || !scheme.equalsIgnoreCase("https") && !scheme.equalsIgnoreCase("http") || host == null || host.isEmpty()) return null;
            host = host.toLowerCase(java.util.Locale.ROOT);
            return host.startsWith("www.") ? host.substring(4) : host;
        } catch (Exception invalid) { return null; }
    }

    /**
     * The PC version of the WebView user agent for desktop mode: a Linux PC instead of the Android device, without the WebView
     * "Version/4.0" and "Mobile" parts, as the "Desktop site" choice of Chrome does. Sites then send their PC pages.
     */
    static String desktopAgent(String mobile) {
        return mobile.replaceFirst("\\([^)]*\\)", "(X11; Linux x86_64)").replace(" Version/4.0", "").replace(" Mobile", "");
    }

    /** True for any YouTube page; only single videos and playlists download from there, other YouTube pages do not. */
    static boolean isYouTubeHost(String url) {
        try { String host = new URI(url).getHost(); return host != null && host.toLowerCase(java.util.Locale.ROOT).matches("(.+\\.)?(youtube\\.com|youtu\\.be)"); }
        catch (Exception invalid) { return false; }
    }

    static boolean navigable(String url) {
        try { return new URI(url).isAbsolute() && address(url).equals(new URI(url).toASCIIString()); }
        catch (Exception failure) { return false; }
    }
}

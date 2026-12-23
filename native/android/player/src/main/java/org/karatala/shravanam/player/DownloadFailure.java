package org.karatala.shravanam.player;

import java.io.IOException;
import java.nio.file.AccessDeniedException;
import java.util.Locale;
import java.util.Set;

final class DownloadFailure extends IOException {
    private static final Set<String> CODES = Set.of("", "download", "storage", "missing", "background", "extractor", "source", "network", "file", "format", "permission", "refused");
    final String code;
    final String stage;

    private DownloadFailure(String stage, String code, Throwable cause) {
        super("Download " + stage + " failed (" + code + ")", cause);
        this.stage = stage;
        this.code = code;
    }

    static boolean validCode(String code) { return CODES.contains(code); }

    static DownloadFailure from(String stage, Throwable failure) {
        if (failure instanceof DownloadFailure) return (DownloadFailure) failure;
        int depth = 0;
        for (Throwable cause = failure; cause != null && depth++ < 8; cause = cause.getCause()) {
            String message = String.valueOf(cause.getMessage()).toLowerCase(Locale.ROOT);
            if (cause instanceof SecurityException || cause instanceof AccessDeniedException) return new DownloadFailure(stage, "permission", failure);
            if (cause instanceof YouTubeResolver.UnavailableStream && ((YouTubeResolver.UnavailableStream) cause).refused) return new DownloadFailure(stage, "refused", failure);
            if (message.contains("no space left") || message.contains("enospc") || message.contains("disk full")) return new DownloadFailure(stage, "storage", failure);
            if ("transfer".equals(stage)) {
                if (message.contains("requested format is not available") || message.contains("no video formats")) return new DownloadFailure(stage, "format", failure);
                if (message.contains("video unavailable") || message.contains("private video") || message.contains("sign in") || message.contains("http error 403") || message.contains("http error 404") || message.contains("does not pass filter")) return new DownloadFailure(stage, "source", failure);
                if (cause instanceof java.net.SocketException || cause instanceof java.net.SocketTimeoutException || cause instanceof java.net.UnknownHostException || message.contains("timed out") || message.contains("connection reset") || message.contains("temporary failure in name resolution") || message.contains("no address associated with hostname") || message.contains("network is unreachable") || message.contains("http error 429")) return new DownloadFailure(stage, "network", failure);
            }
        }
        String code = switch (stage) {
            case "prepare", "save-index" -> "storage";
            case "initialize" -> "extractor";
            case "verify-file" -> "file";
            case "verify-tracks" -> "format";
            default -> "download";
        };
        return new DownloadFailure(stage, code, failure);
    }

    /**
     * The web_embedded fallback finds no formats for most videos that cannot be embedded.
     * Its "no video formats" then hides the real reason of the first client (sign-in, region, network), and the person saw "Format unavailable".
     * In that case keep the first failure and attach the fallback one for the diagnostics.
     */
    static Exception afterFallback(Exception primary, Exception fallback) {
        String message = String.valueOf(fallback.getMessage()).toLowerCase(Locale.ROOT);
        if (!message.contains("no video formats") && !message.contains("requested format is not available")) return fallback;
        primary.addSuppressed(fallback);
        return primary;
    }

    String reason() {
        return switch (this.code) {
            case "permission" -> "permission";
            case "extractor", "source", "file", "format" -> "permanent";
            // YouTube often lifts a 403 for this network after a while, so an automatic retry later can succeed.
            case "refused" -> "transient";
            default -> "transient";
        };
    }
}

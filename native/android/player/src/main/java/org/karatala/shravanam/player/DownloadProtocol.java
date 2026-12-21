package org.karatala.shravanam.player;

import java.io.File;
import java.io.IOException;
import org.json.JSONArray;

// Only these bounded, structured stdout records reach download state.
final class DownloadProtocol {
    static final String TITLE = "SHRAVANAM_TITLE:";
    static final String FILE = "SHRAVANAM_FILE:";
    static final String PROGRESS = "SHRAVANAM_PROGRESS:";
    static final String FINISH = "SHRAVANAM_FINISH:";
    static final String FACTS = "SHRAVANAM_FACTS:";

    /** Longest accepted recording duration: 100 days in seconds, as maxMediaDuration in src/data/model.ts. */
    static final double MAX_DURATION = 100 * 24 * 3600;

    static final class Facts {
        final int height;
        final double audioBitrateKbps;
        /** Seconds that yt-dlp reported for the recording, or 0. */
        final double duration;
        Facts(String value) {
            String[] fields = value.split("\\|", -1);
            if (value.length() > 128 || (fields.length != 2 && fields.length != 3)) throw new IllegalArgumentException("Invalid download format facts");
            double height = number(fields[0]), bitrate = number(fields[1]);
            this.height = height > 0 && height <= 16384 && height == Math.floor(height) ? (int) height : 0;
            this.audioBitrateKbps = bitrate > 0 && bitrate <= 100000 ? bitrate : 0;
            double seconds = fields.length == 3 ? number(fields[2]) : 0;
            this.duration = seconds > 0 && seconds <= MAX_DURATION ? seconds : 0;
        }
        private static double number(String value) {
            try { double number = Double.parseDouble(value); return Double.isFinite(number) ? number : 0; }
            catch (NumberFormatException failure) { return 0; }
        }
    }

    static int quality(int value) {
        if (value != 480 && value != 720 && value != 1080) throw new IllegalArgumentException("Choose 480p, 720p, or 1080p.");
        return value;
    }

    static String format(boolean audioOnly, int quality) {
        if (audioOnly) return "bestaudio[protocol=https]/best[protocol=https]";
        String height = "[height<=" + quality(quality) + "]";
        return "bestvideo[protocol=https]" + height + "+bestaudio[protocol=https]/best[protocol=https]" + height;
    }

    static String string(String value) throws Exception {
        if (value.length() > 16384) throw new IOException("Download record is too large");
        JSONArray decoded = new JSONArray("[" + value + "]");
        if (decoded.length() != 1 || !(decoded.get(0) instanceof String)) throw new IOException("Invalid download record");
        return decoded.getString(0);
    }

    static File ownedFile(File directory, String videoId, String path) throws IOException {
        // Site recordings use the key "site-" plus 24 hex digits and save only media.<extension>.
        if (!videoId.matches("[A-Za-z0-9_-]{11}|site-[a-f0-9]{24}")) throw new IOException("Invalid download source");
        File requested = new File(path).getAbsoluteFile();
        File file = requested.getCanonicalFile();
        String name = file.getName(), prefix = "yt_" + videoId + ".";
        if (!directory.getCanonicalFile().equals(file.getParentFile()) || !requested.getName().equals(name) || !(name.startsWith("media.") && supportedExtension(name.substring(6)) || name.startsWith(prefix) && supportedExtension(name.substring(prefix.length())))) throw new IOException("Invalid completed download path");
        return file;
    }

    private static boolean supportedExtension(String extension) { return extension.matches("m4a|m4b|aac|mp3|opus|ogg|oga|flac|wav|mp4|m4v|mkv|webm|mov"); }

    static File completedFile(File directory, String videoId, String path) throws IOException {
        File file = ownedFile(directory, videoId, path);
        if (!file.isFile() || !file.canRead() || file.length() <= 0) throw new IOException("The downloaded file is missing or empty");
        return file;
    }

    static final class Progress {
        final long downloaded;
        final long total;
        final long eta;
        final double speed;
        final String format;
        final int percent;
        Progress(String value) {
            String[] fields = value.split("\\|", -1);
            if (fields.length != 6 || value.length() > 512 || !fields[5].matches("[A-Za-z0-9_+.-]{1,100}")) throw new IllegalArgumentException("Invalid download progress");
            this.downloaded = number(fields[1]);
            this.total = number(fields[2]);
            this.eta = number(fields[3]);
            this.speed = number(fields[4]);
            this.format = fields[5];
            this.percent = this.total > 0 ? (int) Math.max(0, Math.min(99, 100.0 * this.downloaded / this.total)) : 0;
        }
        private static long number(String value) {
            try { double number = Double.parseDouble(value); return Double.isFinite(number) && number >= 0 ? (long) Math.min(Long.MAX_VALUE, number) : 0; }
            catch (NumberFormatException failure) { return 0; }
        }
    }
}

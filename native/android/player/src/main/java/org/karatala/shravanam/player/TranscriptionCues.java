package org.karatala.shravanam.player;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Builds the WebVTT text of a transcript from the segments that WhisperNative gives for each part. */
final class TranscriptionCues {
    static final int MAX_BYTES = 1000000;
    private final StringBuilder vtt = new StringBuilder("WEBVTT\n\n");
    private int bytes = this.vtt.length();

    static String time(long milliseconds) {
        long value = Math.max(0, milliseconds);
        return String.format(Locale.ROOT, "%02d:%02d:%02d.%03d", value / 3600000, value / 60000 % 60, value / 1000 % 60, value % 1000);
    }
    /** Adds the lines "start<TAB>end<TAB>text" of one part. Times are in milliseconds from the part start. */
    void add(byte[] segments, long offsetMs) throws IOException {
        if (segments == null) return;
        for (String line : new String(segments, StandardCharsets.UTF_8).split("\n")) {
            String[] fields = line.split("\t", 3);
            if (fields.length != 3 || fields[2].trim().isEmpty()) continue;
            long start, end;
            try { start = Long.parseLong(fields[0]); end = Long.parseLong(fields[1]); } catch (NumberFormatException failure) { continue; }
            String cue = time(offsetMs + start) + " --> " + time(offsetMs + Math.max(start, end)) + "\n" + fields[2].trim() + "\n\n";
            this.bytes += cue.getBytes(StandardCharsets.UTF_8).length;
            if (this.bytes > MAX_BYTES) throw new IOException("The transcript exceeds 1 MB. Transcribe a shorter recording. / Расшифровка превышает 1 МБ. Выберите более короткую запись.");
            this.vtt.append(cue);
        }
    }
    boolean empty() { return this.vtt.length() == "WEBVTT\n\n".length(); }
    String text() { return this.vtt.toString(); }
}

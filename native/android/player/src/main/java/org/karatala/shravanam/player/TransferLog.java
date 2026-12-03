package org.karatala.shravanam.player;

import com.getcapacitor.JSObject;
import java.util.ArrayDeque;
import org.json.JSONArray;

// Host entries for Settings. Release builds keep only the fixed operation and failure category.
final class TransferLog {
    private static final ArrayDeque<JSObject> entries = new ArrayDeque<>();
    private static int sequence;

    static void warning(String event, String detail) {
        append("warning", event, detail);
        PlaybackDiagnostics.record(event, detail);
    }

    static void failure(String event, String detail, Throwable failure) {
        Throwable cause = failure.getCause() == null ? failure : failure.getCause();
        append("error", event, detail + " (" + cause.getClass().getSimpleName() + ")");
        PlaybackDiagnostics.record(event, detail, failure);
    }

    private static synchronized void append(String level, String event, String detail) {
        String message = DiagnosticLog.redact(detail);
        long now = System.currentTimeMillis();
        sequence = sequence % 1000000000 + 1;
        entries.addLast(new JSObject().put("id", sequence).put("at", now).put("firstAt", now).put("level", level).put("source", "host").put("event", event).put("message", message.substring(0, Math.min(512, message.length()))).put("repeats", 1));
        if (entries.size() > 60) entries.removeFirst();
    }

    static synchronized JSONArray read(boolean clear) {
        if (clear) entries.clear();
        return new JSONArray(entries);
    }
}

package org.karatala.shravanam.player;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.mozilla.javascript.RhinoException;
import org.mozilla.javascript.WrappedException;

/**
 * Facts about a failure that can go into a report: the types of the causes, the texts that this application wrote itself, SQLite codes, script lines and the places in this code.
 * Texts of other code (SQLite, JSON, files, providers) are left out, because they can contain names, values from the data or paths.
 */
final class ErrorFacts {
    private static final String OWN = "org.karatala.shravanam.";
    private static final Pattern SQLITE_CODE = Pattern.compile("(?:Error code: |\\(code )(\\d+)(?: (SQLITE_[A-Z_]+))?");
    private static final Set<Class<?>> PLAIN = new HashSet<>(Arrays.asList(Exception.class, java.io.IOException.class, IllegalStateException.class, IllegalArgumentException.class));
    private ErrorFacts() { }

    static String describe(Throwable failure) {
        StringBuilder text = new StringBuilder();
        Set<Throwable> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Throwable cause = failure; cause != null && seen.size() < 8 && seen.add(cause); cause = next(cause)) {
            if (text.length() > 0) text.append(" <- ");
            text.append(cause.getClass().getName());
            String own = ownMessage(cause);
            if (own != null) text.append(": ").append(own);
            if (cause.getClass().getSimpleName().equals("SQLiteException") || cause instanceof android.database.SQLException) {
                Matcher code = SQLITE_CODE.matcher(String.valueOf(cause.getMessage()));
                if (code.find()) text.append(" [SQLite code ").append(code.group(1)).append(code.group(2) == null ? "" : " " + code.group(2)).append(']');
            }
            if (cause instanceof RhinoException && ((RhinoException) cause).lineNumber() > 0) text.append(" [script line ").append(((RhinoException) cause).lineNumber()).append(']');
            String place = place(cause);
            if (place != null) text.append(" at ").append(place);
        }
        return text.toString();
    }
    /** The text of a plain exception that this application threw itself, or null. */
    static String ownMessage(Throwable cause) {
        if (!PLAIN.contains(cause.getClass()) || cause.getMessage() == null) return null;
        // new IOException(cause) takes the text of its cause, which is not a text of this application.
        if (cause.getCause() != null && cause.getMessage().equals(cause.getCause().toString())) return null;
        StackTraceElement[] frames = cause.getStackTrace();
        if (frames.length == 0 || !frames[0].getClassName().startsWith(OWN)) return null;
        String message = cause.getMessage();
        return message.length() > 300 ? message.substring(0, 300) : message;
    }
    private static Throwable next(Throwable cause) {
        if (cause instanceof WrappedException && ((WrappedException) cause).getWrappedException() != cause.getCause()) return ((WrappedException) cause).getWrappedException();
        return cause.getCause();
    }
    private static String place(Throwable cause) {
        for (StackTraceElement frame : cause.getStackTrace()) if (frame.getClassName().startsWith(OWN)) return frame.getClassName().substring(OWN.length()) + "." + frame.getMethodName() + ":" + frame.getLineNumber();
        return null;
    }
}

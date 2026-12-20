package org.karatala.shravanam.player;

/** Another writer changed the library or playback between a read and its version-checked write. The work is safe to run again on the newer data. */
final class LibraryChanged extends IllegalStateException {
    LibraryChanged(String message) { super(message); }

    static boolean in(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause() == cause ? null : cause.getCause()) if (cause instanceof LibraryChanged) return true;
        return false;
    }
}

package org.karatala.shravanam.player;

/** The JNI functions of libshravanam_whisper.so (src/main/cpp/whisper_jni.cpp), built from the pinned whisper.cpp for arm64-v8a and armeabi-v7a. */
final class WhisperNative {
    interface Progress { void progress(int percent); }
    private static Boolean loaded;
    private WhisperNative() {}
    /** False on a processor type without the library, for example an x86 emulator. */
    static synchronized boolean available() {
        if (loaded == null) {
            try { System.loadLibrary("shravanam_whisper"); loaded = true; }
            catch (UnsatisfiedLinkError failure) { PlaybackDiagnostics.record("transcription.library.missing", "whisper.cpp is not built for this processor", failure); loaded = false; }
        }
        return loaded;
    }
    static native long open(String model);
    static native void cancel(long handle);
    static native void close(long handle);
    static native byte[] transcribe(long handle, float[] samples, int count, String language, Progress progress);
}

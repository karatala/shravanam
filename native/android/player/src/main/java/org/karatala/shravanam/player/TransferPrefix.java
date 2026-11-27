package org.karatala.shravanam.player;

import java.io.InputStream;
import java.security.MessageDigest;

final class TransferPrefix {
    interface Progress { void accept(int bytes) throws Exception; }
    static void verify(InputStream previous, InputStream source, long offset, MessageDigest digest, Progress progress) throws Exception {
        if (offset < 0 || offset > 20L * 1024 * 1024 * 1024) throw new IllegalArgumentException("Invalid copy offset");
        byte[] expected = new byte[65536], actual = new byte[65536]; long read = 0;
        while (read < offset) {
            int length = (int) Math.min(expected.length, offset - read);
            read(previous, expected, length, progress); read(source, actual, length, bytes -> progress.accept(0));
            for (int idx = 0; idx < length; idx++) if (expected[idx] != actual[idx]) throw new IllegalArgumentException("Partial source content changed");
            digest.update(actual, 0, length); read += length;
        }
    }
    private static void read(InputStream input, byte[] target, int length, Progress progress) throws Exception {
        int count = 0; while (count < length) { progress.accept(0); int next = input.read(target, count, length - count); if (next < 0) throw new IllegalArgumentException("Partial copy or source is incomplete"); progress.accept(next); count += next; }
    }
}

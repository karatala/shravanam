package org.karatala.shravanam.player;

import java.util.HashMap;
import java.util.Map;

// Bytes observed from the extractor, with a checked local .part baseline per format.
final class TransferBytes {
    private final Map<String, Long> saved;
    private final HashMap<String, Long> previous = new HashMap<>(), maximum = new HashMap<>(), totals = new HashMap<>();
    private long unassigned, transferred;
    TransferBytes(Map<String, Long> saved, long unassigned) { this.saved = new HashMap<>(saved); this.unassigned = unassigned; }
    void update(String format, long bytes, long total) {
        Long prior = this.previous.get(format);
        if (prior == null) { long baseline = this.saved.containsKey(format) ? this.saved.get(format) : this.unassigned; if (!this.saved.containsKey(format)) this.unassigned = 0; this.transferred += Math.max(0, bytes - baseline); }
        else this.transferred += bytes >= prior ? bytes - prior : bytes;
        this.previous.put(format, bytes); this.maximum.put(format, Math.max(bytes, this.maximum.getOrDefault(format, 0L))); this.totals.put(format, Math.max(Math.max(bytes, total), this.totals.getOrDefault(format, 0L)));
    }
    long transferred() { return this.transferred; }
    long bytes() { long sum = 0; for (long bytes : this.maximum.values()) sum += bytes; return sum; }
    long total() { long sum = 0; for (long total : this.totals.values()) sum += total; return sum; }
}

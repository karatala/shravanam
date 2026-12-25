package org.karatala.shravanam.player;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONObject;

/**
 * Files of the library folder, the same as src/folder-file.ts. Only `sync/<device>.db` can be encrypted, but earlier versions also encrypted covers, subtitles and copies of recordings.
 * The exchange and the media copies use it from two threads.
 */
final class FolderFiles {
    interface Reader { InputStream open(InputStream input); }
    /** The contents of a cover or subtitle file whose owner removed it. An empty file is an interrupted copy and never a removal. */
    static final byte[] REMOVED = "Shravanam: removed\n".getBytes(StandardCharsets.UTF_8);
    /** The checked new version of a file waits under this name until it replaces the encrypted one. */
    static final String NEXT = ".plain";
    /** Files with their facts, so a file that did not change is read one time. */
    private final Map<String, String> plain = new ConcurrentHashMap<>(), coded = new ConcurrentHashMap<>();

    FolderFiles(JSONObject saved) { if (saved != null) for (Iterator<String> keys = saved.keys(); keys.hasNext();) { String id = keys.next(); this.plain.put(id, saved.optString(id)); } }
    /** The files that are not encrypted. */
    JSONObject state() { return new JSONObject(this.plain); }
    void clear() { this.plain.clear(); this.coded.clear(); }
    void keep(String folder, Set<String> names) { this.plain.keySet().removeIf(id -> id.startsWith(folder + "/") && !names.contains(id.substring(folder.length() + 1))); }
    void plain(String folder, String name, SharedFolder.Item item) { this.plain.put(folder + "/" + name, item.fact()); this.coded.remove(folder + "/" + name); }
    boolean encrypted(SharedFolder place, String folder, String name, SharedFolder.Item item) throws Exception {
        String id = folder + "/" + name, fact = item.fact();
        if (item.size == 0 || fact.equals(this.plain.get(id))) return false;
        if (fact.equals(this.coded.get(id))) return true;
        boolean found = encryptedHead(head(place, folder, name, 4)); (found ? this.coded : this.plain).put(id, fact);
        return found;
    }

    /** Encrypted data starts with KTKS. */
    static boolean encryptedHead(byte[] data) { return data.length >= 4 && data[0] == 'K' && data[1] == 'T' && data[2] == 'K' && data[3] == 'S'; }
    static InputStream open(SharedFolder place, String folder, String name) throws Exception { InputStream input = place.open(folder, name); if (input == null) throw new IOException("The file is not in the folder now"); return input; }
    private static byte[] head(SharedFolder place, String folder, String name, int size) throws Exception {
        try (InputStream input = open(place, folder, name)) { byte[] result = new byte[size]; int length = 0; while (length < size) { int count = input.read(result, length, size - length); if (count < 0) break; length += count; } return Arrays.copyOf(result, length); }
    }
    /** The size of an encrypted file without its header and the mark after each part. The header has the size of a part. */
    static long decryptedSize(SharedFolder place, String folder, String name, long size) throws Exception {
        byte[] head = head(place, folder, name, 9); long rest = size - 69; if (head.length < 9 || rest < 16) throw new IOException("The file is not complete");
        long part = ByteBuffer.wrap(head, 5, 4).getInt() + 16L; if (part <= 16) throw new IOException("The file is damaged");
        return rest - 16 * ((rest + part - 1) / part);
    }
    /** A plain library file has its page size and number of pages in the header, so a copy that did not arrive completely is found before it is read. */
    static boolean completeDatabase(byte[] data) {
        if (data.length < 100 || !new String(data, 0, 15, StandardCharsets.US_ASCII).equals("SQLite format 3")) return false;
        ByteBuffer header = ByteBuffer.wrap(data); int page = header.getShort(16) & 0xffff; return (page == 1 ? 65536L : page) * header.getInt(28) == data.length;
    }

    /** After an interrupted replacement: gives the checked version its name, or removes it when the first file is still there. */
    static void finish(SharedFolder place, String folder, Map<String, SharedFolder.Item> files) throws Exception {
        for (String name : new ArrayList<>(files.keySet())) if (name.endsWith(NEXT)) {
            String target = name.substring(0, name.length() - NEXT.length()); files.remove(name);
            if (files.containsKey(target)) place.remove(folder, name); else files.put(target, place.move(folder, name, target));
        }
    }
    /** Replaces an encrypted file by a plain one. The new file is read back before it takes the place of the old one. `reader` can count or stop this reading. */
    SharedFolder.Item replace(SharedFolder place, String folder, String name, long size, SharedFolder.Content content, Reader reader) throws Exception {
        MessageDigest[] written = new MessageDigest[1]; MessageDigest found = MessageDigest.getInstance("SHA-256");
        place.write(folder, name + NEXT, size, output -> { written[0] = MessageDigest.getInstance("SHA-256"); content.write(new DigestOutputStream(output, written[0])); });
        try (InputStream input = reader.open(open(place, folder, name + NEXT))) { byte[] buffer = new byte[65536]; int count; while ((count = input.read(buffer)) != -1) found.update(buffer, 0, count); }
        if (!MessageDigest.isEqual(written[0].digest(), found.digest())) throw new IOException("The new file is not complete");
        SharedFolder.Item item = place.move(folder, name + NEXT, name); this.plain(folder, name, item); return item;
    }
}

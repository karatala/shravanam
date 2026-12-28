package org.karatala.shravanam.player;

import android.content.Context;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/** Sizes of what the application keeps on the device, for Settings, Storage. src/storage-usage.ts has the names of the parts. It reads only sizes, never contents. */
final class StorageUsage {
    private static final int MAX_ENTRIES = 200000;
    private StorageUsage() { }

    /** The size of a file or of all files in a folder. Links are not followed, and an entry that cannot be read counts as zero. */
    private static long size(File file, int depth, int[] seen) {
        if (depth > 16 || ++seen[0] > MAX_ENTRIES) return 0;
        try { if (!file.getCanonicalFile().equals(file.getAbsoluteFile())) return 0; } catch (IOException unreadable) { return 0; }
        if (file.isFile()) return file.length();
        File[] children = file.listFiles(); if (children == null) return 0;
        long bytes = 0; for (File child : children) bytes += size(child, depth + 1, seen);
        return bytes;
    }
    private static File[] list(File folder) { File[] children = folder.listFiles(); return children == null ? new File[0] : children; }
    private static void add(Map<String, Long> parts, String part, long bytes) { Long before = parts.get(part); parts.put(part, Math.max(0, (before == null ? 0 : before) + bytes)); }

    static JSObject read(Context context) throws Exception {
        int[] seen = { 0 }; Map<String, Long> parts = new LinkedHashMap<>();
        File data = new File(context.getApplicationInfo().dataDir).getCanonicalFile(), root = context.getNoBackupFilesDir().getCanonicalFile(), cache = context.getCacheDir().getCanonicalFile();
        for (File child : list(data)) {
            if (child.equals(root) || child.getName().equals("lib")) continue;
            add(parts, child.equals(cache) ? "cache" : child.getName().startsWith("app_webview") ? "browser" : "other", size(child, 0, seen));
        }
        for (File child : list(root)) {
            String name = child.getName();
            if (name.equals("library")) { for (File item : list(child)) add(parts, item.getName().startsWith("shravanam.db") ? "database" : item.getName().equals("covers") ? "covers" : item.getName().equals("subs") ? "subtitles" : "other", size(item, 0, seen)); continue; }
            add(parts, name.equals("youtube-downloads") ? "downloads" : name.equals("media-cache") ? "cache" : name.equals("library-media") ? "copies" : name.equals("whisper") ? "models" : name.equals("youtubedl-android") ? "program" : "other", size(child, 0, seen));
        }
        // Automatic audio is in the downloads folder, but the person sees it as cache (Cache size, Used).
        Long downloads = parts.get("downloads"); long cached = Math.min(OfflineDownloads.get(context).cachedBytes(), downloads == null ? 0 : downloads);
        add(parts, "downloads", -cached); add(parts, "cache", cached);
        JSObject sizes = new JSObject(); for (Map.Entry<String, Long> entry : parts.entrySet()) sizes.put(entry.getKey(), entry.getValue().longValue());
        return new JSObject().put("parts", sizes).put("freeBytes", Math.max(0, root.getUsableSpace()));
    }
}

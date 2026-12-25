package org.karatala.shravanam.player;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Copies of audio and video in `media` of the library folder, the same as src/media-copies.ts. The name is `<code>.<extension>`. They are usual files. Encrypted copies of earlier versions become usual files when the key is here.
 * One file is copied at a time, beside the exchange and the playback. A copy is removed only with its recording or by the person.
 */
final class MediaCopies {
    static final long MAX_BYTES = 20L * 1024 * 1024 * 1024;
    private static final String CONTEXT = "media";
    private static final Pattern FILE_CODE = Pattern.compile("file-(.+)-(\\d{1,15})");
    static final class LocalFile { final String path, extension; final long size, time; LocalFile(String path, String extension, long size, long time) { this.path = path; this.extension = extension; this.size = size; this.time = time; } }
    private interface Action { void run() throws Exception; }
    private final class Input extends FilterInputStream {
        Input(InputStream input) { super(input); }
        private int count(int size) throws IOException { if (MediaCopies.this.cancelled) throw new IOException("Cancelled"); if (size > 0) MediaCopies.this.bytes += size; return size; }
        @Override public int read() throws IOException { int value = super.read(); this.count(value < 0 ? 0 : 1); return value; }
        @Override public int read(byte[] data, int offset, int length) throws IOException { return this.count(super.read(data, offset, length)); }
    }
    private final Context context;
    private final LibraryExchange.Player player;
    private final JSONObject types;
    private final FolderFiles files;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Object lock = new Object();
    private SharedFolder folder;
    private byte[] key;
    private JSONArray copies = new JSONArray(), available = new JSONArray();
    /** Encrypted copies with the titles of their recordings. */
    private Map<String, String> coded = new LinkedHashMap<>();
    private String direction = "", title = "", failure = "";
    private long total;
    private volatile long bytes;
    private volatile boolean cancelled, busy;

    MediaCopies(Context context, LibraryExchange.Player player, FolderFiles files) throws Exception {
        this.context = context; this.player = player; this.files = files;
        try (InputStream input = context.getResources().openRawResource(R.raw.shravanam_media_types)) { this.types = new JSONObject(new String(LibraryPlugin.readBounded(input, 131072), StandardCharsets.UTF_8)); }
    }
    /** Only encrypted copies need the key. */
    void access(SharedFolder folder, byte[] key) { synchronized (this.lock) { this.folder = folder; this.key = key; } }
    /** The number of encrypted copies that need the password. */
    int locked() { synchronized (this.lock) { return this.key == null ? this.coded.size() : 0; } }
    JSONObject state() throws Exception { synchronized (this.lock) { return new JSONObject().put("job", this.direction.isEmpty() ? JSONObject.NULL : new JSONObject().put("direction", this.direction).put("title", this.title).put("bytes", this.bytes).put("total", this.total)).put("copies", this.copies).put("available", this.available).put("problem", this.failure); } }

    private static String extension(String name) { return name.indexOf('.') < 0 ? "" : name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT); }
    /** The recordings by the file name form of their codes. */
    private Map<String, JSONObject> recordings() throws Exception {
        JSONObject result = ProfileData.withLibrary(this.context, false, (database, settings) -> database.call(new JSONObject().put("type", "media").put("settings", settings))), renamed = result.getJSONObject("codes").getJSONObject("renamed"); JSONArray media = result.getJSONArray("media"); Map<String, JSONObject> byCode = new LinkedHashMap<>();
        for (int idx = 0; idx < media.length(); idx++) byCode.put(media.getJSONObject(idx).getString("name"), media.getJSONObject(idx));
        for (Iterator<String> keys = renamed.keys(); keys.hasNext();) { String old = keys.next(); JSONObject item = byCode.get(renamed.getString(old)); if (item != null && !byCode.containsKey(old)) byCode.put(old, item); }
        return byCode;
    }
    private InputStream open(String path) throws IOException { InputStream input = path.startsWith("content:") ? this.context.getContentResolver().openInputStream(Uri.parse(path)) : new FileInputStream(path); if (input == null) throw new IOException("Cannot read the file"); return input; }
    /** The first file of a recording that is on this device now. */
    private LocalFile localFile(JSONArray files) throws Exception {
        for (int idx = 0; idx < files.length(); idx++) {
            JSONObject file = files.getJSONObject(idx); String path = file.getString("path"), name = new File(path).getName(); long expected = file.optLong("size"), size = -1, time = 0;
            if (path.startsWith("content:")) {
                try (Cursor cursor = this.context.getContentResolver().query(Uri.parse(path), null, null, null, null)) {
                    if (cursor == null || !cursor.moveToFirst()) continue;
                    int nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME), sizeColumn = cursor.getColumnIndex(OpenableColumns.SIZE), timeColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                    name = nameColumn < 0 ? "" : cursor.getString(nameColumn); size = sizeColumn < 0 ? -1 : cursor.getLong(sizeColumn); time = timeColumn < 0 ? 0 : cursor.getLong(timeColumn);
                } catch (RuntimeException unavailable) { continue; /* The person removed the file or the access to it. */ }
            } else { File local = new File(path); size = local.isFile() ? local.length() : -1; time = local.lastModified(); }
            if (name != null && size > 0 && size <= MAX_BYTES && (expected <= 0 || size == expected) && this.types.has(extension(name))) return new LocalFile(path, extension(name), size, time);
        }
        return null;
    }
    /** Reads the folder and the files of this device again. */
    void refresh() throws Exception {
        SharedFolder place; boolean open; synchronized (this.lock) { place = this.folder; open = this.key != null; }
        Map<String, String> encrypted = new LinkedHashMap<>(); List<JSONObject> found = new ArrayList<>(), free = new ArrayList<>();
        if (place != null) {
            Map<String, JSONObject> byCode = this.recordings(); Map<JSONObject, LocalFile> local = new LinkedHashMap<>(); Set<JSONObject> copied = new HashSet<>();
            for (JSONObject item : new HashSet<>(byCode.values())) { LocalFile file = this.localFile(item.getJSONArray("files")); if (file != null) local.put(item, file); }
            Map<String, SharedFolder.Item> there = place.list("media"); boolean idle; synchronized (this.lock) { idle = this.direction.isEmpty(); } if (idle) FolderFiles.finish(place, "media", there);
            for (Map.Entry<String, SharedFolder.Item> entry : there.entrySet()) {
                String name = entry.getKey(), extension = extension(name); if (!this.types.has(extension)) continue;
                JSONObject item = byCode.get(name.substring(0, name.length() - extension.length() - 1)); boolean locked = this.files.encrypted(place, "media", name, entry.getValue());
                if (locked) encrypted.put(name, item == null ? name : item.getString("title"));
                // An empty file is an interrupted copy.
                if (item == null || item.isNull("mediaId") || entry.getValue().size == 0) continue;
                copied.add(item); found.add(new JSONObject().put("name", name).put("mediaId", item.getString("mediaId")).put("title", item.getString("title")).put("size", entry.getValue().size).put("here", local.containsKey(item)).put("locked", locked && !open));
            }
            for (Map.Entry<JSONObject, LocalFile> item : local.entrySet()) if (!copied.contains(item.getKey()) && !item.getKey().isNull("mediaId")) free.add(new JSONObject().put("mediaId", item.getKey().getString("mediaId")).put("title", item.getKey().getString("title")).put("size", item.getValue().size));
        }
        java.util.Comparator<JSONObject> order = (first, second) -> first.optString("title").compareToIgnoreCase(second.optString("title")); found.sort(order); free.sort(order);
        synchronized (this.lock) { this.copies = new JSONArray(found); this.available = new JSONArray(free); this.coded = encrypted; }
    }

    private void transfer(InputStream input, OutputStream output) throws IOException { byte[] buffer = new byte[65536]; int count; while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count); }
    private void convertFile(SharedFolder place, byte[] key, String name) throws Exception {
        SharedFolder.Item item = place.list("media").get(name); if (item == null) return;
        long size = FolderFiles.decryptedSize(place, "media", name, item.size); this.total = item.size + size;
        this.files.replace(place, "media", name, size, output -> { this.bytes = 0; try (InputStream input = new Input(new BufferedInputStream(FolderFiles.open(place, "media", name), 65536))) { FolderCrypto.decrypt(key, input, output, CONTEXT); } }, Input::new);
    }
    private void copyFile(SharedFolder place, String mediaId) throws Exception {
        for (Map.Entry<String, JSONObject> entry : this.recordings().entrySet()) {
            JSONObject item = entry.getValue(); if (!mediaId.equals(item.optString("mediaId")) || !entry.getKey().equals(item.getString("name"))) continue;
            LocalFile file = this.localFile(item.getJSONArray("files")); if (file == null) break;
            this.total = file.size; String name = entry.getKey() + "." + file.extension;
            SharedFolder.Item present = place.list("media").get(name); if (present != null && present.size > 0) return;
            place.write("media", name, file.size, output -> {
                this.bytes = 0;
                try (InputStream input = new Input(this.open(file.path))) { this.transfer(input, output); }
                LocalFile after = this.localFile(item.getJSONArray("files"));
                if (this.cancelled || after == null || after.size != file.size || after.time != file.time || this.bytes != file.size) throw new IOException("The file changed");
            });
            return;
        }
        throw new IOException("No file to copy");
    }
    private void restoreFile(SharedFolder place, byte[] key, String name) throws Exception {
        String extension = extension(name), code = name.substring(0, name.length() - extension.length() - 1); JSONObject item = this.recordings().get(code); if (item == null) throw new IOException("No recording for this copy");
        SharedFolder.Item copy = place.list("media").get(name); if (copy == null) throw new IOException("The copy is not in the folder now");
        boolean encrypted = this.files.encrypted(place, "media", name, copy); if (encrypted && key == null) throw new IOException("The copy needs the password");
        this.total = copy.size;
        // A file recording is recognized by its name and size, so its copy gets the same name again.
        Matcher own = FILE_CODE.matcher(item.getString("name")); boolean known = own.matches(); long expected = known ? Long.parseLong(own.group(2)) : 0;
        File folder = new File(LibraryMedia.folder(this.context), item.getString("name")), target = new File(folder, (known ? own.group(1) : item.getString("name")) + "." + extension), pending = new File(folder, target.getName() + ".pending");
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Cannot create a folder for the file");
        if (!target.isFile() || expected > 0 && target.length() != expected) {
            try {
                try (InputStream input = new Input(new BufferedInputStream(FolderFiles.open(place, "media", name), 65536)); FileOutputStream file = new FileOutputStream(pending); OutputStream output = new java.io.BufferedOutputStream(file, 65536)) { if (encrypted) FolderCrypto.decrypt(key, input, output, CONTEXT); else this.transfer(input, output); output.flush(); file.getFD().sync(); }
                if (this.cancelled || pending.length() == 0 || !encrypted && pending.length() != copy.size || expected > 0 && pending.length() != expected) throw new IOException("The copy has another size");
                if (!pending.renameTo(target)) throw new IOException("Cannot save the file");
            } finally { if (pending.exists() && !pending.delete()) PlaybackDiagnostics.record("exchange.media.rest", "Cannot remove an incomplete file"); }
        }
        this.player.attach(item, target, extension);
    }
    private void work(String direction, String title, Action action) {
        synchronized (this.lock) { if (this.folder == null) return; this.direction = direction; this.title = title; this.failure = ""; this.total = 0; }
        this.bytes = 0;
        try { action.run(); }
        catch (Exception problem) {
            if (!this.cancelled) {
                PlaybackDiagnostics.record("exchange.media.failed", "A copy of audio or video failed", problem);
                String text = direction.equals("convert") ? "Cannot make a usual file from the encrypted copy of \"" + title + "\" in the library folder. The copy stays as it is. Check that the folder is available and has free space for one more copy, then press Sync now. / Не удалось сделать обычный файл из зашифрованной копии «" + title + "» в папке библиотеки. Копия осталась как была. Проверьте, что папка доступна и в ней есть место ещё для одной копии, затем нажмите «Обменяться сейчас»." : direction.equals("copy") ? "Cannot copy \"" + title + "\" to the library folder. Check that its file opens, that the folder is available and that it has free space, then copy it again. / Не удалось скопировать «" + title + "» в папку библиотеки. Проверьте, что файл записи открывается, папка доступна и в ней есть место, затем скопируйте снова." : "Cannot use the copy of \"" + title + "\" from the library folder. Wait until your sync application finishes, check the free space on this device, then try again. / Не удалось взять копию «" + title + "» из папки библиотеки. Дождитесь окончания синхронизации папки, проверьте свободное место на устройстве и повторите.";
                synchronized (this.lock) { this.failure = text; }
            }
        } finally { synchronized (this.lock) { this.direction = ""; } try { this.refresh(); } catch (Exception problem) { PlaybackDiagnostics.record("exchange.media.list", "Cannot read the media copies", problem); } }
    }
    private static JSONObject find(JSONArray list, String field, String value) { for (int idx = 0; idx < list.length(); idx++) if (value.equals(list.optJSONObject(idx).optString(field))) return list.optJSONObject(idx); return null; }
    private void start(Runnable action) { synchronized (this.lock) { if (this.busy) return; this.busy = true; this.cancelled = false; } this.worker.execute(() -> { try { action.run(); } finally { this.busy = false; } }); }
    private void copyOne(String mediaId, String title) { SharedFolder place; synchronized (this.lock) { place = this.folder; } this.work("copy", title, () -> this.copyFile(place, mediaId)); }
    void copy(String mediaId) { JSONObject item; synchronized (this.lock) { item = find(this.available, "mediaId", mediaId); } if (item != null) this.start(() -> this.copyOne(mediaId, item.optString("title"))); }
    void restore(String name) { JSONObject item; SharedFolder place; byte[] key; synchronized (this.lock) { item = find(this.copies, "name", name); place = this.folder; key = this.key; } if (item != null) this.start(() -> this.work("restore", item.optString("title"), () -> this.restoreFile(place, key, name))); }
    /** Encrypted copies of earlier versions become usual files. Then, in automatic mode, each file without a copy is copied one time. A failed file waits for the next exchange. */
    void copyMissing(boolean auto) { synchronized (this.lock) { if (!auto && (this.key == null || this.coded.isEmpty())) return; } this.start(() -> {
        SharedFolder place; byte[] key; Map<String, String> encrypted; synchronized (this.lock) { place = this.folder; key = this.key; encrypted = this.coded; }
        if (key != null) for (Map.Entry<String, String> copy : encrypted.entrySet()) { if (this.cancelled) return; this.work("convert", copy.getValue(), () -> this.convertFile(place, key, copy.getKey())); }
        Set<String> tried = new HashSet<>();
        while (auto && !this.cancelled) {
            JSONObject next = null; synchronized (this.lock) { for (int idx = 0; next == null && idx < this.available.length(); idx++) if (!tried.contains(this.available.optJSONObject(idx).optString("mediaId"))) next = this.available.optJSONObject(idx); if (this.folder == null) return; }
            if (next == null) return;
            tried.add(next.optString("mediaId")); this.copyOne(next.optString("mediaId"), next.optString("title"));
        }
    }); }
    /** Removes the copies of recordings that were deleted for ever. */
    void removeDeleted(SharedFolder place, Set<String> deleted) throws Exception {
        for (String name : new ArrayList<>(place.list("media").keySet())) { String extension = extension(name); if (this.types.has(extension) && deleted.contains(name.substring(0, name.length() - extension.length() - 1))) place.remove("media", name); }
    }
    /** The file of the recording on this device stays. */
    void remove(String name) throws Exception { SharedFolder place; synchronized (this.lock) { place = find(this.copies, "name", name) == null ? null : this.folder; } if (place != null) { place.remove("media", name); this.refresh(); } }
    void cancel() { this.cancelled = true; }
    void await() throws Exception { this.worker.submit(() -> { }).get(); }
}

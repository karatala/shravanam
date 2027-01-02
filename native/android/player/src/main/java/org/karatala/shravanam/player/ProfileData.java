package org.karatala.shravanam.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.AtomicFile;
import com.getcapacitor.JSObject;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Owns the data of the application in one private folder: the library in `shravanam.db`, the settings in `config.ini`, the state of the player in `player` and small documents in `documents`.
 * Memory holds the open values. The library has the form of one text document for the interface and the background work; LibraryDatabase saves its changes into the tables.
 * This text is large, so it stays in memory only while somebody uses it. Without use it goes to the private file `state/library.text` until the next read; a new start does not use that file. `ask` answers a small question without the text.
 * LibraryExchange makes the copies in the folder that the person selected. Earlier versions kept the working files there: `open` reads them one time and does not change them.
 */
final class ProfileData {
    /** The earlier data folder. */
    interface Folder { byte[] read(String path) throws Exception; }
    interface FailureListener { void changed(String message); }
    interface LibraryTask { JSONObject run(LibraryDatabase database, JSONObject settings) throws Exception; }
    private static final class Entry {
        /** Text of a document, or null when it does not exist. */
        byte[] bytes;
        /** Values of a player store, or null for a document. */
        Map<String, Object> values;
        long version;
        boolean unsaved;
        /** The small difference between the saved library and `bytes`. Null: save the complete text. */
        LibraryChange change;
    }
    /** A part of a library save. `previous` is the new recovery copy, or null when it did not change. */
    static final class LibraryChange {
        final String records, previous;
        LibraryChange(String records, String previous) { this.records = records; this.previous = previous; }
    }
    static final List<String> documents = Arrays.asList("library", "webdav", "backup", "schedule");
    static final List<String> stores = Arrays.asList("shravanam.playback", "shravanam.listening", "shravanam.queue", "shravanam.sleep", "shravanam-interface", "video-captions", "site-configs");
    /** Settings of the interface, and of the exchange, the cache, Trash and covers with the names of their sections. */
    private static final List<String> settingStores = Arrays.asList(SettingsFile.INTERFACE, "sync", "cache", "trash", "covers");
    private static final int retrySeconds = 60, idleSeconds = 60;
    private static final String releasedPath = "state/library.text", notMovedPath = "state/not-moved", movedTimesPath = "state/moved-times-restored", openingPath = "state/opening-facts";
    private static final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(), writer = Executors.newSingleThreadScheduledExecutor(), libraryWorker = Executors.newSingleThreadScheduledExecutor();
    private static final Object lock = new Object();
    private static Map<String, Entry> entries;
    private static File home;
    private static String savedSettings = "";
    private static long versions;
    private static boolean settingsUnsaved, exclusive, retryPlanned, releasePlanned, closed;
    private static long libraryUsed, releasedVersion;
    private static Future<?> opening;
    private static LibraryDatabase database;
    /** Digests of the saved files in `state`. */
    private static final Map<String, String> savedFacts = new HashMap<>();
    private static String storeFailure = "", libraryFailure = "";
    private static FailureListener listener;

    /** These values have file access that Android gives to one installation only. */
    static boolean local(String store, String name) { return store.equals("shravanam.playback") && name.equals("recent"); }
    static File home(Context context) { return new File(context.getNoBackupFilesDir(), "library"); }
    private static boolean opened(Context context) { return new File(home(context), "config.ini").isFile() || new File(home(context), "config.ini.bak").isFile(); }
    /** False before the first start of the interface. Then the usual Android preferences have the values. */
    static boolean configured(Context context) { return opened(context) || ProfileStorage.configured(context); }
    private static byte[] utf8(Object value) { return value.toString().getBytes(StandardCharsets.UTF_8); }
    private static JSONObject parsed(byte[] bytes) throws Exception { return new JSONObject(new String(bytes, StandardCharsets.UTF_8)); }
    private static byte[] bytes(File file) throws IOException { String text = LibraryFiles.readText(file); return text == null ? null : text.getBytes(StandardCharsets.UTF_8); }
    private static File documentFile(File folder, String name) { return new File(folder, "documents/" + name + ".json"); }
    private static File storeFile(File folder, String store) { return new File(folder, "player/" + store.replaceFirst("^shravanam[.-]", "") + ".json"); }
    private static void write(File file, byte[] bytes) throws IOException { File parent = file.getParentFile(); if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("Cannot create the folder of the application data"); LibraryFiles.write(file, bytes); }

    // Player stores as text.
    private static byte[] encoded(String store, Map<String, ?> source) throws Exception {
        JSONObject values = new JSONObject();
        for (Map.Entry<String, ?> entry : new TreeMap<>(source).entrySet()) {
            Object value = entry.getValue();
            String type = value instanceof String ? "string" : value instanceof Long ? "long" : value instanceof Integer ? "int" : value instanceof Float ? "float" : value instanceof Boolean ? "boolean" : null;
            if (type != null && !local(store, entry.getKey())) values.put(entry.getKey(), new JSONObject().put("type", type).put("value", value.toString()));
        }
        return utf8(new JSONObject().put("version", 1).put("values", values));
    }
    /** A value that this version cannot read is left out, and the others are used. The log gets no name and no value. */
    private static Map<String, Object> decode(String store, JSONObject values) {
        Map<String, Object> result = new HashMap<>(); int unknown = 0;
        for (Iterator<String> keys = values.keys(); keys.hasNext();) try {
            String name = keys.next(), value = values.getJSONObject(name).getString("value");
            switch (values.getJSONObject(name).getString("type")) {
                case "string": result.put(name, value); break;
                case "long": result.put(name, Long.parseLong(value)); break;
                case "int": result.put(name, Integer.parseInt(value)); break;
                case "float": result.put(name, Float.parseFloat(value)); break;
                case "boolean": result.put(name, Boolean.parseBoolean(value)); break;
                default: unknown++;
            }
        } catch (org.json.JSONException | NumberFormatException damaged) { unknown++; }
        if (unknown > 0) PlaybackDiagnostics.record("profile.values.skipped", store + ": " + unknown + " values cannot be read");
        return result;
    }

    // Data of earlier versions. It is only read.
    private static byte[] legacyDocument(Context context, String name) throws Exception {
        AtomicFile file = new AtomicFile(new File(context.getNoBackupFilesDir(), "portable-" + name));
        try (DataInputStream input = new DataInputStream(file.openRead())) {
            input.readLong();
            return LibraryPlugin.readBounded(input, LibraryPlugin.MAX_STORE);
        } catch (FileNotFoundException missing) { if (file.getBaseFile().exists()) throw missing; return null; }
    }
    /** A change that the earlier data folder did not accept is newer than the folder. */
    private static byte[] unsaved(Context context, String owner, String path) throws Exception { return bytes(new File(context.getNoBackupFilesDir(), "profile-unsaved/" + FolderCrypto.hex(FolderCrypto.sha256(utf8(owner))).substring(0, 32) + "/" + path.replace('/', '_'))); }
    static byte[] earlier(Context context, Folder folder, String owner, String path) throws Exception { byte[] kept = unsaved(context, owner, path); return kept != null ? kept : folder.read(path); }
    private static String earlierPath(String store) { return "player/" + store.replaceFirst("^shravanam[.-]", "") + ".json"; }

    private static void remove(File file) { File[] children = file.listFiles(); if (children != null) for (File child : children) remove(child); if (file.exists() && !file.delete()) throw new IllegalStateException("Cannot clear an incomplete copy of the data"); }

    /** Opens the data. The first time it is made from the earlier folder, or from the private data of an installation without a folder. Nothing changes in the source. */
    static void open(Context context, ProfileStorage earlier) throws Exception { open(context, earlier == null ? null : earlier::read, ProfileStorage.preferences(context).getString("profile-id", "")); if (earlier != null) keepFolder(context, earlier); }
    static synchronized void open(Context context, Folder earlier, String owner) throws Exception {
        synchronized (lock) { if (entries != null) return; }
        if (!opened(context)) convert(context, earlier, owner, null);
        // One time: recordings that did not change after the move get back the time of the moved library (restoreMovedTimes). Until it is done, the moved library is read again.
        byte[] moved = null;
        if (earlier != null && !new File(home(context), movedTimesPath).exists()) {
            try { moved = earlier(context, earlier, owner, "library.json"); }
            catch (Exception error) { PlaybackDiagnostics.record("profile.moved-times.failed", "Cannot read the moved library to restore its times", error); }
        }
        load(context, moved);
    }
    /** The number of recordings and the time of the last change, 0 when it is unknown. Null: no library. */
    static JSObject summary(String library) throws org.json.JSONException {
        int recordings = 0; long changed = 0; JSONArray records = library == null ? new JSONArray() : new JSONObject(library).getJSONObject("library").getJSONArray("records");
        for (int idx = 0; idx < records.length(); idx++) { JSONObject record = records.getJSONObject(idx); if ("media".equals(record.optString("kind"))) recordings++; changed = Math.max(changed, record.optLong("updatedAt")); }
        return new JSObject().put("recordings", recordings).put("changed", changed);
    }
    /** Replaces the data of the application with the data of an earlier folder. The caller asks the person first and starts the application again; until then nothing is written. The replaced data stays in `library.before-<time>`, and after a failure the current data is open again. Exchange: what the exchange with other devices must still know, from LibraryExchange.replace; null for a new installation. */
    static synchronized void adopt(Context context, Folder earlier, String owner, JSONObject exchange) throws Exception {
        waitForLibrary(); save();
        synchronized (lock) { closed = true; }
        writer.submit(() -> { }).get(); libraryWorker.submit(() -> { database.close(); }).get();
        try { convert(context, earlier, owner, exchange); }
        catch (Exception failure) { synchronized (lock) { entries = null; closed = false; } load(context); throw failure; }
    }
    /** Work continues in a new folder that gets its final name last, so an interrupted conversion starts again from the untouched source. */
    private static void convert(Context context, Folder earlier, String owner, JSONObject exchange) throws Exception {
        Map<String, byte[]> texts = new HashMap<>(); Map<String, Map<String, Object>> values = new HashMap<>(); JSONObject combined = null;
        for (String name : documents) texts.put(name, earlier == null ? legacyDocument(context, name) : earlier(context, earlier, owner, name + ".json"));
        for (String store : stores) {
            if (earlier == null) { Map<String, Object> saved = new HashMap<>(context.getSharedPreferences(store, Context.MODE_PRIVATE).getAll()); saved.keySet().removeIf(name -> local(store, name)); values.put(store, saved); continue; }
            byte[] bytes = earlier(context, earlier, owner, earlierPath(store));
            try {
                if (bytes != null) { values.put(store, decode(store, parsed(bytes).getJSONObject("values"))); continue; }
                // The first version of the data folder had all stores in one file.
                if (combined == null) { byte[] old = earlier.read("state.json"); combined = old == null ? new JSONObject() : parsed(old); }
                JSONObject saved = combined.optJSONObject("stores") == null ? null : combined.getJSONObject("stores").optJSONObject(store);
                values.put(store, saved == null ? new HashMap<>() : decode(store, saved));
            } catch (org.json.JSONException damaged) { throw new Exception("Cannot read the saved player data. In the data folder rename the player folder to player-damaged, then select the folder again.", damaged); }
        }
        // An earlier version had no settings of the exchange, the cache and Trash, so a replacement keeps the current ones.
        for (String store : settingStores) values.put(store, exchange == null || store.equals(SettingsFile.INTERFACE) ? new HashMap<>() : new HashMap<>(values(store)));
        byte[] settings = earlier == null ? null : earlier.read("settings.json");
        if (settings != null) try { JSONObject saved = parsed(settings).getJSONObject("values"); for (Iterator<String> keys = saved.keys(); keys.hasNext();) { String key = keys.next(); values.get(SettingsFile.INTERFACE).put(key, saved.getString(key)); } } catch (org.json.JSONException damaged) { PlaybackDiagnostics.record("profile.settings.damaged", "The earlier interface settings cannot be read; the usual ones are used", damaged); }

        File target = home(context), next = new File(target.getPath() + ".new"); remove(next);
        if (texts.get("library") != null) {
            try {
                JSONObject records = parsed(texts.get("library"));
                if (!records.getString("deviceId").matches("d[a-f0-9]{32}")) throw new Exception("Unknown library");
                records.getJSONObject("library").getJSONArray("records");
            } catch (Exception damaged) { throw new Exception("Cannot read library.json in the data folder. Wait until your cloud application finishes downloading, or rename the newest library.json.shravanam-old file to library.json.", damaged); }
            try (LibraryDatabase created = new LibraryDatabase(context, next)) {
                JSONObject result = created.call(new JSONObject().put("type", "convert").put("store", new String(texts.get("library"), StandardCharsets.UTF_8)).put("sleeps", sleeps(values.get("shravanam.sleep"))).put("tapeRates", tapeRates(values.get("shravanam.playback"))).put("settings", player(values.get("shravanam.playback"))));
                int left = result.getInt("skipped"); String reasons = result.getJSONObject("reasons").toString();
                if (!reasons.equals("{}")) PlaybackDiagnostics.record("profile.convert.skipped", "Records that did not move to the new library: " + left + ". Kinds and reasons: " + reasons);
                if (left > 0) write(new File(next, notMovedPath), utf8(left));
                write(new File(next, "state/library.json"), utf8(result.getString("state"))); write(new File(next, "state/previous.json"), utf8(result.getString("previous")));
            }
        }
        for (String name : documents) if (!name.equals("library") && texts.get(name) != null) write(documentFile(next, name), texts.get(name));
        for (String store : stores) write(storeFile(next, store), encoded(store, SettingsFile.state(store, values.get(store))));
        if (exchange != null) {
            // The person chose these settings now, so they are newer than the copy of this device in the folder.
            exchange.put("shared", new JSONObject().put("text", SettingsFile.sharedText(values.get("shravanam.playback"))).put("changed", System.currentTimeMillis()).put("written", "")); write(new File(next, "state/sync.json"), utf8(exchange));
            for (String secret : new String[] { "state/sync-secret", "state/webdav-secret" }) { File current = new File(target, secret); if (current.isFile()) write(new File(next, secret), LibraryFiles.read(current)); }
        }
        write(new File(next, "config.ini"), utf8(SettingsFile.render(SettingsFile.sections(values))));
        File before = opened(context) ? new File(target.getPath() + ".before-" + System.currentTimeMillis()) : null;
        if (before == null) remove(target); else if (!target.renameTo(before)) throw new IOException("Cannot prepare your data on this device. Free some space and try again.");
        if (!next.renameTo(target)) { if (before != null && !before.renameTo(target)) PlaybackDiagnostics.record("profile.replace.failed", "The current data stays in " + before.getName()); throw new IOException("Cannot prepare your data on this device. Free some space and try again."); }
    }
    /** The number of old records that did not move to the new library. They are still in the old files. */
    static int notMoved(Context context) throws IOException { String text = LibraryFiles.readText(new File(home(context), notMovedPath)); return text == null ? 0 : Integer.parseInt(text); }
    /** The starts of confirmed sleep, by the key of the recording. */
    private static JSONObject sleeps(Map<String, Object> store) throws Exception {
        JSONObject result = new JSONObject(), markers;
        try { markers = new JSONObject(store.get("state") instanceof String ? (String) store.get("state") : "{}").optJSONObject("timelineMarkers"); }
        catch (org.json.JSONException damaged) { PlaybackDiagnostics.record("profile.sleep.damaged", "The earlier places of sleep cannot be read"); return result; }
        if (markers != null) for (Iterator<String> keys = markers.keys(); keys.hasNext();) {
            String key = keys.next(); JSONArray items = markers.optJSONArray(key), times = new JSONArray();
            for (int idx = 0; items != null && idx < items.length(); idx++) { JSONObject marker = items.optJSONObject(idx); if (marker != null && "sleep".equals(marker.optString("kind"))) times.put(marker.optDouble("from", marker.optDouble("time", 0))); }
            if (times.length() > 0) result.put(key, times);
        }
        return result;
    }
    private static JSONObject tapeRates(Map<String, Object> store) throws Exception { JSONObject result = new JSONObject(); for (Map.Entry<String, Object> value : store.entrySet()) if (value.getKey().startsWith("tape-rate.") && value.getValue() instanceof Number) result.put(value.getKey().substring(10), value.getValue()); return result; }
    private static JSONObject player(Map<String, Object> values) throws Exception {
        Object speed = values.get("speed"), backward = values.get("backward"), forward = values.get("forward");
        return new JSONObject().put("speed", speed instanceof Number ? Double.parseDouble(speed.toString()) : 1).put("backward", backward instanceof Number ? ((Number) backward).intValue() : 15).put("forward", forward instanceof Number ? ((Number) forward).intValue() : 30);
    }

    private static void load(Context context) throws Exception { load(context, null); }
    private static void load(Context context, byte[] moved) throws Exception {
        File folder = home(context); Map<String, Entry> loaded = new HashMap<>(); Map<String, Map<String, Object>> values = new HashMap<>();
        for (String store : stores) { byte[] bytes = bytes(storeFile(folder, store)); values.put(store, bytes == null ? new HashMap<>() : decode(store, parsed(bytes).getJSONObject("values"))); }
        for (String store : settingStores) values.put(store, new HashMap<>());
        SettingsFile.apply(SettingsFile.parse(LibraryFiles.readText(new File(folder, "config.ini"))), values);
        for (String name : documents) { Entry entry = new Entry(); if (!name.equals("library")) entry.bytes = bytes(documentFile(folder, name)); loaded.put(name, entry); }
        for (Map.Entry<String, Map<String, Object>> store : values.entrySet()) { Entry entry = new Entry(); entry.values = store.getValue(); loaded.put(store.getKey(), entry); }
        synchronized (lock) {
            for (Entry entry : loaded.values()) entry.version = entry.bytes == null && entry.values == null ? 0 : ++versions;
            entries = loaded; home = folder; savedSettings = SettingsFile.render(settingsOf(loaded)); settingsUnsaved = false;
            opening = libraryWorker.submit(() -> { openLibrary(context.getApplicationContext(), folder, moved); return null; });
        }
    }
    private static void openLibrary(Context context, File folder, byte[] moved) throws Exception {
        savedFacts.clear();
        String state = LibraryFiles.readText(new File(folder, "state/library.json")), previous = LibraryFiles.readText(new File(folder, "state/previous.json"));
        LibraryDatabase next = new LibraryDatabase(context, folder);
        try {
            byte[] id = new byte[16]; new SecureRandom().nextBytes(id);
            JSONObject saved = state == null ? null : new JSONObject().put("state", state).put("previous", previous == null ? "null" : previous);
            JSONObject request = new JSONObject().put("type", "open").put("deviceId", "d" + FolderCrypto.hex(id)).put("saved", saved == null ? JSONObject.NULL : saved).put("facts", openingFacts(context, folder)).put("settings", playerSettings()), opened;
            try { opened = next.call(moved == null ? request : new JSONObject(request.toString()).put("moved", new String(moved, StandardCharsets.UTF_8))); }
            catch (Exception failure) {
                if (moved == null) throw failure;
                // The times stay as they are; the library itself opens without this step.
                PlaybackDiagnostics.record("profile.moved-times.failed", "Cannot restore the times of the moved library", failure); opened = next.call(request); moved = null;
            }
            if (moved != null) { write(new File(folder, movedTimesPath), utf8(opened.optInt("restored"))); PlaybackDiagnostics.record("profile.moved-times", "Recordings that got back the time of the moved library: " + opened.optInt("restored")); }
            String store = opened.getString("store");
            savedFacts.put("state", digest(state)); savedFacts.put("previous", digest(previous));
            synchronized (lock) { Entry entry = entries.get("library"); entry.bytes = utf8(store); entry.version = ++versions; database = next; useLibrary(); }
            // Later, so the page does not wait for this file.
            if (!opened.isNull("facts")) { String facts = opened.getString("facts"); libraryWorker.execute(() -> keepOpeningFacts(context, folder, facts)); }
        } catch (Exception failure) { next.close(); throw failure; }
    }
    /** Slow results of the last opening (src/data/opening-facts.ts). The first line names the installed version, because another version can have other rules. */
    private static String installation(Context context) throws Exception { android.content.pm.PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0); return info.versionName + " " + info.lastUpdateTime; }
    private static Object openingFacts(Context context, File folder) {
        try { String text = LibraryFiles.readText(new File(folder, openingPath)), head = installation(context) + "\n"; return text != null && text.startsWith(head) ? text.substring(head.length()) : JSONObject.NULL; }
        catch (Exception failure) { PlaybackDiagnostics.record("library.facts.failed", "The library opens with the complete work", failure); return JSONObject.NULL; }
    }
    private static void keepOpeningFacts(Context context, File folder, String facts) {
        synchronized (lock) { if (closed || entries == null) return; }
        try { write(new File(folder, openingPath), utf8(installation(context) + "\n" + facts)); }
        catch (Exception failure) { PlaybackDiagnostics.record("library.facts.failed", "The next start does the complete work again", failure); }
    }
    private static String digest(String text) throws Exception { return text == null ? "" : FolderCrypto.hex(FolderCrypto.sha256(utf8(text))); }
    /** The library opens after the player data, because it takes longer. */
    private static void waitForLibrary() throws Exception {
        Future<?> work; synchronized (lock) { work = opening; }
        result(work);
    }
    private static <Value> Value result(Future<Value> work) throws Exception {
        try { return work.get(); }
        catch (ExecutionException failure) { throw failure.getCause() instanceof Exception ? (Exception) failure.getCause() : failure; }
    }
    /** The exchange continues in the folder that had the working data. */
    private static void keepFolder(Context context, ProfileStorage earlier) throws Exception {
        SharedPreferences exchange = context.getSharedPreferences("shravanam.folder", Context.MODE_PRIVATE); String tree = earlier.isInternal() ? null : ProfileStorage.preferences(context).getString("tree", null);
        if (tree == null || !exchange.getString("tree", "").isEmpty()) return;
        if (!exchange.edit().putBoolean("prompted", true).putString("tree", tree).putString("label", ProfileStorage.external(context, Uri.parse(tree)).name()).commit()) throw new Exception("Cannot remember the selected folder. Free some space and try again.");
    }

    private static boolean loaded() { synchronized (lock) { return entries != null; } }
    private static void require(Context context) throws Exception { if (!loaded()) { if (!opened(context)) throw new IllegalStateException("Open Shravanam once to prepare its data"); open(context, movedSource(context), ProfileStorage.preferences(context).getString("profile-id", "")); } }
    /** The earlier folder until the moved recordings have their times back, also when work without the interface opens the data first. Null: done, or the folder cannot be used now. */
    private static Folder movedSource(Context context) {
        if (new File(home(context), movedTimesPath).exists()) return null;
        try { return ProfileStorage.current(context)::read; }
        catch (Exception error) { PlaybackDiagnostics.record("profile.moved-times.failed", "Cannot open the earlier folder to restore the times of the moved library", error); return null; }
    }
    /** For work without the interface. */
    static boolean ready(Context context) {
        if (loaded()) return true;
        if (!opened(context)) return false;
        try { require(context); return true; }
        catch (Exception error) { PlaybackDiagnostics.record("profile.unavailable", "Cannot open the application data", error); return false; }
    }

    // Documents.
    static JSObject read(Context context, String name) throws Exception {
        if (!configured(context)) { byte[] old = legacyDocument(context, name); return new JSObject().put("version", old == null ? 0 : 1).put("data", old == null ? JSONObject.NULL : new String(old, StandardCharsets.UTF_8)); }
        require(context); boolean library = name.equals("library"); if (library) waitForLibrary();
        byte[] bytes; long version;
        for (;;) {
            synchronized (lock) { Entry entry = entries.get(name); bytes = entry.bytes; version = entry.version; if (library && bytes != null) useLibrary(); }
            if (!library || bytes != null) break;
            byte[] text = bytes(released(context));
            synchronized (lock) {
                Entry entry = entries.get(name); if (entry.bytes != null || entry.version != version) continue;
                // An empty answer would look like a new library, and the interface could save it.
                if (text == null) throw new IOException("Cannot read the library. Close Shravanam and open it again. / Не удалось прочитать библиотеку. Закройте Shravanam и откройте снова.");
                entry.bytes = text;
            }
        }
        return new JSObject().put("version", version).put("data", bytes == null ? JSONObject.NULL : new String(bytes, StandardCharsets.UTF_8));
    }
    static long version(Context context, String name) throws Exception {
        if (!configured(context)) return legacyDocument(context, name) == null ? 0 : 1;
        require(context); if (name.equals("library")) waitForLibrary();
        synchronized (lock) { return entries.get(name).version; }
    }
    /** While changes of other devices are joined, a change of the library waits and is then refused, so the caller makes it again in the new state. */
    static long write(Context context, String name, long expected, byte[] bytes) throws Exception { return write(context, name, expected, bytes, null); }
    static long write(Context context, String name, long expected, byte[] bytes, LibraryChange change) throws Exception {
        if (!configured(context)) throw new IllegalStateException("Open Shravanam once to prepare its data");
        require(context); boolean library = name.equals("library"); if (library) waitForLibrary();
        long version;
        synchronized (lock) {
            while (library && exclusive) lock.wait();
            Entry entry = entries.get(name);
            if (entry.version != expected) throw new LibraryChanged("Library changed");
            // A difference is correct only for the state that the tables already have.
            entry.change = entry.unsaved ? null : change;
            entry.bytes = bytes; entry.version = version = ++versions; entry.unsaved = true; if (library) useLibrary();
        }
        if (library) libraryWorker.execute(ProfileData::saveLibrary); else flushSoon();
        return version;
    }

    // The text of the library.
    /** Call it with the lock. */
    private static void useLibrary() { libraryUsed = System.nanoTime(); if (!releasePlanned) { releasePlanned = true; timer.schedule(ProfileData::releaseSoon, idleSeconds, TimeUnit.SECONDS); } }
    private static void releaseIdleLibrary() {
        long idle; synchronized (lock) { releasePlanned = false; idle = TimeUnit.NANOSECONDS.toSeconds(System.nanoTime() - libraryUsed); }
        if (idle >= idleSeconds && releaseLibrary()) return;
        synchronized (lock) { if (!releasePlanned) { releasePlanned = true; timer.schedule(ProfileData::releaseSoon, Math.max(1, idleSeconds - idle), TimeUnit.SECONDS); } }
    }
    /** The library thread writes the file, so it cannot write while adopt changes the folder. */
    private static void releaseSoon() { libraryWorker.execute(ProfileData::releaseIdleLibrary); }
    private static File released(Context context) { return new File(home(context), releasedPath); }
    /** False when the text must stay: a change waits for its save, somebody changed it now, or the file cannot be written. */
    static boolean releaseLibrary() {
        byte[] bytes; long version; File folder;
        synchronized (lock) { if (entries == null || entries.get("library").bytes == null) return true; Entry entry = entries.get("library"); if (entry.unsaved || closed) return false; bytes = entry.bytes; version = entry.version; folder = home; }
        try { if (releasedVersion != version) { write(new File(folder, releasedPath), bytes); releasedVersion = version; } }
        catch (IOException failure) { PlaybackDiagnostics.record("library.release.failed", "The library stays in memory", failure); return false; }
        synchronized (lock) { Entry entry = entries == null ? null : entries.get("library"); if (entry == null || entry.version != version || entry.unsaved) return false; entry.bytes = null; return true; }
    }
    static boolean holdsLibrary() { synchronized (lock) { return entries != null && entries.get("library").bytes != null; } }
    /** One small question to the library. */
    static JSONObject ask(Context context, JSONObject request) throws Exception {
        require(context); waitForLibrary();
        return result(libraryWorker.submit(() -> { saveLibrary(); LibraryDatabase target; synchronized (lock) { target = database; } return target.call(request); }));
    }

    // Player stores. ProfilePreferences gives them the usual Android preferences interface.
    /** A change replaces the map and never edits it, so a reader needs no copy. */
    /** A store that this version does not know has no values, so a missing setting gives its default value. */
    static Map<String, Object> values(String store) { synchronized (lock) { Entry entry = entries == null ? null : entries.get(store); return entry == null || entry.values == null ? Collections.emptyMap() : Collections.unmodifiableMap(entry.values); } }
    static boolean edit(String store, boolean clear, Map<String, Object> changes) {
        synchronized (lock) {
            Entry entry = entries == null ? null : entries.get(store);
            if (entry == null || entry.values == null) return false;
            Map<String, Object> next = clear ? new HashMap<>() : new HashMap<>(entry.values);
            for (Map.Entry<String, Object> change : changes.entrySet()) if (change.getValue() == null) next.remove(change.getKey()); else next.put(change.getKey(), change.getValue());
            if (next.equals(entry.values)) return true;
            entry.values = next; entry.unsaved = stores.contains(store); settingsUnsaved = true;
        }
        flushSoon();
        return true;
    }

    // Settings.
    private static Map<String, Map<String, Object>> valuesOf(Map<String, Entry> source) { Map<String, Map<String, Object>> result = new HashMap<>(); for (Map.Entry<String, Entry> entry : source.entrySet()) if (entry.getValue().values != null) result.put(entry.getKey(), entry.getValue().values); return result; }
    private static Map<String, Map<String, String>> settingsOf(Map<String, Entry> source) throws Exception { return SettingsFile.sections(valuesOf(source)); }
    static Map<String, Map<String, String>> settings() throws Exception { synchronized (lock) { return settingsOf(entries); } }
    /** Puts the settings of a copy in place, for a new installation. */
    static void restoreSettings(Map<String, Map<String, String>> sections) throws Exception {
        Map<String, Map<String, Object>> next = new HashMap<>();
        synchronized (lock) { for (Map.Entry<String, Map<String, Object>> store : valuesOf(entries).entrySet()) next.put(store.getKey(), new HashMap<>(store.getValue())); }
        SettingsFile.apply(sections, next);
        for (Map.Entry<String, Map<String, Object>> store : next.entrySet()) edit(store.getKey(), false, store.getValue());
    }
    private static JSONObject playerSettings() throws Exception { return player(values("shravanam.playback")); }

    // Writing. One thread writes each kind of data, so a newer value is never replaced by an older one.
    private static void flushSoon() { writer.execute(ProfileData::flush); }
    /** Runs the action after the changes up to now were saved or failed. */
    static void afterWrite(String name, Runnable action) { (name.equals("library") ? libraryWorker : writer).execute(action); }
    private static void flush() {
        for (;;) {
            Entry entry = null; File target = null; byte[] bytes = null; String settings = null;
            try {
                synchronized (lock) {
                    if (entries == null || closed) return;
                    if (settingsUnsaved) { settingsUnsaved = false; settings = SettingsFile.render(settingsOf(entries)); if (settings.equals(savedSettings)) settings = null; }
                    if (settings == null) for (Map.Entry<String, Entry> item : entries.entrySet()) if (item.getValue().unsaved && !item.getKey().equals("library")) {
                        entry = item.getValue(); entry.unsaved = false;
                        target = entry.values == null ? documentFile(home, item.getKey()) : storeFile(home, item.getKey());
                        bytes = entry.values == null ? entry.bytes : encoded(item.getKey(), SettingsFile.state(item.getKey(), entry.values));
                        break;
                    }
                    if (settings != null) { target = new File(home, "config.ini"); bytes = utf8(settings); }
                }
                if (target == null) { report("", null); return; }
                write(target, bytes);
                if (settings != null) savedSettings = settings;
            } catch (Exception error) {
                synchronized (lock) { if (entry != null) entry.unsaved = true; else settingsUnsaved = true; }
                PlaybackDiagnostics.record("profile.failed", "Cannot save the application data", error);
                report("Cannot save your data on this device. Free some space and try again.", null); retryLater();
                return;
            }
        }
    }
    /** Runs on the library thread. Changes that came together are saved in one step. */
    private static void saveLibrary() {
        Entry entry; byte[] bytes; LibraryChange change; LibraryDatabase target;
        synchronized (lock) { if (entries == null || database == null || closed) return; entry = entries.get("library"); if (!entry.unsaved) return; entry.unsaved = false; bytes = entry.bytes; change = entry.change; entry.change = null; target = database; }
        try { saveFacts(saved(target, bytes, change)); report(null, ""); }
        catch (Exception error) {
            synchronized (lock) { entry.unsaved = true; entry.change = null; }
            PlaybackDiagnostics.record("profile.library.failed", "Cannot save the library", error);
            report(null, "Cannot save your data on this device. Free some space and try again."); retryLater();
        }
    }
    private static JSONObject saved(LibraryDatabase target, byte[] bytes, LibraryChange change) throws Exception {
        if (change != null) try {
            JSONObject result = target.call(new JSONObject().put("type", "save-change").put("change", change.records).put("settings", playerSettings()));
            return change.previous == null ? result : result.put("previous", change.previous);
        } catch (Exception failure) { PlaybackDiagnostics.record("library.change.failed", "The complete library is saved instead of the change", failure); }
        return target.call(new JSONObject().put("type", "save").put("store", new String(bytes, StandardCharsets.UTF_8)).put("settings", playerSettings()));
    }
    private static void saveFacts(JSONObject result) throws Exception {
        File folder; synchronized (lock) { folder = home; }
        for (String[] fact : new String[][] { { "state", "state/library.json" }, { "previous", "state/previous.json" } }) if (result.has(fact[0])) { String text = result.getString(fact[0]), digest = digest(text); if (!digest.equals(savedFacts.get(fact[0]))) { write(new File(folder, fact[1]), utf8(text)); savedFacts.put(fact[0], digest); } }
    }
    /**
     * Work with the tables, after all changes are saved. A result with a new `store` replaces the library in memory.
     * `changes`: the work can change the library, so other changes wait.
     */
    static JSONObject withLibrary(Context context, boolean changes, LibraryTask task) throws Exception {
        require(context); waitForLibrary();
        Future<JSONObject> work = libraryWorker.submit(() -> {
            if (changes) synchronized (lock) { exclusive = true; }
            try {
                saveLibrary();
                LibraryDatabase target; synchronized (lock) { if (entries.get("library").unsaved) throw new IOException("The library is not saved"); target = database; }
                JSONObject result = task.run(target, playerSettings());
                if (changes && !result.isNull("store")) { saveFacts(result); synchronized (lock) { Entry entry = entries.get("library"); entry.bytes = utf8(result.getString("store")); entry.version = ++versions; useLibrary(); } }
                return result;
            } finally { if (changes) synchronized (lock) { exclusive = false; lock.notifyAll(); } }
        });
        return result(work);
    }

    private static void retryLater() {
        synchronized (lock) { if (retryPlanned) return; retryPlanned = true; }
        timer.schedule(() -> { synchronized (lock) { retryPlanned = false; } flushSoon(); libraryWorker.execute(ProfileData::saveLibrary); }, retrySeconds, TimeUnit.SECONDS);
    }
    private static void report(String stores, String library) {
        FailureListener target; String message;
        synchronized (lock) { String before = failure(); if (stores != null) storeFailure = stores; if (library != null) libraryFailure = library; message = failure(); if (message.equals(before)) return; target = listener; }
        if (target != null) target.changed(message);
    }
    static String failure() { synchronized (lock) { return libraryFailure.isEmpty() ? storeFailure : libraryFailure; } }
    static void listen(FailureListener next) { synchronized (lock) { listener = next; } }
    /** A new Activity can start before the old one ends, so the old one removes only its own listener. */
    static void unlisten(FailureListener old) { synchronized (lock) { if (listener == old) listener = null; } }
    /** Saves now and reports why a change is still waiting. */
    static void save() throws Exception {
        writer.submit(ProfileData::flush).get(); libraryWorker.submit(ProfileData::saveLibrary).get();
        synchronized (lock) { if (entries != null) { boolean waiting = settingsUnsaved; for (Entry entry : entries.values()) waiting |= entry.unsaved; if (waiting) throw new Exception(failure()); } }
    }

    /** Tests start with the state of a new process. */
    static void forget() throws Exception {
        Future<?> work; synchronized (lock) { work = opening; }
        if (work != null) try { work.get(); } catch (ExecutionException ignored) { /* The test checks this failure itself. */ }
        writer.submit(() -> { }).get(); libraryWorker.submit(() -> { if (database != null && !closed) database.close(); }).get();
        synchronized (lock) { entries = null; home = null; database = null; opening = null; closed = false; settingsUnsaved = false; storeFailure = ""; libraryFailure = ""; }
    }
}

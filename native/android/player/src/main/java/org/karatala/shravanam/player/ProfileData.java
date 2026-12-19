package org.karatala.shravanam.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.AtomicFile;
import com.getcapacitor.JSObject;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Owns the library documents and the player state in the app data folder. Every change is written to the folder at once
 * with the verified write of ProfileStorage, which keeps the previous full copies. Memory holds the open values, because a
 * folder of a cloud application is too slow for each read. There is no private working copy: only changes that the folder
 * did not accept are kept privately until a retry succeeds, and the person sees the error.
 * Website sign-ins, scripts, downloaded media, local file access and passwords are never written to the folder.
 */
final class ProfileData {
    interface Folder {
        byte[] read(String path) throws Exception;
        void write(String path, byte[] bytes) throws Exception;
    }
    interface FailureListener { void changed(String message); }
    private static final class Entry {
        /** Text of a document, or null when it does not exist. */
        byte[] bytes;
        /** Values of a player store, or null for a document. */
        Map<String, Object> values;
        long version;
        boolean unsaved;
    }
    static final List<String> documents = Arrays.asList("library", "webdav", "backup", "schedule");
    static final List<String> stores = Arrays.asList("shravanam.playback", "shravanam.listening", "shravanam.queue", "shravanam.sleep", "shravanam-interface", "video-captions", "site-configs");
    private static final String devicePath = "device.json";
    private static final int retrySeconds = 60;
    private static final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private static final Object lock = new Object();
    private static Map<String, Entry> entries;
    private static Folder folder;
    private static String key = "";
    private static String owner = "";
    private static long versions;
    private static boolean frozen;
    private static boolean staged;
    private static boolean retireLegacy;
    private static boolean retryPlanned;
    private static long unavailableUntil;
    private static String failure = "";
    private static FailureListener listener;

    static String path(String name) { return stores.contains(name) ? "player/" + name.replaceFirst("^shravanam[.-]", "") + ".json" : name + ".json"; }
    /** These values have file access that Android gives to one installation only. */
    static boolean local(String store, String name) { return store.equals("shravanam.playback") && name.equals("recent"); }
    private static String hash(byte[] bytes) throws Exception {
        StringBuilder text = new StringBuilder();
        for (byte value : MessageDigest.getInstance("SHA-256").digest(bytes)) text.append(Character.forDigit((value >>> 4) & 15, 16)).append(Character.forDigit(value & 15, 16));
        return text.toString();
    }
    private static byte[] utf8(Object value) { return value.toString().getBytes(StandardCharsets.UTF_8); }

    // Player stores as text.
    private static JSONObject encode(String store, Map<String, ?> source) throws Exception {
        JSONObject values = new JSONObject();
        for (Map.Entry<String, ?> entry : new TreeMap<>(source).entrySet()) {
            Object value = entry.getValue();
            String type = value instanceof String ? "string" : value instanceof Long ? "long" : value instanceof Integer ? "int" : value instanceof Float ? "float" : value instanceof Boolean ? "boolean" : null;
            if (type != null && !local(store, entry.getKey())) values.put(entry.getKey(), new JSONObject().put("type", type).put("value", value.toString()));
        }
        return values;
    }
    private static byte[] encoded(String store, Map<String, ?> source) throws Exception { return utf8(new JSONObject().put("version", 1).put("values", encode(store, source))); }
    private static Map<String, Object> decode(JSONObject values) throws Exception {
        Map<String, Object> result = new HashMap<>();
        for (Iterator<String> keys = values.keys(); keys.hasNext();) {
            String name = keys.next(), value = values.getJSONObject(name).getString("value");
            switch (values.getJSONObject(name).getString("type")) {
                case "string": result.put(name, value); break;
                case "long": result.put(name, Long.parseLong(value)); break;
                case "int": result.put(name, Integer.parseInt(value)); break;
                case "float": result.put(name, Float.parseFloat(value)); break;
                case "boolean": result.put(name, Boolean.parseBoolean(value)); break;
                default: throw new Exception("Unknown value type");
            }
        }
        return result;
    }

    // Data from before the app data folder. It is only read, to move it into the first chosen folder.
    private static File legacyFile(Context context, String name) { return new File(context.getNoBackupFilesDir(), "portable-" + name); }
    private static byte[] legacyDocument(Context context, String name) throws Exception {
        AtomicFile file = new AtomicFile(legacyFile(context, name));
        try (DataInputStream input = new DataInputStream(file.openRead())) {
            input.readLong();
            return LibraryPlugin.readBounded(input, LibraryPlugin.MAX_STORE);
        } catch (FileNotFoundException missing) { if (file.getBaseFile().exists()) throw missing; return null; }
    }
    private static Map<String, ?> legacyStore(Context context, String store) { return context.getSharedPreferences(store, Context.MODE_PRIVATE).getAll(); }
    private static File copyState(Context context) { return new File(context.getNoBackupFilesDir(), "profile-copy.json"); }
    /** The first version of the data folder worked with private data. Its private data is newer than the folder. */
    private static boolean privateDataIsCurrent(Context context, String opened) {
        try { return opened.equals(new JSONObject(new String(new AtomicFile(copyState(context)).readFully(), StandardCharsets.UTF_8)).optString("key")) && legacyDocument(context, "library") != null; }
        catch (Exception missing) { return false; }
    }
    private static void retire(Context context) {
        List<File> files = new ArrayList<>();
        for (String name : documents) files.add(legacyFile(context, name));
        files.add(copyState(context));
        for (File file : files) if (file.exists() && !file.renameTo(new File(file.getPath() + ".old"))) android.util.Log.w("Shravanam", "Cannot rename old private data");
    }
    /** Before the first choice: existing data becomes the content of the new folder. */
    static void stage(Context context) throws Exception {
        if (ProfileStorage.configured(context) || legacyDocument(context, "library") == null) return;
        File target = new File(context.getFilesDir(), "Shravanam");
        if (!target.isDirectory() && !target.mkdirs()) throw new Exception("Cannot prepare your data for the new folder. Free some space on this device and try again.");
        ProfileStorage profile = ProfileStorage.internal(context);
        for (String name : documents) { byte[] bytes = legacyDocument(context, name); if (bytes != null) profile.write(path(name), bytes); }
        for (String store : stores) if (!legacyStore(context, store).isEmpty()) profile.write(path(store), encoded(store, legacyStore(context, store)));
        profile.write(devicePath, utf8(new JSONObject().put("version", 1).put("device", ProfileStorage.deviceKey(context))));
        synchronized (lock) { staged = true; }
    }

    // Changes that the folder did not accept yet.
    private static File unsavedFile(Context context, String profileId, String path) throws Exception {
        return new File(context.getNoBackupFilesDir(), "profile-unsaved/" + hash(utf8(profileId)).substring(0, 32) + "/" + path.replace('/', '_'));
    }
    private static byte[] unsaved(Context context, String profileId, String path) throws Exception {
        AtomicFile file = new AtomicFile(unsavedFile(context, profileId, path));
        try { return file.readFully(); }
        catch (FileNotFoundException missing) { if (file.getBaseFile().exists()) throw missing; return null; }
    }
    private static void keepUnsaved(Context context, String profileId, String path, byte[] bytes) throws Exception {
        File target = unsavedFile(context, profileId, path), parent = target.getParentFile();
        if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("Cannot keep unsaved changes");
        AtomicFile file = new AtomicFile(target);
        FileOutputStream output = file.startWrite();
        try { output.write(bytes); file.finishWrite(output); }
        catch (Exception error) { file.failWrite(output); throw error; }
    }

    private static Exception unreadableLibrary(Exception cause) { return new Exception("Cannot read library.json in the data folder. Wait until your cloud application finishes downloading, or rename the newest library.json.shravanam-old file to library.json.", cause); }
    private static JSONObject parsed(byte[] bytes) throws Exception { return new JSONObject(new String(bytes, StandardCharsets.UTF_8)); }

    /** Reads a profile into memory. Nothing changes when a file cannot be read. */
    static synchronized void attach(Context context, Folder next, String nextKey, String nextOwner) throws Exception {
        boolean transferred, sameProfile;
        synchronized (lock) {
            if (entries != null && nextKey.equals(key) && !frozen) { folder = next; flushSoon(context); return; }
            transferred = entries != null && frozen;
            sameProfile = entries != null && !frozen && nextOwner.equals(owner);
            if (sameProfile) {
                // The person selected the same data again after its access was lost. The open values are the newest.
                folder = next; key = nextKey;
                for (Entry entry : entries.values()) if (entry.values != null || entry.bytes != null) entry.unsaved = true;
                flushSoon(context);
                return;
            }
            if (!transferred && !staged && PlaybackService.instance != null) throw new Exception("Close Shravanam, open it again and select the same folder to restore your saved data.");
        }
        boolean legacy = privateDataIsCurrent(context, nextKey);
        Map<String, Entry> loaded = new HashMap<>();
        byte[] savedDevice = next.read(devicePath);
        String device = savedDevice == null ? "" : parsed(savedDevice).optString("device");
        JSONObject oldState = null;
        for (String name : documents) {
            Entry entry = new Entry();
            entry.bytes = unsaved(context, nextOwner, path(name));
            if (entry.bytes == null && legacy) entry.bytes = legacyDocument(context, name);
            entry.unsaved = entry.bytes != null;
            if (entry.bytes == null) entry.bytes = next.read(path(name));
            loaded.put(name, entry);
        }
        for (String store : stores) {
            Entry entry = new Entry();
            byte[] bytes = unsaved(context, nextOwner, path(store));
            entry.unsaved = bytes != null;
            if (bytes == null && legacy) { bytes = encoded(store, legacyStore(context, store)); entry.unsaved = true; }
            if (bytes == null) bytes = next.read(path(store));
            try {
                if (bytes != null) entry.values = decode(parsed(bytes).getJSONObject("values"));
                else {
                    // The first version of the data folder had all stores in one file.
                    if (oldState == null) { byte[] old = next.read("state.json"); oldState = old == null ? new JSONObject() : parsed(old); if (device.isEmpty()) device = oldState.optString("device"); }
                    JSONObject values = oldState.optJSONObject("stores") == null ? null : oldState.getJSONObject("stores").optJSONObject(store);
                    entry.values = values == null ? new HashMap<>() : decode(values);
                    entry.unsaved = values != null;
                }
            } catch (org.json.JSONException | NumberFormatException damaged) { throw new Exception("Cannot read the saved player data. In the data folder rename the player folder to player-damaged, then select the folder again.", damaged); }
            loaded.put(store, entry);
        }
        Entry library = loaded.get("library");
        if (library.bytes != null) {
            JSONObject records;
            try {
                records = parsed(library.bytes);
                if (!records.getString("deviceId").matches("d[a-f0-9]{32}")) throw new Exception("Unknown library");
                records.getJSONObject("library").getJSONArray("records");
            } catch (Exception damaged) { throw unreadableLibrary(damaged); }
            if (!device.isEmpty() && !device.equals(ProfileStorage.deviceKey(context))) {
                // Two devices must not publish changes under one name, so data from another device gets a new name here.
                byte[] id = new byte[16];
                new SecureRandom().nextBytes(id);
                records.put("deviceId", "d" + hash(id).substring(0, 32)).remove("sync");
                library.bytes = utf8(records);
                library.unsaved = true;
            }
        }
        Entry current = new Entry();
        current.bytes = utf8(new JSONObject().put("version", 1).put("device", ProfileStorage.deviceKey(context)));
        current.unsaved = !Arrays.equals(current.bytes, savedDevice);
        loaded.put("device", current);
        synchronized (lock) {
            // The caller stopped waiting and continued without data, so late data must not appear under it.
            if (Thread.currentThread().isInterrupted()) throw new InterruptedException("The data folder answered too late");
            // Move and Merge keep player changes that came while the files were copied.
            if (transferred) for (String store : stores) if (entries.get(store).unsaved) loaded.put(store, entries.get(store));
            for (Entry entry : loaded.values()) entry.version = entry.bytes == null && entry.values == null ? 0 : ++versions;
            entries = loaded; folder = next; key = nextKey; owner = nextOwner;
            retireLegacy = legacy || staged;
            frozen = false; staged = false;
            flushSoon(context);
        }
    }
    static String key(ProfileStorage profile) { return profile.isInternal() ? "internal" : profile.root.toString(); }
    static void open(Context context, ProfileStorage profile) throws Exception {
        String opened = key(profile);
        Context application = context.getApplicationContext();
        attach(application, new Folder() {
            // Each operation checks the folder access again.
            private ProfileStorage current() throws Exception {
                ProfileStorage now = ProfileStorage.current(application);
                if (!key(now).equals(opened)) throw new Exception("The profile folder changed or its transfer is incomplete. Select the original profile folder again.");
                return now;
            }
            @Override public byte[] read(String path) throws Exception { return this.current().read(path); }
            @Override public void write(String path, byte[] bytes) throws Exception { this.current().write(path, bytes); }
        }, opened, ProfileStorage.preferences(context).getString("profile-id", ""));
        shareExchangeFolder(application, profile);
    }
    private static boolean loaded() { synchronized (lock) { return entries != null; } }
    private static void require(Context context) throws Exception { if (!loaded()) open(context, ProfileStorage.current(context)); }
    /** For work without the interface. The wait is limited, because Android stops a service or receiver that blocks too long. */
    static boolean ready(Context context) {
        if (loaded()) return true;
        // One slow or missing folder must not stop the caller again for each value.
        synchronized (lock) { if (android.os.SystemClock.elapsedRealtime() < unavailableUntil) return false; }
        if (!ProfileStorage.configured(context)) return false;
        Future<?> opening = ProfileStorage.readers.submit(() -> { require(context); return null; });
        try { opening.get(6, TimeUnit.SECONDS); return true; }
        catch (Exception error) { opening.cancel(true); synchronized (lock) { unavailableUntil = android.os.SystemClock.elapsedRealtime() + 30000; } PlaybackDiagnostics.record("folder.profile.unavailable", "Cannot open the data folder", error); return false; }
    }

    // Documents.
    static JSObject read(Context context, String name) throws Exception {
        if (!ProfileStorage.configured(context)) { byte[] old = legacyDocument(context, name); return new JSObject().put("version", old == null ? 0 : 1).put("data", old == null ? JSONObject.NULL : new String(old, StandardCharsets.UTF_8)); }
        require(context);
        synchronized (lock) {
            Entry entry = entries.get(name);
            return new JSObject().put("version", entry.version).put("data", entry.bytes == null ? JSONObject.NULL : new String(entry.bytes, StandardCharsets.UTF_8));
        }
    }
    static long version(Context context, String name) throws Exception {
        if (!ProfileStorage.configured(context)) return legacyDocument(context, name) == null ? 0 : 1;
        require(context);
        synchronized (lock) { return entries.get(name).version; }
    }
    static long write(Context context, String name, long expected, byte[] bytes) throws Exception {
        if (!ProfileStorage.configured(context)) throw new IllegalStateException("Choose the data folder first");
        require(context);
        synchronized (lock) {
            if (frozen) throw new IllegalStateException("Data folder transfer is running");
            Entry entry = entries.get(name);
            if (entry.version != expected) throw new IllegalStateException("Library changed");
            entry.bytes = bytes; entry.version = ++versions; entry.unsaved = true;
            flushSoon(context);
            return entry.version;
        }
    }

    // Player stores. ProfilePreferences gives them the usual Android preferences interface.
    /** A change replaces the map and never edits it, so a reader needs no copy. */
    static Map<String, Object> values(String store) { synchronized (lock) { return entries == null ? java.util.Collections.emptyMap() : java.util.Collections.unmodifiableMap(entries.get(store).values); } }
    static boolean edit(Context context, String store, boolean clear, Map<String, Object> changes) {
        synchronized (lock) {
            if (entries == null) return false;
            Entry entry = entries.get(store);
            Map<String, Object> next = clear ? new HashMap<>() : new HashMap<>(entry.values);
            for (Map.Entry<String, Object> change : changes.entrySet()) if (change.getValue() == null) next.remove(change.getKey()); else next.put(change.getKey(), change.getValue());
            if (next.equals(entry.values)) return true;
            entry.values = next; entry.unsaved = true;
            flushSoon(context);
            return true;
        }
    }

    // Writing. One thread writes, so a newer value is never replaced by an older one.
    private static void flushSoon(Context context) { Context application = context.getApplicationContext(); ProfileStorage.writer.execute(() -> flush(application, false)); }
    /** Runs the action after the changes up to now were written or kept for a retry. */
    static void afterWrite(Runnable action) { ProfileStorage.writer.execute(action); }
    private static void flush(Context context, boolean transfer) {
        for (;;) {
            Entry entry = null;
            String name = null, target;
            Folder destination;
            byte[] bytes;
            boolean finished;
            synchronized (lock) {
                if (entries == null || frozen && !transfer) return;
                for (Map.Entry<String, Entry> item : entries.entrySet()) if (item.getValue().unsaved) { name = item.getKey(); entry = item.getValue(); break; }
                finished = entry == null;
                destination = folder; target = owner;
                if (finished) {
                    if (retireLegacy) { retire(context); retireLegacy = false; }
                    bytes = null;
                } else {
                    entry.unsaved = false;
                    try { bytes = entry.values == null ? entry.bytes : encoded(name, entry.values); }
                    catch (Exception impossible) { throw new IllegalStateException(impossible); }
                }
            }
            if (finished) { report(""); return; }
            try {
                destination.write(path(name), bytes);
                File kept = unsavedFile(context, target, path(name));
                if (kept.exists() && !kept.delete()) throw new IOException("Cannot clear a saved change");
            } catch (Exception error) {
                synchronized (lock) { entry.unsaved = true; }
                PlaybackDiagnostics.record("folder.profile.failed", "Cannot write app data to the data folder", error);
                keepAll(context, target);
                report(error.getMessage() == null ? "Cannot write to the data folder." : error.getMessage());
                retryLater(context);
                return;
            }
        }
    }
    private static void keepAll(Context context, String profileId) {
        Map<String, byte[]> waiting = new HashMap<>();
        synchronized (lock) {
            if (!profileId.equals(owner)) return;
            try { for (Map.Entry<String, Entry> item : entries.entrySet()) if (item.getValue().unsaved) waiting.put(path(item.getKey()), item.getValue().values == null ? item.getValue().bytes : encoded(item.getKey(), item.getValue().values)); }
            catch (Exception impossible) { throw new IllegalStateException(impossible); }
        }
        for (Map.Entry<String, byte[]> item : waiting.entrySet()) {
            try { keepUnsaved(context, profileId, item.getKey(), item.getValue()); }
            catch (Exception error) { PlaybackDiagnostics.record("folder.profile.keep.failed", "Cannot keep unsaved changes on this device", error); }
        }
    }
    private static void retryLater(Context context) {
        synchronized (lock) { if (retryPlanned) return; retryPlanned = true; }
        timer.schedule(() -> { synchronized (lock) { retryPlanned = false; } flushSoon(context); }, retrySeconds, TimeUnit.SECONDS);
    }
    private static void report(String message) {
        FailureListener target;
        synchronized (lock) { if (message.equals(failure)) return; failure = message; target = listener; }
        if (target != null) target.changed(message);
    }
    static String failure() { synchronized (lock) { return failure; } }
    static void listen(FailureListener next) { synchronized (lock) { listener = next; } }
    /** A new Activity can start before the old one ends, so the old one removes only its own listener. */
    static void unlisten(FailureListener old) { synchronized (lock) { if (listener == old) listener = null; } }
    /** Writes now and reports why a change is still waiting. */
    static void save(Context context, boolean transfer) throws Exception {
        Context application = context.getApplicationContext();
        ProfileStorage.writer.submit(() -> flush(application, transfer)).get();
        synchronized (lock) {
            if (entries != null) for (Entry entry : entries.values()) if (entry.unsaved) throw new Exception(failure.isEmpty() ? "Cannot write to the data folder." : failure);
        }
    }

    /** Before Move, Merge or Back up: write everything and refuse library changes until the transfer ends. */
    static void freeze(Context context) throws Exception {
        if (PlaybackService.instance != null && PlaybackService.instance.playing()) throw new Exception("Pause playback before you change the data folder.");
        synchronized (lock) { frozen = true; }
        try { save(context, true); }
        catch (Exception error) { synchronized (lock) { frozen = false; } throw error; }
    }
    static void transferEnded(Context context) {
        // After a finished Move or Merge the page opens the new folder. Until then no change may reach only the old one.
        if (ProfileStorage.preferences(context).contains("next-tree")) return;
        synchronized (lock) { frozen = false; }
        flushSoon(context);
    }

    /** The device exchange uses the same folder, unless the person chose a different one for it. */
    private static void shareExchangeFolder(Context context, ProfileStorage profile) throws Exception {
        SharedPreferences exchange = context.getSharedPreferences("shravanam.folder", Context.MODE_PRIVATE);
        if (key(profile).equals(exchange.getString("profile", ""))) return;
        SharedPreferences.Editor edit = exchange.edit().putBoolean("prompted", true).putString("profile", key(profile));
        String tree = profile.isInternal() ? null : ProfileStorage.preferences(context).getString("tree", null), current = exchange.getString("tree", "");
        if (tree != null && !tree.equals(current) && (current.isEmpty() || current.equals(exchange.getString("adopted", "")) || !granted(context, current))) {
            BackgroundTransfers.get(context).folderChanged();
            edit.putString("tree", tree).putString("adopted", tree).putString("label", ProfileStorage.external(context, Uri.parse(tree)).name());
        }
        synchronized (FolderAccess.lock) { if (!edit.commit()) throw new Exception("Cannot remember the selected folder. Free some space and try again."); }
    }
    private static boolean granted(Context context, String tree) {
        for (android.content.UriPermission permission : context.getContentResolver().getPersistedUriPermissions()) if (permission.getUri().toString().equals(tree) && permission.isReadPermission() && permission.isWritePermission()) return true;
        return false;
    }
    /** The data folder needs its write access even when the device exchange stops using the same folder. */
    static boolean uses(Context context, Uri tree) { return tree.toString().equals(ProfileStorage.preferences(context).getString("tree", "")); }

    /** Tests start with the state of a new process. */
    static void forget() { synchronized (lock) { entries = null; folder = null; key = ""; owner = ""; frozen = false; staged = false; retireLegacy = false; unavailableUntil = 0; failure = ""; } }
}

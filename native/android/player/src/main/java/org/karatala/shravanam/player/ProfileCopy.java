package org.karatala.shravanam.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.SystemClock;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Keeps the library, positions and player settings in the chosen data folder, so they stay when the app is removed.
 * The app works with its private copy and then writes the changes to the folder: playback must continue without a network,
 * and a cloud folder is too slow for each change. An empty app, for example after a new installation, reads the folder.
 * Website sign-ins, scripts, downloaded media, local file access and passwords are not written there.
 */
final class ProfileCopy {
    interface Folder {
        byte[] read(String path) throws Exception;
        void write(String path, byte[] bytes) throws Exception;
    }
    private static final String[] documents = { "webdav", "backup", "schedule", "library" };
    private static final String[] stores = { "shravanam.playback", "shravanam.listening", "shravanam.queue", "shravanam.sleep", "shravanam-interface", "video-captions", "site-configs" };
    private static final String playerState = "state.json";
    private static final int retrySeconds = 300;
    private static final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private static final Object timerLock = new Object();
    private static ScheduledFuture<?> scheduled;
    private static long scheduledAt;
    private static volatile boolean frozen;
    private static volatile String failure = "";

    private static AtomicFile stateFile(Context context) { return new AtomicFile(new File(context.getNoBackupFilesDir(), "profile-copy.json")); }
    static JSONObject state(Context context) throws Exception {
        AtomicFile file = stateFile(context);
        try { return new JSONObject(new String(file.readFully(), StandardCharsets.UTF_8)); }
        catch (FileNotFoundException missing) { if (file.getBaseFile().exists()) throw missing; return new JSONObject(); }
    }
    private static void saveState(Context context, JSONObject state) throws Exception {
        AtomicFile file = stateFile(context);
        FileOutputStream output = file.startWrite();
        try { output.write(state.toString().getBytes(StandardCharsets.UTF_8)); file.finishWrite(output); }
        catch (Exception error) { file.failWrite(output); throw error; }
    }
    private static String hash(byte[] bytes) throws Exception {
        StringBuilder text = new StringBuilder();
        for (byte value : MessageDigest.getInstance("SHA-256").digest(bytes)) text.append(Character.forDigit((value >>> 4) & 15, 16)).append(Character.forDigit(value & 15, 16));
        return text.toString();
    }
    private static byte[] document(Context context, String name) throws Exception {
        Object data = LibraryPlugin.readDocument(context, name).get("data");
        return data == JSONObject.NULL ? null : data.toString().getBytes(StandardCharsets.UTF_8);
    }
    static boolean hasLibrary(Context context) throws Exception { return LibraryPlugin.documentVersion(context, "library") > 0; }

    private static byte[] playerState(Context context) throws Exception {
        JSONObject result = new JSONObject();
        for (String store : stores) {
            JSONObject values = new JSONObject();
            for (Map.Entry<String, ?> entry : new TreeMap<>(context.getSharedPreferences(store, Context.MODE_PRIVATE).getAll()).entrySet()) {
                // These entries have file access that Android gives to one installation only.
                if (store.equals("shravanam.playback") && entry.getKey().equals("recent")) continue;
                Object value = entry.getValue();
                String type = value instanceof String ? "string" : value instanceof Long ? "long" : value instanceof Integer ? "int" : value instanceof Float ? "float" : value instanceof Boolean ? "boolean" : null;
                if (type != null) values.put(entry.getKey(), new JSONObject().put("type", type).put("value", value.toString()));
            }
            if (values.length() > 0) result.put(store, values);
        }
        return new JSONObject().put("version", 1).put("device", ProfileStorage.deviceKey(context)).put("stores", result).toString().getBytes(StandardCharsets.UTF_8);
    }
    private static void restorePlayerState(Context context, JSONObject saved) throws Exception {
        JSONObject values = saved.getJSONObject("stores");
        for (String store : stores) {
            JSONObject entries = values.optJSONObject(store);
            if (entries == null) continue;
            SharedPreferences.Editor edit = context.getSharedPreferences(store, Context.MODE_PRIVATE).edit();
            for (java.util.Iterator<String> keys = entries.keys(); keys.hasNext();) {
                String key = keys.next(), value = entries.getJSONObject(key).getString("value");
                switch (entries.getJSONObject(key).getString("type")) {
                    case "string": edit.putString(key, value); break;
                    case "long": edit.putLong(key, Long.parseLong(value)); break;
                    case "int": edit.putInt(key, Integer.parseInt(value)); break;
                    case "float": edit.putFloat(key, Float.parseFloat(value)); break;
                    case "boolean": edit.putBoolean(key, Boolean.parseBoolean(value)); break;
                    default: throw new Exception("Unknown value type");
                }
            }
            if (!edit.commit()) throw new Exception("Cannot restore the saved positions. Free some space on this device and try again.");
        }
    }

    private static void writeAll(Context context, Folder folder, JSONObject state) throws Exception {
        JSONObject written = state.optJSONObject("written");
        if (written == null) state.put("written", written = new JSONObject());
        for (int idx = 0; idx <= documents.length; idx++) {
            boolean player = idx == documents.length;
            String path = player ? playerState : documents[idx] + ".json";
            byte[] bytes = player ? playerState(context) : document(context, documents[idx]);
            // A file that this device does not have never replaces a saved one.
            if (bytes == null || hash(bytes).equals(written.optString(path))) continue;
            folder.write(path, bytes);
            written.put(path, hash(bytes));
            saveState(context, state);
        }
    }
    private static void restoreAll(Context context, Folder folder, byte[] library) throws Exception {
        if (PlaybackService.instance != null) throw new Exception("Close Shravanam, open it again and select the same folder to restore your saved data.");
        JSONObject records;
        try {
            records = new JSONObject(new String(library, StandardCharsets.UTF_8));
            if (!records.getString("deviceId").matches("d[a-f0-9]{32}")) throw new Exception("Unknown library");
            records.getJSONObject("library").getJSONArray("records");
        } catch (Exception damaged) { throw unreadable(damaged); }
        byte[] saved = folder.read(playerState);
        if (saved != null) {
            JSONObject player;
            try { player = new JSONObject(new String(saved, StandardCharsets.UTF_8)); player.getJSONObject("stores"); }
            catch (Exception damaged) { throw new Exception("Cannot read the saved positions. In the data folder rename state.json to state-damaged.json, then select the folder again.", damaged); }
            restorePlayerState(context, player);
            if (!ProfileStorage.deviceKey(context).equals(player.optString("device"))) {
                // Two devices must not publish changes under one name, so data from another device gets a new name here.
                byte[] id = new byte[16];
                new SecureRandom().nextBytes(id);
                records.put("deviceId", "d" + hash(id).substring(0, 32)).remove("sync");
                library = records.toString().getBytes(StandardCharsets.UTF_8);
            }
        }
        // The library is last. Until it is here, the next start repeats the whole restore.
        for (String name : documents) {
            byte[] bytes = name.equals("library") ? library : folder.read(name + ".json");
            if (bytes != null) replace(context, name, bytes);
        }
    }
    private static Exception unreadable(Exception cause) { return new Exception("Cannot read library.json in the data folder. Wait until your cloud application finishes downloading, or rename the newest library.json.shravanam-old file to library.json.", cause); }
    private static void replace(Context context, String name, byte[] bytes) throws Exception {
        LibraryPlugin.replaceDocument(context, name, new String(bytes, StandardCharsets.UTF_8));
    }

    /** Connects the private copy with a folder that was opened. selected means that the person chose it in the folder window now. */
    static synchronized void attach(Context context, Folder folder, String key, String id, boolean selected) throws Exception {
        JSONObject state = state(context);
        boolean known = state.has("key"), sameFolder = key.equals(state.optString("key"));
        if (folder != null) {
            byte[] library = sameFolder ? null : folder.read("library.json");
            if (library != null && !hasLibrary(context)) restoreAll(context, folder, library);
            else if (library != null && known && !(selected && id.equals(state.optString("id"))) && !hash(library).equals(writtenLibrary(state))) {
                // Merge made this library from the private one and another folder. Move makes an equal copy, which needs no change.
                try { new JSONObject(new String(library, StandardCharsets.UTF_8)).getJSONObject("library"); }
                catch (Exception damaged) { throw unreadable(damaged); }
                replace(context, "library", library);
            }
        }
        state.put("key", key).put("id", id).put("written", new JSONObject());
        saveState(context, state);
        frozen = false;
    }
    private static String writtenLibrary(JSONObject state) {
        JSONObject written = state.optJSONObject("written");
        return written == null ? "" : written.optString("library.json");
    }

    static String key(ProfileStorage profile) { return profile.isInternal() ? "internal" : profile.root.toString(); }
    static Folder folder(ProfileStorage profile) {
        return new Folder() {
            @Override public byte[] read(String path) throws Exception { return profile.read(path); }
            @Override public void write(String path, byte[] bytes) throws Exception { profile.write(path, bytes); }
        };
    }
    static void open(Context context, ProfileStorage profile, boolean selected) throws Exception {
        boolean moved = !key(profile).equals(state(context).optString("key"));
        attach(context, profile.isInternal() ? null : folder(profile), key(profile), ProfileStorage.preferences(context).getString("profile-id", ""), selected);
        if (moved) shareExchangeFolder(context, profile);
        changed(context, 1);
    }
    /** The device exchange uses the same folder, unless the person chose a different one for it. */
    private static void shareExchangeFolder(Context context, ProfileStorage profile) throws Exception {
        SharedPreferences exchange = context.getSharedPreferences("shravanam.folder", Context.MODE_PRIVATE);
        SharedPreferences.Editor edit = exchange.edit().putBoolean("prompted", true);
        String tree = profile.isInternal() ? null : ProfileStorage.preferences(context).getString("tree", null), current = exchange.getString("tree", "");
        JSONObject state = state(context);
        boolean share = tree != null && !tree.equals(current) && (current.isEmpty() || current.equals(state.optString("exchange")) || !granted(context, current));
        if (share) {
            BackgroundTransfers.get(context).folderChanged();
            edit.putString("tree", tree).putString("label", ProfileStorage.external(context, Uri.parse(tree)).name());
        }
        synchronized (FolderAccess.lock) { if (!edit.commit()) throw new Exception("Cannot remember the selected folder. Free some space and try again."); }
        if (share) saveState(context, state.put("exchange", tree));
    }
    private static boolean granted(Context context, String tree) {
        for (android.content.UriPermission permission : context.getContentResolver().getPersistedUriPermissions()) if (permission.getUri().toString().equals(tree) && permission.isReadPermission() && permission.isWritePermission()) return true;
        return false;
    }
    /** The data folder needs its write access even when the device exchange stops using the same folder. */
    static boolean uses(Context context, Uri tree) { return tree.toString().equals(ProfileStorage.preferences(context).getString("tree", "")); }

    /** True when the private copy belongs to the saved folder, so the app can work while the folder is not available. */
    static boolean belongsToSavedFolder(Context context) throws Exception {
        SharedPreferences saved = ProfileStorage.preferences(context);
        String tree = saved.getString("tree", null);
        if (tree == null || saved.getBoolean("internal", false) || !hasLibrary(context)) return false;
        Uri location = Uri.parse(tree);
        Uri root = android.provider.DocumentsContract.buildDocumentUriUsingTree(location, saved.getString("root-id", android.provider.DocumentsContract.getTreeDocumentId(location)));
        return root.toString().equals(state(context).optString("key"));
    }

    /** Before the first choice: existing data becomes the content of the new folder. */
    static void stage(Context context) throws Exception {
        if (ProfileStorage.configured(context) || !hasLibrary(context)) return;
        File legacy = new File(context.getFilesDir(), "Shravanam");
        String[] files = legacy.list();
        if (files != null && files.length > 0) return;
        if (!legacy.isDirectory() && !legacy.mkdirs()) throw new Exception("Cannot prepare your data for the new folder. Free some space on this device and try again.");
        writeAll(context, folder(ProfileStorage.internal(context)), new JSONObject());
    }
    /** Before Move, Merge or Back up: write everything and refuse library changes until the transfer ends. */
    static synchronized void freeze(Context context) throws Exception {
        if (PlaybackService.instance != null && PlaybackService.instance.playing()) throw new Exception("Pause playback before you change the data folder.");
        frozen = true;
        try { writeAll(context, folder(ProfileStorage.current(context)), state(context)); }
        catch (Exception error) { frozen = false; throw error; }
    }
    static void transferEnded(Context context) {
        // After a finished Move or Merge the page opens the new folder. Until then no change may reach only the old one.
        if (!ProfileStorage.preferences(context).contains("next-tree")) frozen = false;
    }
    static void checkNotFrozen() { if (frozen) throw new IllegalStateException("Data folder transfer is running"); }

    static synchronized void save(Context context) throws Exception {
        JSONObject state = state(context);
        if (frozen || !state.has("key") || "internal".equals(state.getString("key"))) return;
        try {
            ProfileStorage profile = ProfileStorage.current(context);
            if (key(profile).equals(state.getString("key"))) writeAll(context, folder(profile), state);
            failure = "";
        } catch (Exception error) { failure = error.getMessage() == null ? "Cannot write to the data folder." : error.getMessage(); throw error; }
    }
    static String failure() { return failure; }
    /** Writes the changes to the folder after this time, or earlier when an earlier write is already planned. */
    static void changed(Context context, int seconds) {
        Context application = context.getApplicationContext();
        synchronized (timerLock) {
            long due = SystemClock.elapsedRealtime() + seconds * 1000L;
            if (scheduled != null && scheduledAt <= due) return;
            if (scheduled != null) scheduled.cancel(false);
            scheduledAt = due;
            scheduled = timer.schedule(() -> {
                synchronized (timerLock) { scheduled = null; }
                try { save(application); }
                catch (Exception error) {
                    PlaybackDiagnostics.record("folder.profile.failed", "Cannot write app data to the data folder", error);
                    changed(application, retrySeconds);
                }
            }, seconds, TimeUnit.SECONDS);
        }
    }
}

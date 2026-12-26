package org.karatala.shravanam.player;

import android.content.Context;
import android.content.UriPermission;
import android.provider.DocumentsContract;
import com.getcapacitor.JSObject;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Data folders of earlier versions in a folder that the person chose: any folder, with the data of this or another device or a copy under another name. They are only read. They replace a library that has recordings only after the person agrees in the application. */
final class EarlierProfile {
    private static final String ANSWERED = "earlier-answered";
    static final class Found implements ProfileData.Folder {
        private final ProfileStorage folder;
        private final String place, owner;
        /** Own: Android gives this device the same key. Another signature of the application also changes the key. */
        final boolean own, backup;
        Found(ProfileStorage folder, String place, String owner, boolean own, boolean backup) { this.folder = folder; this.place = place; this.owner = owner; this.own = own; this.backup = backup; }
        @Override public byte[] read(String path) throws Exception {
            byte[] bytes = this.folder.read(this.place.isEmpty() ? path : this.place + "/" + path);
            // Without this check a file that disappeared would replace the library with an empty one.
            if (bytes == null && path.equals("library.json")) throw new Exception("The earlier library is no longer in the folder");
            return bytes;
        }
    }
    private EarlierProfile() { }

    /** All earlier data in the folder itself and in the folders directly inside it. */
    static List<Found> find(Context context, ProfileStorage chosen) throws Exception {
        String key = ProfileStorage.deviceKey(context); List<Found> result = new ArrayList<>(); List<String> places = new ArrayList<>(); places.add("");
        for (ProfileStorage.Document entry : chosen.children(chosen.directory(new String[0], 0, false))) if (entry.directory) places.add(entry.name);
        for (String place : places) try {
            String prefix = place.isEmpty() ? "" : place + "/"; byte[] marker = chosen.read(prefix + "shravanam-profile.json");
            if (marker == null || !chosen.has(prefix + "library.json")) continue;
            JSONObject facts = new JSONObject(new String(marker, StandardCharsets.UTF_8));
            // The owner did not finish this copy, so it can be without a part of the data.
            if (facts.optBoolean("transfer")) { PlaybackDiagnostics.record("profile.earlier.incomplete", "An unfinished copy of the data was left out"); continue; }
            result.add(new Found(chosen, place, facts.optString("id"), key.equals(facts.optString("device")), facts.optBoolean("backup")));
        } catch (Exception failure) {
            // One unrelated folder without access must not stop the choice. The data folder itself must not disappear without a message.
            if (place.isEmpty() || place.startsWith("Shravanam")) throw failure;
            PlaybackDiagnostics.record("profile.earlier.skipped", "A folder inside the chosen folder cannot be read", failure);
        }
        return result;
    }
    /** The data that a new installation takes without a question: the only one in the folder, and of this device. */
    static Found certain(List<Found> found) { return found.size() == 1 && found.get(0).own && !found.get(0).backup ? found.get(0) : null; }
    /** Earlier data in folders that this device can still read, after the library came from the storage of the phone. Empty: there is none, or the person already answered. */
    static List<Found> remembered(Context context) throws Exception {
        List<Found> result = new ArrayList<>(); boolean unread = false;
        if (!ProfileStorage.preferences(context).getBoolean("internal", false) || LibraryExchange.choice(context).getBoolean(ANSWERED, false)) return result;
        for (UriPermission permission : context.getContentResolver().getPersistedUriPermissions()) if (permission.isReadPermission() && DocumentsContract.isTreeUri(permission.getUri())) try { result.addAll(find(context, ProfileStorage.external(context, permission.getUri()))); }
        catch (Exception failure) { unread = true; PlaybackDiagnostics.record("profile.earlier.unread", "Cannot look for an earlier library in a folder", failure); }
        // A folder that is not available now is read again at the next start.
        if (result.isEmpty() && !unread) answered(context);
        return result;
    }
    static void answered(Context context) { LibraryExchange.choice(context).edit().putBoolean(ANSWERED, true).commit(); }

    /** The facts of the library on the phone and of each found one, in the same order, for the choice of the person. */
    static JSObject question(Context context, List<Found> found) throws Exception {
        JSONArray there = new JSONArray(); Exception damaged = null;
        for (Found one : found) {
            JSObject facts = new JSObject().put("recordings", 0).put("changed", 0).put("readable", false);
            try { facts = ProfileData.summary(new String(ProfileData.earlier(context, one, one.owner, "library.json"), StandardCharsets.UTF_8)).put("readable", true); }
            catch (JSONException failure) { damaged = failure; }
            there.put(facts.put("folder", one.place.isEmpty() ? one.folder.name() : one.place).put("own", one.own));
        }
        boolean readable = false; for (int idx = 0; idx < there.length(); idx++) readable |= there.getJSONObject(idx).getBoolean("readable");
        if (!readable) throw new Exception("Cannot read the earlier library in this folder. If another application still copies the folder, wait until it finishes and try again. If you do not need this library, rename library.json there. / Не удалось прочитать прежнюю библиотеку в этой папке. Если другое приложение ещё копирует папку, дождитесь конца и повторите. Если эта библиотека не нужна, переименуйте там library.json.", damaged);
        return new JSObject().put("here", ProfileData.summary(current(context))).put("there", there);
    }
    private static String current(Context context) throws Exception { JSONObject document = LibraryPlugin.readDocument(context, "library"); return document.isNull("data") ? null : document.getString("data"); }
    /** For a new installation without a library of its own. The caller starts the application again. */
    static void takeFirst(Context context, Found found) throws Exception { ProfileData.adopt(context, found, found.owner, null); answered(context); }
    /** After the person agreed. The replaced data stays in `library.before-<time>`. Target: as in LibraryExchange.replace. The caller starts the application again. */
    static void take(Context context, Found found, LibraryExchange exchange, SharedFolder target) throws Exception { exchange.replace(found, found.owner, target); answered(context); }
    /** False: this installation has its own library, so only the person can replace it. */
    static boolean empty(Context context) throws Exception { return !ProfileData.values("sync").containsKey("DeviceName") && ProfileData.summary(current(context)).getInt("recordings") == 0; }
}

package org.karatala.shravanam.player;

import android.content.Context;
import android.net.Uri;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

/** The data folder of an earlier version, found in the folder that the person chose on a new installation. It is only read. */
final class EarlierProfile {
    private EarlierProfile() { }

    /** False: this installation has its own library, or the folder has no earlier data of this device. */
    static boolean take(Context context, Uri tree) throws Exception {
        if (!empty(context)) return false;
        ProfileStorage chosen = ProfileStorage.external(context, tree); String key = ProfileStorage.deviceKey(context), single = null; int count = 0;
        java.util.List<String> places = new java.util.ArrayList<>(); for (ProfileStorage.Document entry : chosen.children(chosen.directory(new String[0], 0, false))) if (entry.directory && entry.name.startsWith("Shravanam")) places.add(entry.name); places.add("");
        for (String place : places) {
            String prefix = place.isEmpty() ? "" : place + "/"; byte[] marker = chosen.read(prefix + "shravanam-profile.json");
            if (marker == null || chosen.read(prefix + "library.json") == null) continue;
            JSONObject facts = new JSONObject(new String(marker, StandardCharsets.UTF_8)); if (facts.optBoolean("backup")) continue;
            if (key.equals(facts.optString("device"))) { ProfileData.adopt(context, path -> chosen.read(prefix + path), facts.optString("id")); return true; }
            single = prefix; count++;
        }
        // Android gives this device another key when the application was signed in another way.
        if (count != 1) return false;
        String prefix = single; ProfileData.adopt(context, path -> chosen.read(prefix + path), ""); return true;
    }
    private static boolean empty(Context context) throws Exception {
        if (ProfileData.values("sync").containsKey("DeviceName")) return false;
        JSONObject document = LibraryPlugin.readDocument(context, "library"); if (document.isNull("data")) return true;
        JSONArray records = new JSONObject(document.getString("data")).getJSONObject("library").getJSONArray("records");
        for (int idx = 0; idx < records.length(); idx++) if ("media".equals(records.getJSONObject(idx).optString("kind"))) return false;
        return true;
    }
}

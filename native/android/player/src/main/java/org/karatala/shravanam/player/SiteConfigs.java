package org.karatala.shravanam.player;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONException;

/** Private storage for user site configs. Packaged TypeScript validates every config before use; this class only keeps the text. */
final class SiteConfigs {
    private static final String STORE = "site-configs", KEY = "configs";
    static final int MAX_BYTES = 64 * 64 * 1024;
    private SiteConfigs() {}

    static JSONArray load(Context context) {
        try {
            Object saved = context.getSharedPreferences(STORE, 0).getAll().get(KEY);
            return saved instanceof String ? new JSONArray((String) saved) : new JSONArray();
        } catch (JSONException | ClassCastException failure) {
            PlaybackDiagnostics.record("site.configs.failed", "Damaged site configs are ignored; built-in sites still work", failure);
            return new JSONArray();
        }
    }
    /** The id of one saved config text, or an empty string for damaged text. */
    static String id(String source) {
        try { return new org.json.JSONObject(source).optString("id"); }
        catch (JSONException failure) { return ""; }
    }
    static void save(Context context, JSONArray configs) {
        String text = configs.toString();
        if (text.length() > MAX_BYTES) throw new IllegalArgumentException("Site configs exceed their size limit");
        if (!context.getSharedPreferences(STORE, 0).edit().putString(KEY, text).commit()) throw new IllegalStateException("Cannot save site configs");
    }
}

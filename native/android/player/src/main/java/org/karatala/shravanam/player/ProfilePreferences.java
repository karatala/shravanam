package org.karatala.shravanam.player;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;

/**
 * Android preferences that live in the app data folder. Until the person chooses a folder, they are the usual private
 * preferences, and ProfileData moves them to the folder at the first choice. Values with local file access stay private.
 */
final class ProfilePreferences implements SharedPreferences {
    private final Context context;
    private final String store;
    private final SharedPreferences local;

    private ProfilePreferences(Context context, String store) {
        this.context = context.getApplicationContext() == null ? context : context.getApplicationContext();
        this.store = store;
        this.local = this.context.getSharedPreferences(store, Context.MODE_PRIVATE);
    }
    static SharedPreferences get(Context context, String store) {
        if (!ProfileData.stores.contains(store)) throw new IllegalArgumentException("Unknown player store");
        return new ProfilePreferences(context, store);
    }
    private boolean inFolder() { return ProfileStorage.configured(this.context); }
    private Object value(String key) {
        if (!this.inFolder() || ProfileData.local(this.store, key)) return this.local.getAll().get(key);
        ProfileData.ready(this.context);
        return ProfileData.values(this.store).get(key);
    }
    @Override public Map<String, ?> getAll() {
        if (!this.inFolder()) return this.local.getAll();
        ProfileData.ready(this.context);
        Map<String, Object> result = new HashMap<>(ProfileData.values(this.store));
        for (Map.Entry<String, ?> entry : this.local.getAll().entrySet()) if (ProfileData.local(this.store, entry.getKey())) result.put(entry.getKey(), entry.getValue());
        return result;
    }
    // A value of a wrong type throws ClassCastException, as in Android. Callers handle it.
    @Override public String getString(String key, String missing) { Object value = this.value(key); return value == null ? missing : (String) value; }
    @Override public int getInt(String key, int missing) { Object value = this.value(key); return value == null ? missing : (Integer) value; }
    @Override public long getLong(String key, long missing) { Object value = this.value(key); return value == null ? missing : (Long) value; }
    @Override public float getFloat(String key, float missing) { Object value = this.value(key); return value == null ? missing : (Float) value; }
    @Override public boolean getBoolean(String key, boolean missing) { Object value = this.value(key); return value == null ? missing : (Boolean) value; }
    @Override public boolean contains(String key) { return this.value(key) != null; }
    @Override public Set<String> getStringSet(String key, Set<String> missing) { throw new UnsupportedOperationException(); }
    @Override public void registerOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener listener) { throw new UnsupportedOperationException(); }
    @Override public void unregisterOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener listener) { throw new UnsupportedOperationException(); }
    @Override public Editor edit() { return new Changes(); }

    private final class Changes implements Editor {
        private final Map<String, Object> values = new HashMap<>();
        private boolean clear;
        private Editor put(String key, Object value) { this.values.put(key, value); return this; }
        @Override public Editor putString(String key, String value) { return this.put(key, value); }
        @Override public Editor putInt(String key, int value) { return this.put(key, value); }
        @Override public Editor putLong(String key, long value) { return this.put(key, value); }
        @Override public Editor putFloat(String key, float value) { return this.put(key, value); }
        @Override public Editor putBoolean(String key, boolean value) { return this.put(key, value); }
        @Override public Editor putStringSet(String key, Set<String> value) { throw new UnsupportedOperationException(); }
        @Override public Editor remove(String key) { return this.put(key, null); }
        @Override public Editor clear() { this.clear = true; return this; }
        private boolean save(boolean wait) {
            ProfilePreferences owner = ProfilePreferences.this;
            boolean folder = owner.inFolder(), privately = false;
            Editor edit = owner.local.edit();
            if (this.clear && !folder) { edit.clear(); privately = true; }
            Map<String, Object> shared = new HashMap<>();
            for (Map.Entry<String, Object> entry : this.values.entrySet()) {
                String key = entry.getKey();
                Object value = entry.getValue();
                if (folder && !ProfileData.local(owner.store, key)) { shared.put(key, value); continue; }
                privately = true;
                if (value == null) edit.remove(key);
                else if (value instanceof String) edit.putString(key, (String) value);
                else if (value instanceof Integer) edit.putInt(key, (Integer) value);
                else if (value instanceof Long) edit.putLong(key, (Long) value);
                else if (value instanceof Float) edit.putFloat(key, (Float) value);
                else edit.putBoolean(key, (Boolean) value);
            }
            boolean saved = true;
            if (privately) { if (wait) saved = edit.commit(); else edit.apply(); }
            // Writing to a folder can be slow, so it runs on the writer thread. A failure is shown and retried by ProfileData.
            if (folder && (this.clear || !shared.isEmpty())) saved &= ProfileData.ready(owner.context) && ProfileData.edit(owner.context, owner.store, this.clear, shared);
            return saved;
        }
        @Override public boolean commit() { return this.save(true); }
        @Override public void apply() { this.save(false); }
    }
}

package org.karatala.shravanam.player;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import org.json.JSONObject;

/**
 * Opens the private data of the application and keeps the settings of the interface. The base class is generated from @karatala/karatala-ts.
 * Its folder selection is only for an installation of an earlier version whose data is still in a folder without access.
 */
@CapacitorPlugin(name = "NativeProfile")
public final class ShravanamProfilePlugin extends NativeProfilePlugin {
    private final ProfileData.FailureListener failures = message -> this.notifyListeners("saveFailure", new JSObject().put("message", message));
    @Override public void load() { ProfileData.listen(this.failures); }
    @Override protected void handleOnDestroy() { ProfileData.unlisten(this.failures); super.handleOnDestroy(); }

    @Override protected void opened(ProfileStorage profile) throws Exception { ProfileData.open(this.getContext(), profile); }
    @Override protected JSObject status() throws Exception {
        if (!ProfileData.ready(this.getContext())) { if (ProfileStorage.configured(this.getContext())) super.status(); else ProfileData.open(this.getContext(), null); }
        return new JSObject().put("ready", true).put("configured", true).put("internal", true);
    }

    @PluginMethod public void saveState(PluginCall call) { call.resolve(new JSObject().put("failure", ProfileData.failure())); }
    @PluginMethod public void saveNow(PluginCall call) {
        this.getBridge().execute(() -> {
            try { ProfileData.save(); call.resolve(); }
            catch (Exception error) { call.reject(error.getMessage(), error); }
        });
    }
    /** Null values: this installation has no saved settings yet. */
    @PluginMethod public void readSettings(PluginCall call) {
        Map<String, Object> values = ProfileData.values(SettingsFile.INTERFACE);
        call.resolve(new JSObject().put("values", values.isEmpty() ? JSONObject.NULL : new JSONObject(values)));
    }
    @PluginMethod public void writeSettings(PluginCall call) {
        JSObject source = call.getObject("values", new JSObject()); Map<String, Object> values = new HashMap<>();
        for (Iterator<String> keys = source.keys(); keys.hasNext();) { String key = keys.next(); Object value = source.opt(key); if (!key.startsWith("shravanam") || key.contains("=") || !(value instanceof String)) { call.reject("Invalid settings values."); return; } values.put(key, value); }
        ProfileData.edit(SettingsFile.INTERFACE, true, values);
        this.getBridge().execute(() -> {
            try { ProfileData.save(); call.resolve(); }
            catch (Exception error) { call.reject(error.getMessage(), error); }
        });
    }
}

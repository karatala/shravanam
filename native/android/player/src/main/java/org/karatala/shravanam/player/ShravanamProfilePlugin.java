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
    /** A save waits for the library thread, which can be busy for seconds. The bridge has one thread for all requests of the interface, so it must not wait here. */
    private static final java.util.concurrent.ExecutorService saves = java.util.concurrent.Executors.newSingleThreadExecutor();
    @Override public void load() { PlaybackDiagnostics.initialize(this.getContext()); ProfileData.listen(this.failures); }
    @Override protected void handleOnDestroy() { ProfileData.unlisten(this.failures); super.handleOnDestroy(); }

    @Override protected void opened(ProfileStorage profile) throws Exception { this.open(profile); }
    /** The page shows texts of this application as they are. Other texts can contain data, so the page gets only the facts of the failure, and the report keeps them. */
    private void open(ProfileStorage profile) throws Exception {
        try { ProfileData.open(this.getContext(), profile); }
        catch (Exception error) {
            String facts = ErrorFacts.describe(error);
            PlaybackDiagnostics.record("profile.open.failed", "Cannot open the application data: " + facts);
            if (ErrorFacts.ownMessage(error) != null) throw error;
            throw new Exception(openFailure + facts, error);
        }
    }
    /** The start of the message that src/app-data-folder.ts recognizes. */
    static final String openFailure = "Cannot open the application data. Facts: ";
    @Override protected JSObject status() throws Exception {
        if (!ProfileData.ready(this.getContext())) { if (ProfileStorage.configured(this.getContext())) super.status(); else this.open(null); }
        return new JSObject().put("ready", true).put("configured", true).put("internal", true);
    }

    @PluginMethod public void saveState(PluginCall call) {
        try { call.resolve(new JSObject().put("failure", ProfileData.failure()).put("notMoved", ProfileData.notMoved(this.getContext()))); }
        catch (java.io.IOException error) { call.reject(error.getMessage(), error); }
    }
    @PluginMethod public void saveNow(PluginCall call) {
        saves.execute(() -> {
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
        saves.execute(() -> {
            try { ProfileData.save(); call.resolve(); }
            catch (Exception error) { call.reject(error.getMessage(), error); }
        });
    }
}

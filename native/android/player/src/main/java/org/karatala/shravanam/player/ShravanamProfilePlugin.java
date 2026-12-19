package org.karatala.shravanam.player;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Connects the shared data folder plugin with the private copy of the library. The base class is generated from @karatala/karatala-ts. */
@CapacitorPlugin(name = "NativeProfile")
public final class ShravanamProfilePlugin extends NativeProfilePlugin {
    // True between the folder window and the opened folder.
    private boolean selecting;

    @Override protected void beforeSelect() throws Exception { this.selecting = true; ProfileCopy.stage(this.getContext()); }
    @Override protected void opened(ProfileStorage profile) throws Exception {
        ProfileCopy.open(this.getContext(), profile, this.selecting);
        this.selecting = false;
    }
    @Override protected JSObject status() throws Exception {
        JSObject status = super.status();
        return status.put("key", ProfileCopy.key(ProfileStorage.current(this.getContext())));
    }
    @Override protected JSObject unavailable(Exception failure) {
        try {
            if (!ProfileCopy.belongsToSavedFolder(this.getContext())) return null;
            return new JSObject().put("ready", true).put("configured", true).put("internal", false).put("name", "Shravanam").put("unavailable", true).put("notice", failure.getMessage());
        } catch (Exception unreadable) { return null; }
    }
    @Override protected void beforeInspection() throws Exception { this.selecting = false; ProfileCopy.freeze(this.getContext()); }
    @Override protected void transferEnded() { ProfileCopy.transferEnded(this.getContext()); }

    @PluginMethod public void copyState(PluginCall call) { call.resolve(new JSObject().put("failure", ProfileCopy.failure())); }
    @PluginMethod public void saveCopy(PluginCall call) {
        this.getBridge().execute(() -> {
            try { ProfileCopy.save(this.getContext()); call.resolve(); }
            catch (Exception error) { call.reject(error.getMessage(), error); }
        });
    }
}

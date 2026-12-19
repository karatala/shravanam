package org.karatala.shravanam.player;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Connects the shared data folder plugin with ProfileData. The base class is generated from @karatala/karatala-ts. */
@CapacitorPlugin(name = "NativeProfile")
public final class ShravanamProfilePlugin extends NativeProfilePlugin {
    private final ProfileData.FailureListener failures = message -> this.notifyListeners("saveFailure", new JSObject().put("message", message));
    @Override public void load() { ProfileData.listen(this.failures); }
    @Override protected void handleOnDestroy() { ProfileData.unlisten(this.failures); super.handleOnDestroy(); }

    @Override protected void beforeSelect() throws Exception { ProfileData.stage(this.getContext()); }
    @Override protected void opened(ProfileStorage profile) throws Exception { ProfileData.open(this.getContext(), profile); }
    @Override protected JSObject status() throws Exception {
        JSObject status = super.status();
        return status.put("key", ProfileData.key(ProfileStorage.current(this.getContext())));
    }
    @Override protected void beforeInspection() throws Exception { ProfileData.freeze(this.getContext()); }
    @Override protected void transferEnded() { ProfileData.transferEnded(this.getContext()); }

    @PluginMethod public void saveState(PluginCall call) { call.resolve(new JSObject().put("failure", ProfileData.failure())); }
    @PluginMethod public void saveNow(PluginCall call) {
        this.getBridge().execute(() -> {
            try { ProfileData.save(this.getContext(), false); call.resolve(); }
            catch (Exception error) { call.reject(error.getMessage(), error); }
        });
    }
}

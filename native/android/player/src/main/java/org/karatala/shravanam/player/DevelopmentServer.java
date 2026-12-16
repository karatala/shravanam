package org.karatala.shravanam.player;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;

public final class DevelopmentServer {
    private DevelopmentServer() {}

    private static boolean enabled(Context context) { return (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0; }

    public static CapConfig configuration(BridgeActivity activity) {
        if (!enabled(activity)) return null;
        String bundledUrl = CapConfig.loadDefault(activity).getServerUrl();
        String selectedUrl = bundledUrl == null ? "" : bundledUrl;
        if (!selectedUrl.isEmpty()) {
            try { selectedUrl = DevelopmentServerUrl.normalize(selectedUrl); }
            catch (IllegalArgumentException failure) { selectedUrl = ""; }
        }
        // Rebuild the bridge for the selected origin so Capacitor plugins stay available there.
        return new CapConfig.Builder(activity).setServerUrl(selectedUrl.isEmpty() ? null : selectedUrl).setInitialFocus(true).create();
    }
}

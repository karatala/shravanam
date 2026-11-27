package org.karatala.shravanam.player;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "WebUpdateInfo")
public final class WebUpdateInfoPlugin extends Plugin {
    private static boolean started;
    @PluginMethod public void startup(PluginCall call) {
        this.getActivity().runOnUiThread(() -> this.readStartup(call));
    }
    private void readStartup(PluginCall call) {
        try (InputStream input = this.getContext().getAssets().open("public/app-build.json"); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096]; int count;
            while ((count = input.read(buffer)) != -1) { if (output.size() + count > 16384) throw new IllegalStateException("Invalid builtin build metadata"); output.write(buffer, 0, count); }
            boolean coldStart;
            synchronized (WebUpdateInfoPlugin.class) { coldStart = !started; started = true; }
            // Returning to a service that is already playing must not reload its interface automatically.
            if (PlaybackService.instance != null) {
                JSObject state = PlaybackService.instance.snapshot();
                coldStart = coldStart && Boolean.TRUE.equals(state.getBool("paused")) && !Boolean.TRUE.equals(state.getBool("loading"));
            }
            call.resolve(new JSObject().put("build", new JSObject(output.toString(StandardCharsets.UTF_8.name()))).put("coldStart", coldStart));
        } catch (Exception failure) { call.reject("Cannot read the installed application version. Reinstall the complete APK. / Не удалось прочитать установленную версию приложения. Установите полный APK снова.", failure); }
    }
}

package org.karatala.shravanam.player;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ShravanamBackground")
public final class BackgroundPlugin extends Plugin {
    public static void interfaceVisible(android.content.Context context, boolean visible) {
        BackgroundTransfers.interfaceVisible(context, visible);
        if (!visible) ProfileCopy.changed(context, 1);
    }
    private static final ExecutorService operations = Executors.newSingleThreadExecutor();
    private void run(PluginCall call, boolean command) { operations.execute(() -> {
        try { BackgroundTransfers transfers = BackgroundTransfers.get(this.getContext()); if (command) transfers.command(call.getObject("command"), true); call.resolve(transfers.snapshot()); }
        catch (Exception failure) { PlaybackDiagnostics.record("background.command.failed", "Cannot change background work", failure); call.reject("Cannot change background work. Check folder access, network and free space, then retry. Existing library data is kept. / Не удалось изменить фоновую задачу. Проверьте доступ к папке, сеть и свободное место, затем повторите. Данные библиотеки сохранены.", failure); }
    }); }
    @PluginMethod public void transferLog(PluginCall call) {
        String action = call.getString("action", "read");
        if (!"read".equals(action) && !"clear".equals(action)) { call.reject("Invalid log action"); return; }
        call.resolve(new com.getcapacitor.JSObject().put("entries", TransferLog.read("clear".equals(action))));
    }
    @PluginMethod public void getState(PluginCall call) { this.run(call, false); }
    @PluginMethod public void command(PluginCall call) { this.run(call, true); }
}

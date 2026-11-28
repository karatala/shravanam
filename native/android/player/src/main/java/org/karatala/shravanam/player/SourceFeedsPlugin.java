package org.karatala.shravanam.player;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ShravanamFeeds")
public final class SourceFeedsPlugin extends Plugin {
    private static final ExecutorService operations = Executors.newSingleThreadExecutor();
    @PluginMethod public void command(PluginCall call) { operations.execute(() -> {
        try { call.resolve(new JSObject().put("state", BackgroundTransfers.get(this.getContext()).feedCommand(call.getObject("command")))); }
        catch (Exception failure) { PlaybackDiagnostics.record("feed.command.failed", "Cannot change subscriptions; existing records are kept", failure); call.reject("Cannot change the subscription. Check the link and connection, then retry. Existing library data is kept. / Не удалось изменить подписку. Проверьте ссылку и соединение, затем повторите. Библиотека сохранена.", failure); }
    }); }
}

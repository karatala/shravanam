package org.karatala.shravanam.player;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** The choice of the library folder and the commands of the exchange with it. */
@CapacitorPlugin(name = "ShravanamFolder")
public final class FolderPlugin extends Plugin {
    private final ExecutorService operations = Executors.newSingleThreadExecutor(), exchanges = Executors.newCachedThreadPool();
    private boolean choosing;
    /** Earlier libraries that wait for the answer of the person. Without a tree the answer does not change the exchange folder. */
    private static final class Offer { final Uri tree; final int flags; final List<EarlierProfile.Found> found; Offer(Uri tree, int flags, List<EarlierProfile.Found> found) { this.tree = tree; this.flags = flags; this.found = found; } }
    private volatile Offer offer;
    private interface Operation { void run() throws Exception; }
    private SharedPreferences preferences() { return LibraryExchange.choice(this.getContext()); }
    private Uri tree() { String value = this.preferences().getString("tree", ""); return value.isEmpty() ? null : Uri.parse(value); }
    private Uri root(Uri tree) { return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)); }
    private void run(PluginCall call, Operation operation) {
        this.operations.execute(() -> {
            try { operation.run(); }
            catch (Exception failure) { PlaybackDiagnostics.record("folder.command.failed", "Cannot use the library folder", failure); call.reject(failure.getMessage() != null && failure.getMessage().contains(" / ") ? failure.getMessage() : "Cannot use the data folder. Check its connection and free space, or choose the folder again in Settings. Existing app data is kept. / Не удалось открыть папку данных. Проверьте соединение и свободное место или выберите папку снова в настройках. Данные приложения сохранены.", failure); }
        });
    }
    private boolean granted(Uri tree) {
        return this.grantFlags(tree) == (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
    }
    private int grantFlags(Uri tree) {
        for (UriPermission permission : this.getContext().getContentResolver().getPersistedUriPermissions()) if (permission.getUri().equals(tree)) return (permission.isReadPermission() ? Intent.FLAG_GRANT_READ_URI_PERMISSION : 0) | (permission.isWritePermission() ? Intent.FLAG_GRANT_WRITE_URI_PERMISSION : 0);
        return 0;
    }
    private String label(Uri tree) throws Exception {
        try (Cursor cursor = this.getContext().getContentResolver().query(this.root(tree), new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_FLAGS }, null, null, null)) {
            if (cursor == null || !cursor.moveToFirst() || (cursor.getLong(1) & DocumentsContract.Document.FLAG_DIR_SUPPORTS_CREATE) == 0) throw new IllegalStateException("Folder is not writable");
            return cursor.getString(0);
        }
    }
    private JSObject snapshot() {
        Uri tree = this.tree();
        String server = tree == null ? this.preferences().getString("server", "") : "", label = server.isEmpty() ? this.preferences().getString("label", "") : server;
        boolean available = !server.isEmpty();
        try { if (tree != null) available = this.granted(tree) && this.label(tree) != null; } catch (Exception ignored) { /* Keep configured selection for retry. */ }
        return new JSObject().put("supported", true).put("configured", tree != null || !server.isEmpty()).put("webdav", new JSObject().put("url", server).put("user", server.isEmpty() ? "" : this.preferences().getString("user", "")).put("rememberSupported", true)).put("prompted", this.preferences().getBoolean("prompted", false)).put("label", label.isEmpty() ? JSONObject.NULL : label).put("available", available);
    }
    @PluginMethod public void state(PluginCall call) { this.run(call, () -> call.resolve(this.snapshot())); }
    @PluginMethod public void dismissSetup(PluginCall call) { this.run(call, () -> { if (!this.preferences().edit().putBoolean("prompted", true).commit()) throw new IllegalStateException("Cannot save setup choice"); call.resolve(this.snapshot()); }); }
    @PluginMethod public void choose(PluginCall call) {
        this.getActivity().runOnUiThread(() -> {
            if (this.choosing) { call.reject("A folder picker is already open. / Выбор папки уже открыт."); return; }
            this.choosing = true;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
            try { this.startActivityForResult(call, intent, "folderSelected"); }
            catch (Exception failure) { this.choosing = false; call.reject("Cannot open the folder picker. Enable a document provider and retry. / Не удалось открыть выбор папки. Включите приложение для работы с файлами и повторите.", failure); }
        });
    }
    @ActivityCallback private void folderSelected(PluginCall call, ActivityResult result) {
        this.choosing = false;
        if (call == null) return;
        this.run(call, () -> {
            if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) { call.resolve(this.snapshot()); return; }
            Uri selected = result.getData().getData();
            int flags = result.getData().getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            // Until the person answers, nothing changes: not the library, not the exchange folder and not the saved access.
            List<EarlierProfile.Found> found = EarlierProfile.find(this.getContext(), ProfileStorage.external(this.getContext(), selected)); boolean empty = found.isEmpty() || EarlierProfile.empty(this.getContext());
            EarlierProfile.Found certain = empty ? EarlierProfile.certain(found) : null;
            // Settings that this phone already wrote to the folder are newer than the data of an earlier version there.
            if (!found.isEmpty() && certain == null && !(empty && LibraryExchange.ownSettings(this.getContext(), new TreeFolder(this.getContext(), selected)) != null)) {
                boolean exchange = this.writable(selected, flags); JSObject question = EarlierProfile.question(this.getContext(), found).put("exchange", exchange);
                this.offer = new Offer(exchange ? selected : null, flags, found); call.resolve(this.snapshot().put("earlier", question)); return;
            }
            this.use(call, selected, flags, certain, false);
        });
    }
    /** An earlier library can be in a folder that is only for reading. Such a folder cannot be the exchange folder. */
    private boolean writable(Uri tree, int flags) { try { return (flags & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != 0 && this.label(tree) != null; } catch (Exception readOnly) { return false; } }
    /** Earlier libraries that this device can still read, for the first start after the move from the storage of the phone. */
    @PluginMethod public void earlier(PluginCall call) { this.exchanges.execute(() -> {
        try {
            List<EarlierProfile.Found> found = this.offer == null ? EarlierProfile.remembered(this.getContext()) : java.util.Collections.emptyList(); JSObject question = found.isEmpty() ? null : EarlierProfile.question(this.getContext(), found).put("exchange", false);
            // The person can choose a folder while this one is read.
            if (question == null || this.offer != null) { call.resolve(new JSObject().put("earlier", JSONObject.NULL)); return; }
            this.offer = new Offer(null, 0, found); call.resolve(new JSObject().put("earlier", question));
        } catch (Exception failure) { PlaybackDiagnostics.record("profile.earlier.failed", "Cannot compare the libraries", failure); call.resolve(new JSObject().put("earlier", JSONObject.NULL)); }
    }); }
    /** Earlier libraries in the folder that is already selected, when the person asks for them. */
    @PluginMethod public void earlierHere(PluginCall call) { this.run(call, () -> {
        Uri tree = this.tree(); List<EarlierProfile.Found> found = tree == null ? java.util.Collections.emptyList() : EarlierProfile.find(this.getContext(), ProfileStorage.external(this.getContext(), tree));
        if (found.isEmpty()) throw new IllegalStateException("The selected folder has no library of an earlier Shravanam. Press Change folder and choose the folder that has it, for example the one with library.json. / В выбранной папке нет библиотеки прежней версии Shravanam. Нажмите «Сменить папку» и выберите ту, где она лежит, например папку с library.json.");
        JSObject question = EarlierProfile.question(this.getContext(), found).put("exchange", false); this.offer = new Offer(null, 0, found); call.resolve(new JSObject().put("earlier", question));
    }); }
    /** Take: the place of the library in the question. Without it the library on the phone stays. */
    @PluginMethod public void answerEarlier(PluginCall call) { this.run(call, () -> {
        Offer offer = this.offer; Integer take = call.getInt("take");
        if (offer == null) throw new IllegalStateException("Choose the folder again. / Выберите папку ещё раз.");
        EarlierProfile.Found found = take == null ? null : offer.found.get(take);
        if (found == null) EarlierProfile.answered(this.getContext());
        if (offer.tree != null) this.use(call, offer.tree, offer.flags, found, found != null);
        else if (found != null) { EarlierProfile.take(this.getContext(), found, LibraryExchange.get(this.getContext()), null); this.restart(); }
        else call.resolve(this.snapshot());
        this.offer = null;
    }); }
    /** Makes the folder the exchange folder. Earlier: the library in it that this phone takes. Replace: the person chose it. */
    private void use(PluginCall call, Uri selected, int flags, EarlierProfile.Found earlier, boolean replace) throws Exception {
        Uri previous = this.tree(); int existing = this.grantFlags(selected); boolean restored;
        this.getContext().getContentResolver().takePersistableUriPermission(selected, flags);
        try {
            if (!this.granted(selected)) throw new IllegalStateException("Folder does not allow persistent read/write access");
            String label = this.label(selected);
            BackgroundTransfers.get(this.getContext()).folderChanged();
            LibraryExchange exchange = LibraryExchange.get(this.getContext()); SharedFolder folder = new TreeFolder(this.getContext(), selected);
            restored = !replace && exchange.restoreSettings(folder);
            if (!restored && earlier != null) { if (replace) EarlierProfile.take(this.getContext(), earlier, exchange, folder); else EarlierProfile.takeFirst(this.getContext(), earlier); restored = true; }
            if (!this.preferences().edit().putString("tree", selected.toString()).putString("label", label).remove("server").remove("user").putBoolean("prompted", true).commit()) throw new IllegalStateException("Cannot save folder selection");
            LibraryExchange.forgetServer(this.getContext());
            if (!restored) { exchange.setFolder(folder); exchange.soonSync(); BackgroundTransfers.scheduleAsync(this.getContext()); }
        } catch (Exception failure) {
            int added = flags & ~existing;
            if (added != 0) try { this.getContext().getContentResolver().releasePersistableUriPermission(selected, added); } catch (Exception ignored) { /* Retain the original failure. */ }
            throw failure;
        }
        if (previous != null && !previous.equals(selected)) try { this.getContext().getContentResolver().releasePersistableUriPermission(previous, Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) { /* Keep read access for media already linked from the old folder. */ }
        // The player and the interface read their settings only at the start.
        if (restored) { this.restart(); return; }
        call.resolve(this.snapshot());
    }
    @PluginMethod public void disconnect(PluginCall call) { this.run(call, () -> {
        BackgroundTransfers.get(this.getContext()).folderChanged();
        Uri previous = this.tree();
        if (!this.preferences().edit().remove("tree").remove("label").remove("server").remove("user").putBoolean("prompted", true).commit()) throw new IllegalStateException("Cannot clear folder choice");
        LibraryExchange.forgetServer(this.getContext());
        LibraryExchange.get(this.getContext()).setFolder(null);
        if (previous != null) try { this.getContext().getContentResolver().releasePersistableUriPermission(previous, Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) { /* Read grants keep already linked media playable after disconnect. */ }
        call.resolve(this.snapshot());
    }); }
    private void connect(JSObject command) throws Exception {
        Uri previous = this.tree(); BackgroundTransfers.get(this.getContext()).folderChanged();
        boolean restored = LibraryExchange.get(this.getContext()).connect(command.getString("url", ""), command.getString("user", ""), command.getString("password", ""), command.getBoolean("remember"));
        if (previous != null) try { this.getContext().getContentResolver().releasePersistableUriPermission(previous, Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) { /* Read grants keep already linked media playable. */ }
        if (restored) this.restart(); else BackgroundTransfers.scheduleAsync(this.getContext());
    }
    private void restart() {
        Intent launch = this.getContext().getPackageManager().getLaunchIntentForPackage(this.getContext().getPackageName());
        this.getActivity().startActivity(Intent.makeRestartActivityTask(launch.getComponent())); Runtime.getRuntime().exit(0);
    }
    @PluginMethod public void exchange(PluginCall call) { this.exchanges.execute(() -> {
        try {
            JSObject command = call.getObject("command");
            if ("webdav".equals(command.getString("type"))) { this.connect(command); call.resolve(JSObject.fromJSONObject(LibraryExchange.get(this.getContext()).state())); return; }
            JSObject reply = JSObject.fromJSONObject(LibraryExchange.get(this.getContext()).request(command));
            if ("settings".equals(command.getString("type"))) BackgroundTransfers.scheduleAsync(this.getContext());
            call.resolve(reply);
        } catch (FolderKey.KeyException known) { call.reject(known.getMessage()); }
        catch (Exception failure) { PlaybackDiagnostics.record("exchange.command.failed", "Cannot run a command of the exchange", failure); call.reject(LibraryExchange.FAILED, failure); }
    }); }
    @Override protected void handleOnDestroy() { this.operations.shutdown(); this.exchanges.shutdown(); }
}

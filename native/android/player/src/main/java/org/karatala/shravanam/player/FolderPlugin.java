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
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

// SAF permission and immutable file I/O only. TS owns archive validation, naming and merge.
@CapacitorPlugin(name = "ShravanamFolder")
public final class FolderPlugin extends Plugin {
    private static final int LIMIT = 16 * 1024 * 1024;
    private static final Object writeLock = new Object();
    private final ExecutorService operations = Executors.newSingleThreadExecutor();
    private boolean choosing;
    private FolderMediaTransfer media() { return FolderMediaTransfer.get(this.getContext(), () -> this.requiredTree()); }
    private interface Operation { void run() throws Exception; }
    private SharedPreferences preferences() { return this.getContext().getSharedPreferences("shravanam.folder", android.content.Context.MODE_PRIVATE); }
    private Uri tree() { String value = this.preferences().getString("tree", ""); return value.isEmpty() ? null : Uri.parse(value); }
    private Uri root(Uri tree) { return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)); }
    private void run(PluginCall call, Operation operation) {
        this.operations.execute(() -> {
            try { operation.run(); }
            catch (Exception failure) { call.reject(failure.getMessage() != null && failure.getMessage().contains("Provider must support") ? "This provider cannot publish files with a verified rename. Choose another data folder in Settings. App data is kept. / Этот провайдер не поддерживает проверенную публикацию файлов через переименование. Выберите другую папку данных в настройках. Данные приложения сохранены." : "Cannot use the data folder. Check its connection and free space, or choose the folder again in Settings. Existing app data is kept. / Не удалось открыть папку данных. Проверьте соединение и свободное место или выберите папку снова в настройках. Данные приложения сохранены.", failure); }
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
        String label = this.preferences().getString("label", "");
        boolean available = false;
        try { available = tree != null && this.granted(tree) && this.label(tree) != null; } catch (Exception ignored) { /* Keep configured selection for retry. */ }
        return new JSObject().put("supported", true).put("configured", tree != null).put("prompted", this.preferences().getBoolean("prompted", false)).put("label", label.isEmpty() ? JSONObject.NULL : label).put("available", available);
    }
    private Uri requiredTree() throws Exception {
        Uri tree = this.tree();
        if (tree == null || !this.granted(tree)) throw new IllegalStateException("Choose the data folder again");
        this.label(tree);
        return tree;
    }
    private static String name(PluginCall call) {
        String name = call.getString("name", "");
        if (!name.matches("[db][a-f0-9]{32}-[1-9][0-9]{0,15}\\.json")) throw new IllegalArgumentException("Unknown archive name");
        return name;
    }
    private JSONArray entries(Uri tree) throws Exception {
        JSONArray entries = new JSONArray();
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        try (Cursor cursor = this.getContext().getContentResolver().query(children, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_MIME_TYPE }, null, null, null)) {
            if (cursor == null) throw new IllegalStateException("Cannot list data folder");
            int scanned = 0;
            while (cursor.moveToNext()) {
                if (++scanned > 32768) throw new IllegalStateException("Choose a separate app data folder");
                String name = cursor.getString(1);
                if (name == null || !name.matches("[db][a-f0-9]{32}-[1-9][0-9]{0,15}\\.json") || DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(3))) continue;
                if (entries.length() >= 16384) throw new IllegalStateException("Too many archive files");
                entries.put(new JSONObject().put("id", cursor.getString(0)).put("name", name).put("size", Math.max(0, cursor.getLong(2))));
            }
        }
        return entries;
    }
    private Uri find(Uri tree, String name) throws Exception {
        JSONArray entries = this.entries(tree);
        Uri found = null;
        for (int idx = 0; idx < entries.length(); idx++) if (name.equals(entries.getJSONObject(idx).getString("name"))) {
            if (found != null) throw new IllegalStateException("Duplicate archive names in provider");
            found = DocumentsContract.buildDocumentUriUsingTree(tree, entries.getJSONObject(idx).getString("id"));
        }
        return found;
    }
    private byte[] bytes(Uri document) throws Exception {
        try (InputStream input = this.getContext().getContentResolver().openInputStream(document); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            if (input == null) throw new IllegalStateException("Cannot read folder archive");
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) { if (output.size() + count > LIMIT) throw new IllegalArgumentException("Archive is too large"); output.write(buffer, 0, count); }
            return output.toByteArray();
        }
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
            Uri previous = this.tree();
            this.media().cancel();
            int flags = result.getData().getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            int existing = this.grantFlags(selected);
            this.getContext().getContentResolver().takePersistableUriPermission(selected, flags);
            try {
                if (!this.granted(selected)) throw new IllegalStateException("Folder does not allow persistent read/write access");
                String label = this.label(selected);
                if (!this.preferences().edit().putString("tree", selected.toString()).putString("label", label).putBoolean("prompted", true).commit()) throw new IllegalStateException("Cannot save folder selection");
            } catch (Exception failure) {
                int added = flags & ~existing;
                if (added != 0) try { this.getContext().getContentResolver().releasePersistableUriPermission(selected, added); } catch (Exception ignored) { /* Retain the original failure. */ }
                throw failure;
            }
            if (previous != null && !previous.equals(selected)) try { this.getContext().getContentResolver().releasePersistableUriPermission(previous, Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) { /* Keep read access for media already linked from the old folder. */ }
            call.resolve(this.snapshot());
        });
    }
    @PluginMethod public void disconnect(PluginCall call) { this.run(call, () -> {
        this.media().cancel();
        Uri previous = this.tree();
        if (!this.preferences().edit().remove("tree").remove("label").putBoolean("prompted", true).commit()) throw new IllegalStateException("Cannot clear folder choice");
        if (previous != null) try { this.getContext().getContentResolver().releasePersistableUriPermission(previous, Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) { /* Read grants keep already linked media playable after disconnect. */ }
        call.resolve(this.snapshot());
    }); }
    @PluginMethod public void list(PluginCall call) { this.run(call, () -> {
        JSONArray entries = this.entries(this.requiredTree());
        for (int idx = 0; idx < entries.length(); idx++) entries.getJSONObject(idx).remove("id");
        call.resolve(new JSObject().put("files", entries));
    }); }
    @PluginMethod public void read(PluginCall call) { this.run(call, () -> {
        Uri document = this.find(this.requiredTree(), name(call));
        if (document == null) throw new IllegalStateException("Archive is no longer available");
        call.resolve(new JSObject().put("text", new String(this.bytes(document), StandardCharsets.UTF_8)));
    }); }
    @PluginMethod public void write(PluginCall call) { this.run(call, () -> {
        synchronized (writeLock) {
            Uri tree = this.requiredTree();
            String name = name(call);
            String text = call.getString("text");
            if (text == null) throw new IllegalArgumentException("Archive text is missing");
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            if (bytes.length == 0 || bytes.length > LIMIT || this.find(tree, name) != null) throw new IllegalStateException("Archive exists or is too large");
            Uri pending = DocumentsContract.createDocument(this.getContext().getContentResolver(), this.root(tree), "application/json", ".shravanam-" + name + ".pending");
            if (pending == null) throw new IllegalStateException("Cannot create folder archive");
            try (Cursor info = this.getContext().getContentResolver().query(pending, new String[] { DocumentsContract.Document.COLUMN_FLAGS }, null, null, null)) {
                if (info == null || !info.moveToFirst() || (info.getLong(0) & DocumentsContract.Document.FLAG_SUPPORTS_RENAME) == 0) throw new IllegalStateException("Provider must support verified document rename; choose another folder");
            }
            try (OutputStream output = this.getContext().getContentResolver().openOutputStream(pending, "wt")) {
                if (output == null) throw new IllegalStateException("Cannot write folder archive");
                output.write(bytes);
                output.flush();
            }
            if (!Arrays.equals(bytes, this.bytes(pending))) throw new IllegalStateException("Folder archive verification failed");
            if (this.find(tree, name) != null) throw new IllegalStateException("Archive name was already published");
            Uri committed;
            try { committed = DocumentsContract.renameDocument(this.getContext().getContentResolver(), pending, name); }
            catch (UnsupportedOperationException failure) { throw new IllegalStateException("Provider must support verified document rename; choose another folder", failure); }
            Uri found = this.find(tree, name);
            if (committed == null || found == null || !committed.getAuthority().equals(found.getAuthority()) || !DocumentsContract.getDocumentId(committed).equals(DocumentsContract.getDocumentId(found)) || !Arrays.equals(bytes, this.bytes(found))) throw new IllegalStateException("Provider must support verified document rename; choose another folder");
            call.resolve();
        }
    }); }
    @PluginMethod public void remove(PluginCall call) { this.run(call, () -> {
        synchronized (writeLock) {
            Uri tree = this.requiredTree();
            String deviceId = LibraryPlugin.libraryDeviceId(this.getContext());
            JSONArray names = call.getData().optJSONArray("names");
            if (!deviceId.matches("[db][a-f0-9]{32}") || !deviceId.equals(call.getString("deviceId", "")) || names == null || names.length() == 0 || names.length() > 500) throw new IllegalArgumentException("Invalid cleanup selection");
            JSONArray current = this.entries(tree);
            ArrayList<JSONObject> own = new ArrayList<>();
            HashSet<String> seen = new HashSet<>();
            for (int idx = 0; idx < current.length(); idx++) {
                JSONObject entry = current.getJSONObject(idx);
                String name = entry.getString("name");
                if (name.startsWith(deviceId + "-")) { if (!seen.add(name)) throw new IllegalStateException("Duplicate archive name"); own.add(entry); }
            }
            own.sort((first, second) -> Long.compare(sequence(second.optString("name"), deviceId), sequence(first.optString("name"), deviceId)));
            HashSet<String> removable = new HashSet<>();
            for (int idx = 3; idx < own.size(); idx++) removable.add(own.get(idx).getString("name"));
            HashSet<String> requested = new HashSet<>();
            ArrayList<Uri> selected = new ArrayList<>();
            for (int idx = 0; idx < names.length(); idx++) {
                String name = names.getString(idx);
                if (!removable.contains(name) || !requested.add(name)) throw new IllegalArgumentException("Keep the latest three publications");
                for (JSONObject entry : own) if (name.equals(entry.getString("name"))) selected.add(DocumentsContract.buildDocumentUriUsingTree(tree, entry.getString("id")));
            }
            for (Uri document : selected) if (!DocumentsContract.deleteDocument(this.getContext().getContentResolver(), document)) throw new IllegalStateException("Cannot remove old publication");
            call.resolve();
        }
    }); }
    private static long sequence(String name, String deviceId) { return Long.parseLong(name.substring(deviceId.length() + 1, name.length() - 5)); }
    @PluginMethod public void mediaState(PluginCall call) { this.run(call, () -> call.resolve(this.media().state())); }
    @PluginMethod public void mediaCopy(PluginCall call) { this.run(call, () -> call.resolve(this.media().start(call.getString("mediaId", "")))); }
    @PluginMethod public void mediaCancel(PluginCall call) { try { call.resolve(this.media().cancel()); } catch (Exception failure) { call.reject("Cannot cancel media copy", failure); } }
    @PluginMethod public void mediaList(PluginCall call) { this.run(call, () -> call.resolve(this.media().list())); }
    @PluginMethod public void mediaRestore(PluginCall call) { this.media().execute(() -> { try { call.resolve(this.media().restore(call.getString("name", ""))); } catch (Exception failure) { call.reject("Cannot restore media. Wait for the complete copy, check folder access and retry. / Не удалось восстановить медиа. Дождитесь полной копии, проверьте доступ к папке и повторите.", failure); } }); }
    @Override protected void handleOnDestroy() { this.operations.shutdown(); }
}

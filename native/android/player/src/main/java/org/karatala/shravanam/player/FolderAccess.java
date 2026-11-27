package org.karatala.shravanam.player;

import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONObject;

// Context-only SAF primitives. The trusted TS runtime owns archive policy.
final class FolderAccess {
    static final Object lock = new Object();
    private final Context context;
    private volatile InputStream activeInput;
    private volatile OutputStream activeOutput;
    private volatile android.os.CancellationSignal activeQuery;
    private volatile Cursor activeCursor;
    FolderAccess(Context context) { this.context = context.getApplicationContext(); }
    void cancel() { android.os.CancellationSignal query = this.activeQuery; InputStream input = this.activeInput; OutputStream output = this.activeOutput; Cursor cursor = this.activeCursor; new Thread(() -> { try { if (query != null) query.cancel(); } catch (Exception ignored) { } try { if (input != null) input.close(); } catch (Exception ignored) { } try { if (output != null) output.close(); } catch (Exception ignored) { } try { if (cursor != null) cursor.close(); } catch (Exception ignored) { } }, "shravanam-folder-cancel").start(); }
    private Cursor query(Uri uri, String[] fields) { android.os.CancellationSignal signal = new android.os.CancellationSignal(); this.activeQuery = signal; try { Cursor cursor = this.context.getContentResolver().query(uri, fields, null, null, null, signal); this.activeCursor = cursor; return cursor; } finally { this.activeQuery = null; } }
    Uri tree() { String value = this.context.getSharedPreferences("shravanam.folder", Context.MODE_PRIVATE).getString("tree", ""); return value.isEmpty() ? null : Uri.parse(value); }
    Uri requiredTree() throws Exception {
        Uri tree = this.tree(); boolean granted = false;
        for (UriPermission permission : this.context.getContentResolver().getPersistedUriPermissions()) if (permission.getUri().equals(tree) && permission.isReadPermission() && permission.isWritePermission()) granted = true;
        if (!granted) throw new SecurityException("Choose the data folder again in Settings");
        try (Cursor cursor = this.query(this.root(tree), new String[] { DocumentsContract.Document.COLUMN_FLAGS })) {
            if (cursor == null || !cursor.moveToFirst() || (cursor.getLong(0) & DocumentsContract.Document.FLAG_DIR_SUPPORTS_CREATE) == 0) throw new SecurityException("Data folder is not writable");
        }
        return tree;
    }
    private Uri root(Uri tree) { return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)); }
    static String name(String name) { if (name == null || !name.matches("[db][a-f0-9]{32}-[1-9][0-9]{0,15}\\.json")) throw new IllegalArgumentException("Unknown archive name"); return name; }
    JSONArray list() throws Exception { return this.list(this.requiredTree()); }
    private JSONArray list(Uri tree) throws Exception {
        JSONArray result = new JSONArray(); int scanned = 0;
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        try (Cursor cursor = this.query(children, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_MIME_TYPE })) {
            if (cursor == null) throw new IllegalStateException("Cannot list the data folder");
            while (cursor.moveToNext()) {
                if (++scanned > 32768) throw new IllegalStateException("Choose a separate data folder");
                String name = cursor.getString(1);
                if (name == null || !name.matches("[db][a-f0-9]{32}-[1-9][0-9]{0,15}\\.json") || DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(3))) continue;
                if (result.length() >= 16384) throw new IllegalStateException("Too many folder publications");
                result.put(new JSONObject().put("name", name).put("size", Math.max(0, cursor.getLong(2))).put("id", cursor.getString(0)));
            }
        }
        return result;
    }
    JSONArray files() throws Exception { JSONArray files = this.list(); for (int idx = 0; idx < files.length(); idx++) files.getJSONObject(idx).remove("id"); return files; }
    private Uri find(Uri tree, String name) throws Exception {
        Uri found = null; JSONArray entries = this.list(tree);
        for (int idx = 0; idx < entries.length(); idx++) { JSONObject entry = entries.getJSONObject(idx); if (name.equals(entry.getString("name"))) { if (found != null) throw new IllegalStateException("Duplicate archive name"); found = DocumentsContract.buildDocumentUriUsingTree(tree, entry.getString("id")); } }
        return found;
    }
    private byte[] bytes(Uri uri) throws Exception {
        try (InputStream input = this.context.getContentResolver().openInputStream(uri); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            if (input == null) throw new IllegalStateException("Cannot read folder publication"); this.activeInput = input; byte[] buffer = new byte[8192]; int count;
            while ((count = input.read(buffer)) != -1) { if (Thread.currentThread().isInterrupted()) throw new InterruptedException("Folder work stopped"); if (output.size() + count > 16 * 1024 * 1024) throw new IllegalArgumentException("Archive is too large"); output.write(buffer, 0, count); }
            return output.toByteArray();
        } finally { this.activeInput = null; }
    }
    String read(String name) throws Exception { Uri tree = this.requiredTree(); Uri file = this.find(tree, name(name)); if (file == null) throw new IllegalStateException("Publication is not available"); return new String(this.bytes(file), StandardCharsets.UTF_8); }
    void write(String name, String text) throws Exception {
        synchronized (lock) {
            name(name); Uri tree = this.requiredTree(); byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            if (bytes.length == 0 || bytes.length > 16 * 1024 * 1024 || this.find(tree, name) != null) throw new IllegalStateException("Archive exists or is too large");
            Uri pending = DocumentsContract.createDocument(this.context.getContentResolver(), this.root(tree), "application/json", ".shravanam-" + name + ".pending");
            if (pending == null) throw new IllegalStateException("Cannot create staged publication");
            try {
                try (Cursor info = this.context.getContentResolver().query(pending, new String[] { DocumentsContract.Document.COLUMN_FLAGS }, null, null, null)) { if (info == null || !info.moveToFirst() || (info.getLong(0) & DocumentsContract.Document.FLAG_SUPPORTS_RENAME) == 0) throw new IllegalStateException("Provider must support verified document rename"); }
                if (Thread.currentThread().isInterrupted()) throw new InterruptedException("Folder work stopped");
                try (OutputStream output = this.context.getContentResolver().openOutputStream(pending, "wt")) { if (output == null) throw new IllegalStateException("Cannot write folder publication"); this.activeOutput = output; output.write(bytes); output.flush(); } finally { this.activeOutput = null; }
                if (!Arrays.equals(bytes, this.bytes(pending))) throw new IllegalStateException("Publication verification failed");
                if (!tree.equals(this.requiredTree()) || this.find(tree, name) != null) throw new IllegalStateException("Folder changed");
                Uri committed = DocumentsContract.renameDocument(this.context.getContentResolver(), pending, name), found = this.find(tree, name);
                if (committed != null) pending = null;
                if (committed == null || found == null || !committed.getAuthority().equals(found.getAuthority()) || !DocumentsContract.getDocumentId(committed).equals(DocumentsContract.getDocumentId(found)) || !Arrays.equals(bytes, this.bytes(found))) throw new IllegalStateException("Provider must support verified document rename");
                pending = null;
            } finally { if (pending != null) try (Cursor info = this.query(pending, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME })) { if (info != null && info.moveToFirst() && info.getString(0).equals(".shravanam-" + name + ".pending")) DocumentsContract.deleteDocument(this.context.getContentResolver(), pending); } catch (Exception ignored) { /* Only this call's staged document can be removed. */ } }
        }
    }
}

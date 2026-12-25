package org.karatala.shravanam.player;

import android.content.ContentResolver;
import android.content.Context;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.io.BufferedOutputStream;
import java.io.FileNotFoundException;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

/** The chosen folder through the Android document provider. */
final class TreeFolder implements SharedFolder {
    private static final String BINARY = "application/octet-stream", PENDING = ".pending";
    private static final class Entry { final String id; final boolean folder; final Item item; Entry(String id, boolean folder, Item item) { this.id = id; this.folder = folder; this.item = item; } }
    private static final class Counter extends FilterOutputStream {
        long count;
        Counter(OutputStream output) { super(output); }
        @Override public void write(int value) throws IOException { this.out.write(value); this.count++; }
        @Override public void write(byte[] data, int offset, int length) throws IOException { this.out.write(data, offset, length); this.count += length; }
    }
    private final ContentResolver resolver;
    private final Uri tree;
    private final Map<String, String> folders = new HashMap<>();
    TreeFolder(Context context, Uri tree) { this.resolver = context.getContentResolver(); this.tree = tree; }

    @Override public String id() { return this.tree.toString(); }
    private Uri uri(String id) { return DocumentsContract.buildDocumentUriUsingTree(this.tree, id); }
    private String root() { return DocumentsContract.getTreeDocumentId(this.tree); }
    @Override public void check() throws Exception {
        boolean granted = false;
        for (UriPermission permission : this.resolver.getPersistedUriPermissions()) granted |= permission.getUri().equals(this.tree) && permission.isReadPermission() && permission.isWritePermission();
        if (!granted) throw new SecurityException("No access to the library folder");
        try (Cursor cursor = this.resolver.query(this.uri(this.root()), new String[] { Document.COLUMN_FLAGS }, null, null, null)) { if (cursor == null || !cursor.moveToFirst() || (cursor.getLong(0) & Document.FLAG_DIR_SUPPORTS_CREATE) == 0) throw new IOException("The library folder is not writable"); }
        this.folders.clear();
    }
    /** Some providers allow equal names. Then the newest file counts. */
    private Map<String, Entry> entries(String id) throws Exception {
        Map<String, Entry> result = new LinkedHashMap<>();
        try (Cursor cursor = this.resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(this.tree, id), new String[] { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED }, null, null, null)) {
            if (cursor == null) throw new IOException("Cannot read the library folder");
            while (cursor.moveToNext()) {
                Entry entry = new Entry(cursor.getString(0), Document.MIME_TYPE_DIR.equals(cursor.getString(2)), new Item(Math.max(0, cursor.getLong(3)), cursor.getLong(4))), same = result.get(cursor.getString(1));
                if (same == null || same.item.time < entry.item.time) result.put(cursor.getString(1), entry);
            }
        }
        return result;
    }
    private String folder(String name, boolean create) throws Exception {
        String known = this.folders.get(name); if (known != null) return known;
        Entry entry = this.entries(this.root()).get(name); String id = entry != null && entry.folder ? entry.id : null;
        if (id == null && create) { Uri created = DocumentsContract.createDocument(this.resolver, this.uri(this.root()), Document.MIME_TYPE_DIR, name); if (created == null) throw new IOException("Cannot create a folder"); id = DocumentsContract.getDocumentId(created); }
        if (id != null) this.folders.put(name, id);
        return id;
    }
    private Entry find(String folder, String name) throws Exception { String id = this.folder(folder, false); Entry entry = id == null ? null : this.entries(id).get(name); return entry == null || entry.folder ? null : entry; }

    @Override public Map<String, Item> list(String folder) throws Exception {
        Map<String, Item> result = new LinkedHashMap<>(); String id = this.folder(folder, false);
        if (id != null) for (Map.Entry<String, Entry> entry : this.entries(id).entrySet()) if (!entry.getValue().folder && !entry.getKey().endsWith(PENDING)) result.put(entry.getKey(), entry.getValue().item);
        return result;
    }
    @Override public InputStream open(String folder, String name) throws Exception {
        Entry entry = this.find(folder, name); if (entry == null) return null;
        InputStream input = this.resolver.openInputStream(this.uri(entry.id)); if (input == null) throw new IOException("Cannot read a file of the library folder");
        return input;
    }
    private void fill(Uri target, Content content) throws Exception {
        long size;
        try (OutputStream output = this.resolver.openOutputStream(target, "wt"); Counter counter = new Counter(new BufferedOutputStream(output, 65536))) { content.write(counter); counter.flush(); size = counter.count; }
        try (Cursor cursor = this.resolver.query(target, new String[] { Document.COLUMN_SIZE }, null, null, null)) { if (cursor == null || !cursor.moveToFirst() || !cursor.isNull(0) && cursor.getLong(0) != size) throw new IOException("The file in the library folder is not complete"); }
    }
    @Override public Item write(String folder, String name, long size, Content content) throws Exception {
        String parent = this.folder(folder, true); Entry left = this.entries(parent).get(name + PENDING);
        if (left != null) DocumentsContract.deleteDocument(this.resolver, this.uri(left.id));
        Uri pending = DocumentsContract.createDocument(this.resolver, this.uri(parent), BINARY, name + PENDING);
        if (pending == null) throw new IOException("Cannot create a file in the library folder");
        try {
            this.fill(pending, content);
            this.remove(folder, name);
            try { DocumentsContract.renameDocument(this.resolver, pending, name); }
            catch (FileNotFoundException | RuntimeException unsupported) { /* This provider cannot rename. The check below finds no file, and it is written directly. */ }
            Entry done = this.find(folder, name);
            if (done == null) { Uri direct = DocumentsContract.createDocument(this.resolver, this.uri(parent), BINARY, name); if (direct == null) throw new IOException("Cannot create a file in the library folder"); this.fill(direct, content); done = this.find(folder, name); }
            if (done == null) throw new IOException("The library folder changed the name of a file");
            return done.item;
        } finally { Entry rest = this.entries(parent).get(name + PENDING); if (rest != null) DocumentsContract.deleteDocument(this.resolver, this.uri(rest.id)); }
    }
    @Override public Item move(String folder, String from, String to) throws Exception {
        Entry source = this.find(folder, from); if (source == null) throw new IOException("The file is not in the library folder now");
        this.remove(folder, to);
        try { DocumentsContract.renameDocument(this.resolver, this.uri(source.id), to); }
        catch (FileNotFoundException | RuntimeException unsupported) { /* This provider cannot rename. The file is copied below. */ }
        Entry done = this.find(folder, to); if (done != null) return done.item;
        Item copied = this.write(folder, to, source.item.size, output -> { try (InputStream input = FolderFiles.open(this, folder, from)) { byte[] buffer = new byte[65536]; int count; while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count); } });
        this.remove(folder, from); return copied;
    }
    @Override public void remove(String folder, String name) throws Exception { Entry entry = this.find(folder, name); if (entry != null && !DocumentsContract.deleteDocument(this.resolver, this.uri(entry.id))) throw new IOException("Cannot remove a file from the library folder"); }
}

package org.karatala.shravanam.player;

import android.content.ContentResolver;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.Uri;
import android.os.CancellationSignal;
import android.provider.OpenableColumns;
import android.provider.DocumentsContract;
import com.getcapacitor.JSObject;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import org.json.JSONObject;

final class MediaFile {
    static final class UnsupportedFormat extends Exception {
        UnsupportedFormat(String name) { super(name); }
    }
    final String id;
    final Uri uri;
    final String name;
    final String kind;
    final boolean temporary;
    /** An HTTPS recording on a site other than YouTube; its media address is resolved again on every open. */
    final boolean site;
    private long byteSize = -1;
    private long modified = -1;

    private MediaFile(String id, Uri uri, String name, String kind, boolean temporary) { this(id, uri, name, kind, temporary, false); }

    private MediaFile(String id, Uri uri, String name, String kind, boolean temporary, boolean site) {
        this.site = site;
        this.id = id;
        this.uri = uri;
        this.name = name;
        this.kind = kind;
        this.temporary = temporary;
    }

    static MediaFile read(ContentResolver resolver, Uri uri, JSONObject types, CancellationSignal cancellation) throws Exception {
        if (!"content".equals(uri.getScheme())) throw new SecurityException("Only granted content URIs are accepted");
        String name = uri.getLastPathSegment();
        long size = -1;
        long modified = -1;
        try (Cursor cursor = resolver.query(uri, null, null, null, null, cancellation)) {
            if (cursor != null && cursor.moveToFirst()) {
                int nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int sizeColumn = cursor.getColumnIndex(OpenableColumns.SIZE);
                int modifiedColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                if (modifiedColumn >= 0 && !cursor.isNull(modifiedColumn)) modified = cursor.getLong(modifiedColumn);
                if (nameColumn >= 0 && !cursor.isNull(nameColumn)) name = cursor.getString(nameColumn);
                if (sizeColumn >= 0 && !cursor.isNull(sizeColumn)) size = cursor.getLong(sizeColumn);
            }
        }
        if (name == null || name.isEmpty()) name = "Media";
        String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String kind = types.optString(extension, "");
        if (kind.isEmpty()) {
            String mime = resolver.getType(uri);
            if (mime != null && mime.startsWith("audio/")) kind = "audio";
            else if (mime != null && mime.startsWith("video/")) kind = "video";
            else throw new UnsupportedFormat(name);
        }
        try (AssetFileDescriptor descriptor = resolver.openAssetFileDescriptor(uri, "r", cancellation)) {
            if (descriptor == null) throw new IOException("Cannot read selected media");
        }
        boolean temporary = !persistedRead(resolver, uri);
        byte[] digest = MessageDigest.getInstance("SHA-256").digest((uri.toString() + "\0" + size).getBytes(StandardCharsets.UTF_8));
        StringBuilder id = new StringBuilder();
        for (byte value : digest) {
            id.append(Character.forDigit((value & 255) >> 4, 16));
            id.append(Character.forDigit(value & 15, 16));
        }
        MediaFile file = new MediaFile(id.toString(), uri, name, kind, temporary);
        file.byteSize = size;
        file.modified = modified;
        return file;
    }

    JSObject snapshot() {
        return new JSObject().put("id", this.id).put("name", this.name).put("kind", this.kind).put("temporary", this.temporary);
    }

    JSObject portable() {
        JSObject result = this.snapshot();
        if (this.online()) result.put("url", this.uri.toString());
        else if (this.byteSize >= 0 && this.modified > 0 && !this.name.contains("/") && !this.name.contains("\\")) result.put("file", new JSObject().put("name", this.name).put("size", this.byteSize).put("lastModified", this.modified));
        return result;
    }

    JSObject stored() { return this.snapshot().put("uri", this.uri.toString()).put("byteSize", this.byteSize).put("modified", this.modified).put("site", this.site); }

    /** A YouTube or other site link rather than a granted local file. */
    boolean online() { return "https".equals(this.uri.getScheme()); }
    boolean youtube() { return this.online() && !this.site; }

    static boolean persistedRead(ContentResolver resolver, Uri uri) {
        if (LibraryMedia.owns(uri)) return true;
        for (android.content.UriPermission permission : resolver.getPersistedUriPermissions()) {
            if (!permission.isReadPermission()) continue;
            Uri granted = permission.getUri();
            if (granted.equals(uri)) return true;
            try { if (DocumentsContract.isTreeUri(granted) && DocumentsContract.isTreeUri(uri) && java.util.Objects.equals(granted.getAuthority(), uri.getAuthority()) && DocumentsContract.getTreeDocumentId(granted).equals(DocumentsContract.getTreeDocumentId(uri))) return true; }
            catch (IllegalArgumentException failure) { /* A non-document grant has no tree identity. */ }
        }
        return false;
    }

    static MediaFile youtube(YouTubeSource source, String title) { return new MediaFile(source.id, Uri.parse(source.url), title, "video", false); }

    static MediaFile site(SiteMedia.Source source, String title, String kind) { return new MediaFile(source.id, Uri.parse(source.url), title, kind, false, true); }

    /** The online descriptor that a completed download belongs to. */
    static MediaFile download(OfflineDownloads.Copy copy) { return copy.site ? new MediaFile(copy.sourceId, Uri.parse(copy.url), copy.title, "audio", false, true) : youtube(YouTubeSource.parse(copy.url), copy.title); }

    static MediaFile fromStored(JSONObject value) throws Exception {
        String id = value.getString("id");
        Uri uri = Uri.parse(value.getString("uri"));
        String name = value.getString("name");
        String kind = value.getString("kind");
        if ("https".equals(uri.getScheme()) && value.optBoolean("site", false)) {
            if (!SiteMedia.storedUrl(uri.toString()) || !id.equals(SiteMedia.id(uri.toString())) || name.isEmpty() || !("audio".equals(kind) || "video".equals(kind))) throw new IOException("Invalid recent site source");
            return new MediaFile(id, uri, name, kind, false, true);
        }
        if ("https".equals(uri.getScheme())) {
            YouTubeSource source = YouTubeSource.parse(uri.toString());
            if (!id.equals(source.id) || !uri.toString().equals(source.url) || name.isEmpty()) throw new IOException("Invalid recent YouTube source");
            return youtube(source, name);
        }
        if (!id.matches("[a-f0-9]{64}") || !"content".equals(uri.getScheme()) || name.isEmpty() || !("audio".equals(kind) || "video".equals(kind))) throw new IOException("Invalid recent media");
        MediaFile file = new MediaFile(id, uri, name, kind, value.getBoolean("temporary"));
        file.byteSize = value.optLong("byteSize", -1);
        file.modified = value.optLong("modified", -1);
        return file;
    }
}

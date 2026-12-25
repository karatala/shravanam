package org.karatala.shravanam.player;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.ProviderInfo;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

/** Audio and video files that came from the library folder. The player opens local files by content address, and only this application can read these. */
public final class LibraryMedia extends ContentProvider {
    private static volatile String authority = "";
    static File folder(Context context) { return new File(context.getNoBackupFilesDir(), "library-media"); }
    static Uri uri(File file) { return new Uri.Builder().scheme("content").authority(authority).appendPath(file.getParentFile().getName()).appendPath(file.getName()).build(); }
    static boolean owns(Uri uri) { return !authority.isEmpty() && authority.equals(uri.getAuthority()); }

    @Override public void attachInfo(Context context, ProviderInfo info) { super.attachInfo(context, info); authority = info.authority; }
    @Override public boolean onCreate() { return true; }
    private File file(Uri uri) throws FileNotFoundException {
        try {
            if (uri.getPathSegments().size() != 2) throw new FileNotFoundException("Unknown file");
            File root = folder(this.getContext()).getCanonicalFile(), file = new File(new File(root, uri.getPathSegments().get(0)), uri.getPathSegments().get(1)).getCanonicalFile();
            if (!root.equals(file.getParentFile().getParentFile()) || !file.isFile()) throw new FileNotFoundException("Unknown file");
            return file;
        } catch (IOException failure) { throw failure instanceof FileNotFoundException ? (FileNotFoundException) failure : new FileNotFoundException("Unknown file"); }
    }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException { if (!"r".equals(mode)) throw new SecurityException("These files are read only"); return ParcelFileDescriptor.open(this.file(uri), ParcelFileDescriptor.MODE_READ_ONLY); }
    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] arguments, String order) {
        MatrixCursor result = new MatrixCursor(new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED });
        try { File file = this.file(uri); result.addRow(new Object[] { file.getName(), file.length(), file.lastModified() }); } catch (FileNotFoundException missing) { /* No rows. */ }
        return result;
    }
    @Override public String getType(Uri uri) { String name = uri.getLastPathSegment(); return name == null ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1)); }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String selection, String[] arguments) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] arguments) { throw new UnsupportedOperationException(); }
}

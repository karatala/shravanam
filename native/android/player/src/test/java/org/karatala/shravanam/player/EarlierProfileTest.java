package org.karatala.shravanam.player;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileNotFoundException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Map;
import java.util.TreeMap;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public final class EarlierProfileTest {
    private static final String AUTHORITY = "org.karatala.shravanam.test.documents", PLACE = "Shravanam-Phone";
    private static final long NEWER = 1800000000000L, OLDER = 1700000000000L;
    /** The folder of the person with the addresses of an Android document provider. It can only be read, so a write fails the test. */
    public static final class ReadOnlyDocuments extends ContentProvider {
        static File root; static boolean offline;
        private static File file(Uri uri) { String id = DocumentsContract.getDocumentId(uri); return id.equals("root") ? root : new File(root, id.substring(5)); }
        private static Object value(String column, String id, File file) {
            switch (column) {
                case Document.COLUMN_DOCUMENT_ID: return id;
                case Document.COLUMN_DISPLAY_NAME: return file.getName();
                case Document.COLUMN_MIME_TYPE: return file.isDirectory() ? Document.MIME_TYPE_DIR : "application/octet-stream";
                case Document.COLUMN_SIZE: return file.length();
                default: throw new AssertionError(column);
            }
        }
        private static void add(MatrixCursor cursor, String[] columns, String id, File file) { Object[] row = new Object[columns.length]; for (int idx = 0; idx < row.length; idx++) row[idx] = value(columns[idx], id, file); cursor.addRow(row); }
        @Override public boolean onCreate() { return true; }
        @Override public Cursor query(Uri uri, String[] columns, String selection, String[] values, String order) {
            if (offline) return null;
            MatrixCursor cursor = new MatrixCursor(columns); File file = file(uri); String id = DocumentsContract.getDocumentId(uri);
            if (!uri.getLastPathSegment().equals("children")) add(cursor, columns, id, file); else for (File child : file.listFiles()) add(cursor, columns, id + "/" + child.getName(), child);
            return cursor;
        }
        @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException { assertEquals("r", mode); return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY); }
        @Override public String getType(Uri uri) { return null; }
        @Override public Uri insert(Uri uri, ContentValues values) { throw new AssertionError("The folder is only read"); }
        @Override public int delete(Uri uri, String selection, String[] values) { throw new AssertionError("The folder is only read"); }
        @Override public int update(Uri uri, ContentValues values, String selection, String[] arguments) { throw new AssertionError("The folder is only read"); }
    }
    @Rule public final TemporaryFolder folders = new TemporaryFolder();
    private Context context;
    private Uri tree;
    private File profile;

    @Before public void prepare() throws Exception {
        this.context = RuntimeEnvironment.getApplication(); this.removeApplicationData(); ReadOnlyDocuments.offline = false; ReadOnlyDocuments.root = this.folders.newFolder("Drive");
        Robolectric.buildContentProvider(ReadOnlyDocuments.class).create(AUTHORITY); this.tree = DocumentsContract.buildTreeDocumentUri(AUTHORITY, "root");
        this.profile = new File(ReadOnlyDocuments.root, PLACE); this.earlier(ProfileStorage.deviceKey(this.context)); Files.write(new File(ReadOnlyDocuments.root, "photo.jpg").toPath(), new byte[] { 1 });
        byte[] library = LibraryDatabaseTest.library(2).toString().getBytes(StandardCharsets.UTF_8); ProfileData.open(this.context, path -> path.equals("library.json") ? library : null, "internal-1");
    }
    @After public void finish() throws Exception { this.removeApplicationData(); }
    private static void remove(File file) { File[] children = file.listFiles(); if (children != null) for (File child : children) remove(child); assertTrue(file.delete()); }
    private void removeApplicationData() throws Exception {
        ProfileData.forget();
        for (File place : new File[] { this.context.getNoBackupFilesDir(), this.context.getFilesDir() }) { File[] files = place.listFiles(); if (files != null) for (File file : files) remove(file); }
        for (String store : ProfileData.stores) assertTrue(this.context.getSharedPreferences(store, Context.MODE_PRIVATE).edit().clear().commit());
        assertTrue(ProfileStorage.preferences(this.context).edit().clear().commit()); assertTrue(LibraryExchange.choice(this.context).edit().clear().commit());
    }
    private static byte[] library(int recordings) throws Exception { JSONObject store = LibraryDatabaseTest.library(recordings); store.getJSONObject("library").getJSONArray("records").getJSONObject(0).put("updatedAt", NEWER); return store.toString().getBytes(StandardCharsets.UTF_8); }
    private void put(String path, byte[] bytes) throws Exception { File file = new File(this.profile, path); file.getParentFile().mkdirs(); Files.write(file.toPath(), bytes); }
    private void earlier(String device) throws Exception {
        this.put("shravanam-profile.json", new JSONObject().put("format", "shravanam-profile").put("version", 1).put("id", "profile-7").put("state", "ready").put("device", device).toString().getBytes(StandardCharsets.UTF_8));
        this.put("library.json", library(3)); this.put("player/playback.json", "{\"version\":1,\"values\":{\"speed\":{\"type\":\"float\",\"value\":\"1.5\"}}}".getBytes(StandardCharsets.UTF_8));
    }
    private java.util.List<EarlierProfile.Found> all() throws Exception { return EarlierProfile.find(this.context, ProfileStorage.external(this.context, this.tree)); }
    private EarlierProfile.Found find() throws Exception { assertEquals(1, this.all().size()); return this.all().get(0); }
    private void take(EarlierProfile.Found found) throws Exception { EarlierProfile.take(this.context, found, new LibraryExchange(this.context, null, new KeyVault() { @Override public byte[] read() { return null; } @Override public void store(byte[] key) { } @Override public void remove() { } }, 1000), null); }
    private JSObject question() throws Exception { return EarlierProfile.question(this.context, this.all()); }
    private static JSObject there(JSObject question, int idx) throws Exception { return JSObject.fromJSONObject(question.getJSONArray("there").getJSONObject(idx)); }
    private int recordings() throws Exception { return new JSONObject(LibraryPlugin.readDocument(this.context, "library").getString("data")).getJSONObject("bindings").length(); }
    private String[] kept() { return this.context.getNoBackupFilesDir().list((place, name) -> name.startsWith("library.before-")); }
    private static void contents(File file, Map<String, String> result) throws Exception { File[] children = file.listFiles(); if (children == null) result.put(file.getPath(), FolderCrypto.hex(FolderCrypto.sha256(Files.readAllBytes(file.toPath())))); else for (File child : children) contents(child, result); }
    private static Map<String, String> folder() throws Exception { Map<String, String> result = new TreeMap<>(); contents(ReadOnlyDocuments.root, result); return result; }
    private static void assertFacts(int recordings, long changed, JSObject facts) throws Exception { assertEquals(recordings, facts.getInt("recordings")); assertEquals(changed, facts.getLong("changed")); }

    @Test public void theQuestionShowsBothLibrariesAndChangesNothing() throws Exception {
        Map<String, String> before = folder(); assertFalse(EarlierProfile.empty(this.context));
        JSObject question = this.question(), found = there(question, 0);
        assertEquals(PLACE, found.getString("folder")); assertTrue(found.getBoolean("own")); assertFacts(2, OLDER, question.getJSObject("here")); assertFacts(3, NEWER, found);
        assertEquals(2, this.recordings()); assertEquals(0, this.kept().length); assertEquals("", LibraryExchange.choice(this.context).getString("tree", "")); assertEquals(before, folder());
        ProfileData.forget(); assertTrue(ProfileData.ready(this.context)); assertEquals(2, this.recordings());
    }

    @Test public void afterTheAnswerTheFolderReplacesTheLibraryAndTheCurrentOneStays() throws Exception {
        Map<String, String> before = folder(); byte[] current = Files.readAllBytes(new File(ProfileData.home(this.context), "config.ini").toPath());
        this.take(this.find()); ProfileData.forget(); assertTrue(ProfileData.ready(this.context));
        assertEquals(3, this.recordings()); assertEquals(1.5f, ProfilePreferences.get(this.context, "shravanam.playback").getFloat("speed", 0), 0); assertEquals(before, folder());
        assertEquals(1, this.kept().length); File kept = new File(this.context.getNoBackupFilesDir(), this.kept()[0]); assertArrayEquals(current, Files.readAllBytes(new File(kept, "config.ini").toPath()));
        try (androidx.sqlite.SQLiteConnection database = new androidx.sqlite.driver.bundled.BundledSQLiteDriver().open(new File(kept, "shravanam.db").getAbsolutePath()); androidx.sqlite.SQLiteStatement row = database.prepare("SELECT count(*) FROM media")) { assertTrue(row.step()); assertEquals(2, row.getLong(0)); }
    }

    @Test public void changesThatTheFolderDidNotAcceptComeWithIt() throws Exception {
        this.earlier("another-device"); File kept = new File(this.context.getNoBackupFilesDir(), "profile-unsaved/" + FolderCrypto.hex(FolderCrypto.sha256("profile-7".getBytes(StandardCharsets.UTF_8))).substring(0, 32)); assertTrue(kept.mkdirs()); Files.write(new File(kept, "library.json").toPath(), library(5));
        EarlierProfile.Found found = this.find(); assertFacts(5, NEWER, there(this.question(), 0));
        this.take(found); ProfileData.forget(); assertTrue(ProfileData.ready(this.context)); assertEquals(5, this.recordings());
    }

    @Test public void aFailedReplacementLeavesTheCurrentLibrary() throws Exception {
        EarlierProfile.Found found = this.find(); this.put("player/playback.json", "{\"version\":".getBytes(StandardCharsets.UTF_8)); assertThrows(Exception.class, () -> this.take(found)); assertEquals(2, this.recordings());
        this.earlier(ProfileStorage.deviceKey(this.context)); this.put("library.json", LibraryDatabaseTest.store(new JSONObject().put("schemaVersion", 1).put("records", new org.json.JSONArray().put(new JSONObject().put("id", "x").put("kind", "unknown")))).toString().getBytes(StandardCharsets.UTF_8)); assertThrows(Exception.class, () -> this.take(found)); assertEquals(2, this.recordings());
        assertTrue(new File(this.profile, "library.json").delete()); assertThrows(Exception.class, () -> this.take(found)); assertEquals(2, this.recordings());
        assertEquals(0, this.kept().length); assertFalse(LibraryExchange.choice(this.context).getBoolean("earlier-answered", false));
        assertTrue(ProfilePreferences.get(this.context, "shravanam.playback").edit().putInt("backward", 25).commit()); ProfileData.save(); ProfileData.forget(); assertTrue(ProfileData.ready(this.context));
        assertEquals(2, this.recordings()); assertEquals(25, ProfilePreferences.get(this.context, "shravanam.playback").getInt("backward", 0));
    }

    @Test public void aLibraryFromThePhoneStorageOffersTheFolderUntilTheAnswer() throws Exception {
        this.context.getContentResolver().takePersistableUriPermission(this.tree, Intent.FLAG_GRANT_READ_URI_PERMISSION); assertTrue(EarlierProfile.remembered(this.context).isEmpty());
        assertTrue(ProfileStorage.preferences(this.context).edit().putBoolean("internal", true).commit());
        ReadOnlyDocuments.offline = true; assertTrue(EarlierProfile.remembered(this.context).isEmpty()); ReadOnlyDocuments.offline = false;
        for (int round = 0; round < 2; round++) assertFacts(3, NEWER, there(EarlierProfile.question(this.context, EarlierProfile.remembered(this.context)), 0));
        assertEquals(2, this.recordings()); EarlierProfile.answered(this.context); assertTrue(EarlierProfile.remembered(this.context).isEmpty());
    }

    private File copy(String name) throws Exception { File copy = new File(ReadOnlyDocuments.root, name); for (String path : new String[] { "shravanam-profile.json", "library.json", "player/playback.json" }) { File file = new File(copy, path); file.getParentFile().mkdirs(); Files.copy(new File(this.profile, path).toPath(), file.toPath()); } return copy; }
    private void replaced(EarlierProfile.Found found, int recordings) throws Exception { this.take(found); ProfileData.forget(); assertTrue(ProfileData.ready(this.context)); assertEquals(recordings, this.recordings()); assertEquals(1, this.kept().length); }

    @Test public void onlyTheOwnSingleLibraryNeedsNoQuestion() throws Exception {
        assertNotNull(EarlierProfile.certain(this.all())); this.copy("Second"); assertNull(EarlierProfile.certain(this.all())); assertNull(EarlierProfile.certain(new java.util.ArrayList<>()));
    }

    @Test public void theLibraryOfAnotherDeviceIsOffered() throws Exception {
        this.earlier("another-device"); assertNull(EarlierProfile.certain(this.all())); JSObject found = there(this.question(), 0);
        assertFalse(found.getBoolean("own")); assertFacts(3, NEWER, found); assertEquals(2, this.recordings()); this.replaced(this.find(), 3);
    }

    @Test public void aCopyUnderAnotherNameIsOffered() throws Exception {
        File renamed = this.copy("Старый телефон (1)"); remove(this.profile); JSONObject marker = new JSONObject(new String(Files.readAllBytes(new File(renamed, "shravanam-profile.json").toPath()), StandardCharsets.UTF_8)).put("backup", true); Files.write(new File(renamed, "shravanam-profile.json").toPath(), marker.toString().getBytes(StandardCharsets.UTF_8));
        assertNull(EarlierProfile.certain(this.all())); JSObject found = there(this.question(), 0); assertEquals("Старый телефон (1)", found.getString("folder")); assertFacts(3, NEWER, found); this.replaced(this.find(), 3);
    }

    @Test public void thePersonChoosesOneOfSeveralLibraries() throws Exception {
        File second = this.copy("Second"), damaged = this.copy("Shravanam-Damaged"); Files.write(new File(second, "library.json").toPath(), library(5)); Files.write(new File(damaged, "library.json").toPath(), new byte[] { 1, 2 });
        java.util.List<EarlierProfile.Found> all = this.all(); JSObject question = this.question(); assertEquals(3, all.size()); int chosen = -1;
        for (int idx = 0; idx < 3; idx++) { JSObject found = there(question, idx); String name = found.getString("folder"); assertEquals(!name.equals("Shravanam-Damaged"), found.getBoolean("readable")); if (name.equals("Second")) { chosen = idx; assertFacts(5, NEWER, found); } if (name.equals(PLACE)) assertFacts(3, NEWER, found); }
        assertEquals(2, this.recordings()); this.replaced(all.get(chosen), 5);
    }

    @Test public void aFolderWithOnlyADamagedLibrarySaysSo() throws Exception {
        this.put("library.json", new byte[] { 1, 2 }); Exception failure = assertThrows(Exception.class, this::question); assertTrue(failure.getMessage().contains(" / Не удалось прочитать прежнюю библиотеку")); assertEquals(2, this.recordings());
    }
}
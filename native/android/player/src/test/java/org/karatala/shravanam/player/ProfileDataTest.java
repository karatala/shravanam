package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import android.content.Context;
import android.content.SharedPreferences;
import android.util.AtomicFile;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 28)
public final class ProfileDataTest {
    private static final String DEVICE = "d0123456789abcdef0123456789abcdef";
    private static final class MemoryFolder implements ProfileData.Folder {
        final Map<String, byte[]> files = new ConcurrentHashMap<>();
        volatile boolean offline;
        @Override public byte[] read(String path) throws Exception { if (this.offline) throw new Exception("offline"); return this.files.get(path); }
        @Override public void write(String path, byte[] bytes) throws Exception { if (this.offline) throw new Exception("offline"); this.files.put(path, bytes); }
        String text(String path) { byte[] bytes = this.files.get(path); return bytes == null ? null : new String(bytes, StandardCharsets.UTF_8); }
        void put(String path, String text) { this.files.put(path, text.getBytes(StandardCharsets.UTF_8)); }
    }
    private Context context;

    @Before public void clean() throws Exception {
        this.context = RuntimeEnvironment.getApplication();
        this.removeApplicationData();
    }
    @After public void finish() throws Exception { this.stopApplication(); }
    /** Waits for running writes, then forgets the memory, as when Android ends the process. */
    private void stopApplication() throws Exception { ProfileStorage.writer.submit(() -> { }).get(); ProfileData.forget(); org.robolectric.util.ReflectionHelpers.setStaticField(ProfileStorage.class, "active", null); }
    private static void remove(File file) { File[] children = file.listFiles(); if (children != null) for (File child : children) remove(child); assertTrue(file.delete()); }
    /** The same state as after the app is removed and installed again. */
    private void removeApplicationData() throws Exception {
        this.stopApplication();
        for (File folder : new File[] { this.context.getNoBackupFilesDir(), this.context.getFilesDir() }) { File[] files = folder.listFiles(); if (files != null) for (File file : files) remove(file); }
        for (String store : ProfileData.stores) assertTrue(this.context.getSharedPreferences(store, Context.MODE_PRIVATE).edit().clear().commit());
        assertTrue(ProfileStorage.preferences(this.context).edit().clear().commit());
    }
    private void open(MemoryFolder folder, String key, String owner) throws Exception {
        assertTrue(ProfileStorage.preferences(this.context).edit().putString("profile-id", owner).commit());
        ProfileData.attach(this.context, folder, key, owner);
    }
    private static String library(String title) throws Exception {
        return new JSONObject().put("deviceId", DEVICE).put("library", new JSONObject().put("schemaVersion", 1).put("records", new JSONArray().put(title))).toString();
    }
    private String data(String name) throws Exception { return LibraryPlugin.readDocument(this.context, name).get("data").toString(); }
    private SharedPreferences playback() { return ProfilePreferences.get(this.context, "shravanam.playback"); }
    private void legacyLibrary(String text) throws Exception {
        AtomicFile file = new AtomicFile(new File(this.context.getNoBackupFilesDir(), "portable-library"));
        FileOutputStream output = file.startWrite();
        DataOutputStream data = new DataOutputStream(output);
        data.writeLong(7);
        data.write(text.getBytes(StandardCharsets.UTF_8));
        file.finishWrite(output);
    }
    private MemoryFolder filled() throws Exception {
        MemoryFolder folder = new MemoryFolder();
        this.open(folder, "folder-1", "profile-1");
        LibraryPlugin.writeDocument(this.context, "library", 0, library("Book"));
        LibraryPlugin.writeDocument(this.context, "schedule", 0, "{\"enabled\":true}");
        assertTrue(this.playback().edit().putLong("position.abc", 5000000000L).putFloat("speed", 1.5f).putInt("backward", 15).putBoolean("ended.abc", true).putString("last-media", "abc").putString("recent", "[{\"uri\":\"content://private\"}]").commit());
        ProfileData.save(this.context, false);
        return folder;
    }

    @Test public void aNewInstallationGetsTheLibraryPositionsAndSettingsBack() throws Exception {
        MemoryFolder folder = this.filled();
        this.removeApplicationData();
        this.open(folder, "folder-1", "profile-1");
        assertEquals(library("Book"), this.data("library"));
        assertEquals("{\"enabled\":true}", this.data("schedule"));
        assertEquals(5000000000L, this.playback().getLong("position.abc", 0));
        assertEquals(1.5f, this.playback().getFloat("speed", 0), 0);
        assertEquals(15, this.playback().getInt("backward", 0));
        assertTrue(this.playback().getBoolean("ended.abc", false));
        assertEquals("abc", this.playback().getString("last-media", ""));
    }
    @Test public void thereIsNoPrivateWorkingCopy() throws Exception {
        this.filled();
        assertFalse(new File(this.context.getNoBackupFilesDir(), "portable-library").exists());
        assertFalse(this.context.getSharedPreferences("shravanam.playback", Context.MODE_PRIVATE).contains("position.abc"));
    }
    @Test public void localFileAccessStaysOnTheDevice() throws Exception {
        MemoryFolder folder = this.filled();
        for (String path : folder.files.keySet()) assertFalse(folder.text(path).contains("content://"));
        assertTrue(this.playback().getString("recent", "").contains("content://private"));
        assertTrue(this.playback().getAll().containsKey("recent"));
    }
    @Test public void anOldVersionOfTheLibraryIsRefused() throws Exception {
        this.filled();
        long version = LibraryPlugin.documentVersion(this.context, "library");
        LibraryPlugin.writeDocument(this.context, "library", version, library("Second"));
        assertThrows(IllegalStateException.class, () -> LibraryPlugin.writeDocument(this.context, "library", version, library("Late")));
        assertEquals(library("Second"), this.data("library"));
    }
    @Test public void changesWaitOnTheDeviceWhileTheFolderIsNotAvailable() throws Exception {
        MemoryFolder folder = this.filled();
        folder.offline = true;
        LibraryPlugin.writeDocument(this.context, "library", LibraryPlugin.documentVersion(this.context, "library"), library("Newer"));
        assertTrue(this.playback().edit().putLong("position.abc", 6000).commit());
        assertThrows(Exception.class, () -> ProfileData.save(this.context, false));
        assertEquals("offline", ProfileData.failure());
        assertEquals(library("Book"), folder.text("library.json"));
        // Android ends the process before the folder returns.
        this.stopApplication();
        folder.offline = false;
        this.open(folder, "folder-1", "profile-1");
        assertEquals(library("Newer"), this.data("library"));
        assertEquals(6000, this.playback().getLong("position.abc", 0));
        ProfileData.save(this.context, false);
        assertEquals("", ProfileData.failure());
        assertEquals(library("Newer"), folder.text("library.json"));
        for (File file : new File(this.context.getNoBackupFilesDir(), "profile-unsaved").listFiles()) assertEquals(0, file.listFiles().length);
    }
    @Test public void anUnavailableFolderIsNotOpenedAsAnEmptyOne() throws Exception {
        MemoryFolder folder = this.filled();
        this.stopApplication();
        folder.offline = true;
        assertThrows(Exception.class, () -> this.open(folder, "folder-1", "profile-1"));
        assertFalse(this.playback().edit().putLong("position.abc", 1).commit());
        folder.offline = false;
        this.open(folder, "folder-1", "profile-1");
        assertEquals(5000000000L, this.playback().getLong("position.abc", 0));
    }
    @Test public void anotherDeviceGetsItsOwnNameForTheExchange() throws Exception {
        MemoryFolder folder = this.filled();
        this.removeApplicationData();
        folder.put("device.json", "{\"version\":1,\"device\":\"another\"}");
        this.open(folder, "folder-1", "profile-1");
        String device = new JSONObject(this.data("library")).getString("deviceId");
        assertTrue(device.matches("d[a-f0-9]{32}"));
        assertNotEquals(DEVICE, device);
    }
    @Test public void aDamagedLibraryIsNotReplacedByAnEmptyOne() throws Exception {
        MemoryFolder folder = this.filled();
        this.removeApplicationData();
        folder.put("library.json", "{\"deviceId\":");
        assertThrows(Exception.class, () -> this.open(folder, "folder-1", "profile-1"));
        assertEquals("{\"deviceId\":", folder.text("library.json"));
    }
    @Test public void dataOfTheFirstFolderVersionIsCarriedOver() throws Exception {
        MemoryFolder folder = new MemoryFolder();
        folder.put("library.json", library("Old copy"));
        folder.put("state.json", new JSONObject().put("version", 1).put("device", ProfileStorage.deviceKey(this.context)).put("stores", new JSONObject().put("shravanam.playback", new JSONObject().put("position.abc", new JSONObject().put("type", "long").put("value", "1000")))).toString());
        // That version kept newer data privately and copied it later.
        this.legacyLibrary(library("Newest"));
        assertTrue(this.context.getSharedPreferences("shravanam.playback", Context.MODE_PRIVATE).edit().putLong("position.abc", 2000).commit());
        AtomicFile state = new AtomicFile(new File(this.context.getNoBackupFilesDir(), "profile-copy.json"));
        FileOutputStream output = state.startWrite();
        output.write("{\"key\":\"folder-1\"}".getBytes(StandardCharsets.UTF_8));
        state.finishWrite(output);
        this.open(folder, "folder-1", "profile-1");
        ProfileData.save(this.context, false);
        assertEquals(library("Newest"), folder.text("library.json"));
        assertEquals(2000, this.playback().getLong("position.abc", 0));
        assertFalse(state.getBaseFile().exists());
        // A new installation has only the folder, so it reads the old combined file.
        MemoryFolder onlyFolder = new MemoryFolder();
        onlyFolder.put("library.json", folder.text("library.json"));
        onlyFolder.put("state.json", folder.text("state.json"));
        this.removeApplicationData();
        this.open(onlyFolder, "folder-1", "profile-1");
        assertEquals(1000, this.playback().getLong("position.abc", 0));
        ProfileData.save(this.context, false);
        assertTrue(onlyFolder.text("player/playback.json").contains("position.abc"));
    }
    @Test public void theFirstChoiceReceivesExistingData() throws Exception {
        this.legacyLibrary(library("Before"));
        assertTrue(this.context.getSharedPreferences("shravanam.playback", Context.MODE_PRIVATE).edit().putLong("position.abc", 3000).commit());
        assertEquals(library("Before"), this.data("library"));
        assertEquals(3000, this.playback().getLong("position.abc", 0));
        ProfileData.stage(this.context);
        ProfileStorage.useInternal(this.context);
        ProfileData.open(this.context, ProfileStorage.current(this.context));
        ProfileData.save(this.context, false);
        assertEquals(library("Before"), this.data("library"));
        assertEquals(3000, this.playback().getLong("position.abc", 0));
        assertTrue(new File(this.context.getFilesDir(), "Shravanam/player/playback.json").isFile());
        assertFalse(new File(this.context.getNoBackupFilesDir(), "portable-library").exists());
        assertTrue(new File(this.context.getNoBackupFilesDir(), "portable-library.old").exists());
    }
    @Test public void aTransferRefusesLibraryChangesAndKeepsNewPositions() throws Exception {
        MemoryFolder folder = this.filled();
        ProfileData.freeze(this.context);
        long version = LibraryPlugin.documentVersion(this.context, "library");
        assertThrows(IllegalStateException.class, () -> LibraryPlugin.writeDocument(this.context, "library", version, library("Lost")));
        assertTrue(this.playback().edit().putLong("position.abc", 7000).commit());
        MemoryFolder merged = new MemoryFolder();
        merged.files.putAll(folder.files);
        merged.put("library.json", library("Both"));
        this.open(merged, "folder-2", "profile-2");
        ProfileData.save(this.context, false);
        assertEquals(library("Both"), this.data("library"));
        assertEquals(7000, this.playback().getLong("position.abc", 0));
        assertTrue(merged.text("player/playback.json").contains("7000"));
        assertNull(merged.text("state.json"));
    }
}

package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import android.content.Context;
import android.content.SharedPreferences;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 28)
public final class ProfileCopyTest {
    private static final String DEVICE = "d0123456789abcdef0123456789abcdef";
    private static final class MemoryFolder implements ProfileCopy.Folder {
        final Map<String, byte[]> files = new HashMap<>();
        @Override public byte[] read(String path) { return this.files.get(path); }
        @Override public void write(String path, byte[] bytes) { this.files.put(path, bytes); }
        String text(String path) { return new String(this.files.get(path), StandardCharsets.UTF_8); }
        void put(String path, String text) { this.files.put(path, text.getBytes(StandardCharsets.UTF_8)); }
    }
    private Context context;

    @Before public void clean() throws Exception {
        this.context = RuntimeEnvironment.getApplication();
        this.removeApplicationData();
    }
    /** The same state as after the app is removed and installed again. */
    private void removeApplicationData() {
        File[] files = this.context.getNoBackupFilesDir().listFiles();
        if (files != null) for (File file : files) if (file.isFile()) assertTrue(file.delete());
        for (String store : new String[] { "shravanam.playback", "shravanam.listening", "shravanam-interface", "shravanam.folder" }) assertTrue(this.context.getSharedPreferences(store, Context.MODE_PRIVATE).edit().clear().commit());
    }
    private static String library(String device, String title) throws Exception {
        return new JSONObject().put("deviceId", device).put("library", new JSONObject().put("schemaVersion", 1).put("records", new org.json.JSONArray().put(title))).toString();
    }
    private String data(String name) throws Exception { return LibraryPlugin.readDocument(this.context, name).get("data").toString(); }
    private SharedPreferences playback() { return this.context.getSharedPreferences("shravanam.playback", Context.MODE_PRIVATE); }
    /** A folder that this device already filled. */
    private MemoryFolder filled() throws Exception {
        LibraryPlugin.writeDocument(this.context, "library", 0, library(DEVICE, "Book"));
        LibraryPlugin.writeDocument(this.context, "schedule", 0, "{\"enabled\":true}");
        assertTrue(this.playback().edit().putLong("position.abc", 5000000000L).putFloat("speed", 1.5f).putInt("backward", 15).putBoolean("ended.abc", true).putString("last-media", "abc").putString("recent", "[{\"uri\":\"content://private\"}]").commit());
        MemoryFolder folder = new MemoryFolder();
        ProfileCopy.attach(this.context, folder, "folder-1", "profile-1", true);
        // Nothing connects this test folder with ProfileStorage, so write it as the first choice does.
        java.lang.reflect.Method write = ProfileCopy.class.getDeclaredMethod("writeAll", Context.class, ProfileCopy.Folder.class, JSONObject.class);
        write.setAccessible(true);
        write.invoke(null, this.context, folder, ProfileCopy.state(this.context));
        return folder;
    }

    @Test public void aNewInstallationGetsTheLibraryPositionsAndSettingsBack() throws Exception {
        MemoryFolder folder = this.filled();
        this.removeApplicationData();
        assertFalse(ProfileCopy.hasLibrary(this.context));
        ProfileCopy.attach(this.context, folder, "folder-1", "profile-1", true);
        assertEquals(library(DEVICE, "Book"), this.data("library"));
        assertEquals("{\"enabled\":true}", this.data("schedule"));
        assertEquals(5000000000L, this.playback().getLong("position.abc", 0));
        assertEquals(1.5f, this.playback().getFloat("speed", 0), 0);
        assertEquals(15, this.playback().getInt("backward", 0));
        assertTrue(this.playback().getBoolean("ended.abc", false));
        assertEquals("abc", this.playback().getString("last-media", ""));
    }
    @Test public void localFileAccessIsNotWrittenToTheFolder() throws Exception {
        MemoryFolder folder = this.filled();
        for (String path : folder.files.keySet()) assertFalse(folder.text(path).contains("content://"));
    }
    @Test public void anotherDeviceGetsItsOwnNameForTheExchange() throws Exception {
        MemoryFolder folder = this.filled();
        folder.put("state.json", new JSONObject(folder.text("state.json")).put("device", "another").toString());
        this.removeApplicationData();
        ProfileCopy.attach(this.context, folder, "folder-1", "profile-1", true);
        String device = new JSONObject(this.data("library")).getString("deviceId");
        assertTrue(device.matches("d[a-f0-9]{32}"));
        assertNotEquals(DEVICE, device);
    }
    @Test public void aDamagedLibraryIsNotReplacedByAnEmptyOne() throws Exception {
        MemoryFolder folder = this.filled();
        folder.put("library.json", "{\"deviceId\":");
        this.removeApplicationData();
        assertThrows(Exception.class, () -> ProfileCopy.attach(this.context, folder, "folder-1", "profile-1", true));
        assertEquals("{\"deviceId\":", folder.text("library.json"));
        assertFalse(ProfileCopy.hasLibrary(this.context));
        assertNull(this.playback().getString("last-media", null));
    }
    @Test public void theSameFolderNeverReplacesNewerPrivateData() throws Exception {
        MemoryFolder folder = this.filled();
        LibraryPlugin.writeDocument(this.context, "library", 1, library(DEVICE, "Newer"));
        ProfileCopy.attach(this.context, folder, "folder-1", "profile-1", false);
        assertEquals(library(DEVICE, "Newer"), this.data("library"));
        // The person selects a copy of the same folder after the first one was lost.
        ProfileCopy.attach(this.context, folder, "folder-2", "profile-1", true);
        assertEquals(library(DEVICE, "Newer"), this.data("library"));
    }
    @Test public void aMergedFolderReplacesThePrivateLibrary() throws Exception {
        this.filled();
        MemoryFolder merged = new MemoryFolder();
        merged.put("library.json", library(DEVICE, "Both"));
        ProfileCopy.attach(this.context, merged, "folder-2", "profile-2", false);
        assertEquals(library(DEVICE, "Both"), this.data("library"));
    }
}

package org.karatala.shravanam.player;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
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
import java.nio.file.Files;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;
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
@Config(sdk = 28)
public final class ProfileDataTest {
    private static final String KEY = String.format("%064x", 0), SLEEP = "{\"defaultsVersion\":1,\"settings\":{\"firstMinutes\":20},\"speech\":{\"enabled\":true},\"markers\":{},\"timelineMarkers\":{\"" + KEY + "\":[{\"id\":\"x\",\"kind\":\"sleep\",\"time\":90,\"from\":60}]}}";
    /** The folder of an earlier version. It is only read. */
    private static final class EarlierFolder implements ProfileData.Folder {
        final Map<String, byte[]> files = new HashMap<>();
        boolean offline;
        @Override public byte[] read(String path) throws Exception { if (this.offline) throw new Exception("offline"); return this.files.get(path); }
        void put(String path, String text) { this.files.put(path, text.getBytes(StandardCharsets.UTF_8)); }
        void store(String name, Object... values) throws Exception { JSONObject saved = new JSONObject(); for (int idx = 0; idx < values.length; idx += 3) saved.put((String) values[idx], new JSONObject().put("type", values[idx + 1]).put("value", values[idx + 2])); this.put("player/" + name + ".json", new JSONObject().put("version", 1).put("values", saved).toString()); }
    }
    private Context context;

    @Before public void clean() throws Exception { this.context = RuntimeEnvironment.getApplication(); this.removeApplicationData(); }
    @After public void finish() throws Exception { this.removeApplicationData(); }
    private static void remove(File file) { File[] children = file.listFiles(); if (children != null) for (File child : children) remove(child); assertTrue(file.delete()); }
    /** The same state as after the app is removed and installed again. */
    private void removeApplicationData() throws Exception {
        ProfileData.forget();
        for (File folder : new File[] { this.context.getNoBackupFilesDir(), this.context.getFilesDir() }) { File[] files = folder.listFiles(); if (files != null) for (File file : files) remove(file); }
        for (String store : ProfileData.stores) assertTrue(this.context.getSharedPreferences(store, Context.MODE_PRIVATE).edit().clear().commit());
        assertTrue(ProfileStorage.preferences(this.context).edit().clear().commit());
    }
    private static EarlierFolder earlier() throws Exception {
        EarlierFolder folder = new EarlierFolder();
        folder.put("library.json", LibraryDatabaseTest.library(2).toString()); folder.put("schedule.json", "{\"enabled\":true}"); folder.put("webdav.json", "{\"url\":\"https://example.org/\"}");
        folder.store("playback", "position." + KEY, "long", "5000000000", "speed", "float", "1.5", "backward", "int", "20", "shuffle", "boolean", "true", "last-media", "string", KEY, "tape-rate." + KEY, "int", "900");
        folder.store("sleep", "state", "string", SLEEP); folder.store("queue", "queue", "string", "[]");
        folder.put("settings.json", "{\"version\":1,\"values\":{\"shravanam-ui-scale\":\"150\",\"shravanam-page-tabs\":\"[\\\"library\\\"]\"}}");
        return folder;
    }
    private void restart() throws Exception { ProfileData.forget(); assertTrue(ProfileData.ready(this.context)); }
    private JSONObject library() throws Exception { return new JSONObject(LibraryPlugin.readDocument(this.context, "library").getString("data")); }
    private SharedPreferences playback() { return ProfilePreferences.get(this.context, "shravanam.playback"); }
    private String privateText(String path) throws Exception { return new String(Files.readAllBytes(new File(ProfileData.home(this.context), path).toPath()), StandardCharsets.UTF_8); }
    private static JSONObject firstTitle(JSONObject store) throws Exception { JSONArray records = store.getJSONObject("library").getJSONArray("records"); for (int idx = 0; idx < records.length(); idx++) if (records.getJSONObject(idx).getString("kind").equals("media")) return records.getJSONObject(idx).getJSONObject("value"); throw new AssertionError("No recording"); }

    @Test public void dataOfTheEarlierFolderMovesOneTimeAndTheFolderStays() throws Exception {
        EarlierFolder folder = earlier(); Map<String, byte[]> before = new HashMap<>(folder.files);
        ProfileData.open(this.context, folder, "profile-1");
        for (int round = 0; round < 2; round++) {
            assertEquals(2, this.library().getJSONObject("bindings").length());
            assertEquals(5000000000L, this.playback().getLong("position." + KEY, 0)); assertEquals(1.5f, this.playback().getFloat("speed", 0), 0); assertEquals(20, this.playback().getInt("backward", 0)); assertTrue(this.playback().getBoolean("shuffle", false));
            assertEquals("{\"enabled\":true}", LibraryPlugin.readDocument(this.context, "schedule").getString("data"));
            JSONObject sleep = new JSONObject(ProfilePreferences.get(this.context, "shravanam.sleep").getString("state", "")); assertEquals(20, sleep.getJSONObject("settings").getInt("firstMinutes")); assertTrue(sleep.getJSONObject("timelineMarkers").has(KEY));
            assertEquals("150", ProfileData.values(SettingsFile.INTERFACE).get("shravanam-ui-scale"));
            this.restart();
        }
        assertEquals(before.keySet(), folder.files.keySet()); for (String path : before.keySet()) assertArrayEquals(before.get(path), folder.files.get(path));
        String settings = this.privateText("config.ini"); assertTrue(settings.startsWith("[Shared]\nSpeed=1.5\nSeekBack=20\nSeekForward=30\n")); assertFalse(settings.contains(KEY)); assertFalse(this.privateText("player/playback.json").contains("shuffle"));
        assertTrue(new File(ProfileData.home(this.context), "shravanam.db").isFile());
    }

    @Test public void theTextOfTheLibraryIsInMemoryOnlyWhileItIsUsed() throws Exception {
        ProfileData.open(this.context, earlier(), "profile-1"); String before = LibraryPlugin.readDocument(this.context, "library").getString("data"); long version = LibraryPlugin.documentVersion(this.context, "library");
        assertTrue(ProfileData.releaseLibrary()); assertFalse(ProfileData.holdsLibrary());
        assertEquals(2, ProfileData.ask(this.context, new JSONObject().put("type", "playable")).getJSONArray("media").length());
        assertTrue(ProfileData.ask(this.context, new JSONObject().put("type", "cover").put("key", KEY)).getString("cover").startsWith("data:image/png;base64,"));
        assertEquals(firstTitle(new JSONObject(before)).getString("title"), ProfileData.ask(this.context, new JSONObject().put("type", "title").put("key", KEY).put("queueId", "")).getJSONObject("shown").getString("title"));
        assertTrue(ProfileData.ask(this.context, new JSONObject().put("type", "pending")).isNull("pending"));
        assertFalse(ProfileData.holdsLibrary());
        assertEquals(before, LibraryPlugin.readDocument(this.context, "library").getString("data")); assertEquals(version, LibraryPlugin.documentVersion(this.context, "library")); assertTrue(ProfileData.holdsLibrary());
        assertTrue(ProfileData.releaseLibrary()); JSONObject changed = new JSONObject(before); firstTitle(changed).put("title", "New title").put("album", "New");
        LibraryPlugin.writeDocument(this.context, "library", version, changed.toString()); assertFalse(ProfileData.releaseLibrary());
        // The name of the playlist is not repeated in the notification, the same as in the Player.
        JSONObject shown = ProfileData.ask(this.context, new JSONObject().put("type", "title").put("key", KEY).put("queueId", "")).getJSONObject("shown"); assertEquals("title", shown.getString("title")); assertEquals("New", shown.getString("album"));
        ProfileData.ask(this.context, new JSONObject().put("type", "pending")); assertTrue(ProfileData.releaseLibrary());
        assertEquals("New title", firstTitle(this.library()).getString("title"));
        assertTrue(ProfileData.releaseLibrary()); remove(new File(ProfileData.home(this.context), "state/library.text")); assertThrows(java.io.IOException.class, this::library);
        this.restart(); assertEquals("New title", firstTitle(this.library()).getString("title"));
    }

    /** A second start uses the slow results of the first one; those of another installed version are not used. */
    @Test public void theNextStartUsesTheSlowResultsOfThisInstallation() throws Exception {
        ProfileData.open(this.context, earlier(), "profile-1"); String before = this.library().toString(); ProfileData.ask(this.context, new JSONObject().put("type", "pending"));
        File facts = new File(ProfileData.home(this.context), "state/opening-facts"); assertFalse(facts.exists());
        JSONObject store = this.library(); store.put("previous", new JSONObject().put("createdAt", 5).put("library", new JSONObject(store.getJSONObject("library").toString())));
        LibraryPlugin.writeDocument(this.context, "library", LibraryPlugin.documentVersion(this.context, "library"), store.toString()); ProfileData.ask(this.context, new JSONObject().put("type", "pending"));
        for (int round = 0; round < 3; round++) {
            this.restart(); assertEquals(new JSONObject(before).getJSONObject("library").toString(), this.library().getJSONObject("library").toString()); assertEquals(5, this.library().getJSONObject("previous").getInt("createdAt"));
            ProfileData.ask(this.context, new JSONObject().put("type", "pending")); String text = this.privateText("state/opening-facts"); assertTrue(text.contains("\"previous\":\"") && !text.startsWith("other"));
            if (round == 1) Files.write(facts.toPath(), ("other 1\n" + text.substring(text.indexOf('\n') + 1)).getBytes(StandardCharsets.UTF_8));
        }
    }

    private static JSONObject bookmark(String id, String mediaId) throws Exception { return new JSONObject().put("id", id).put("kind", "bookmark").put("updatedAt", 1700000000000L).put("value", new JSONObject().put("mediaId", mediaId).put("time", id.length()).put("label", id)); }
    private static JSONObject change(JSONObject store, JSONObject record) throws Exception { JSONObject change = new JSONObject(store.toString()); change.remove("library"); change.remove("previous"); return change.put("records", new JSONArray().put(record)).put("removed", new JSONArray()); }
    /** The tables keep a bookmark by its place, so after a restart it has a new ID and the same name. */
    private boolean hasBookmark(String label) throws Exception { JSONArray records = this.library().getJSONObject("library").getJSONArray("records"); for (int idx = 0; idx < records.length(); idx++) if (label.equals(records.getJSONObject(idx).getJSONObject("value").optString("label"))) return true; return false; }

    @Test public void aSmallChangeIsSavedAndAWrongOneIsReplacedByTheCompleteText() throws Exception {
        ProfileData.open(this.context, earlier(), "profile-1");
        for (String id : new String[] { "r-good", "r-wrong" }) {
            boolean good = id.equals("r-good"); JSONObject store = this.library(), before = new JSONObject(store.toString()), mark = bookmark(id, store.getJSONObject("bindings").getJSONObject(KEY).getString("mediaId")); store.getJSONObject("library").getJSONArray("records").put(mark);
            String previous = new JSONObject().put("createdAt", 5).put("library", before.getJSONObject("library")).toString();
            LibraryPlugin.writeDocument(this.context, "library", LibraryPlugin.documentVersion(this.context, "library"), store.toString(), new ProfileData.LibraryChange(good ? change(before, mark).toString() : "{", good ? previous : null));
            ProfileData.ask(this.context, new JSONObject().put("type", "pending"));
            if (good) assertEquals(5, new JSONObject(this.privateText("state/previous.json")).getInt("createdAt"));
            this.restart(); assertTrue(id, this.hasBookmark(id));
        }
        assertTrue(this.hasBookmark("r-good"));
    }

    @Test public void aFolderWithoutAccessOrWithADamagedLibraryIsNotOpenedAsAnEmptyOne() throws Exception {
        EarlierFolder folder = earlier(); folder.offline = true;
        assertThrows(Exception.class, () -> ProfileData.open(this.context, folder, "profile-1"));
        folder.offline = false; byte[] good = folder.files.get("library.json"); folder.put("library.json", "{\"deviceId\":");
        assertThrows(Exception.class, () -> ProfileData.open(this.context, folder, "profile-1"));
        assertFalse(ProfileData.ready(this.context));
        folder.files.put("library.json", good);
        ProfileData.open(this.context, folder, "profile-1");
        assertEquals(2, this.library().getJSONObject("bindings").length());
    }

    private static JSONObject comment(String original) throws Exception { return new JSONObject().put("id", "yt-comment-1").put("kind", "text").put("updatedAt", 1700000000000L).put("value", new JSONObject().put("targetId", "m-0").put("role", "comment").put("language", "").put("original", original).put("edited", JSONObject.NULL).put("cues", new JSONArray())); }
    private static EarlierFolder withRecords(JSONObject... added) throws Exception { EarlierFolder folder = earlier(); JSONObject store = LibraryDatabaseTest.library(2); for (JSONObject record : added) store.getJSONObject("library").getJSONArray("records").put(record); folder.put("library.json", store.toString()); return folder; }
    private int notMoved() throws Exception { return ProfileData.notMoved(this.context); }

    @Test public void aSavedCommentWithItsLinkMoves() throws Exception {
        ProfileData.open(this.context, withRecords(comment("@name\nThanks\n\nhttps://www.youtube.com/watch?v=00000000000&lc=Ugx-test")), "profile-1");
        assertEquals(2, this.library().getJSONObject("bindings").length()); assertEquals(0, this.notMoved()); ProfileData.forget();
        try (androidx.sqlite.SQLiteConnection database = new androidx.sqlite.driver.bundled.BundledSQLiteDriver().open(new File(ProfileData.home(this.context), "shravanam.db").getAbsolutePath()); androidx.sqlite.SQLiteStatement row = database.prepare("SELECT ext, author, text FROM comment")) {
            assertTrue(row.step()); assertEquals("Ugx-test", row.getText(0)); assertEquals("@name", row.getText(1)); assertEquals("Thanks", row.getText(2)); assertFalse(row.step());
        }
    }

    @Test public void aRecordThatCannotMoveIsCountedAndStaysInTheOldFile() throws Exception {
        JSONObject broken = comment("text"); broken.getJSONObject("value").put("cues", "none"); EarlierFolder folder = withRecords(broken); byte[] before = folder.files.get("library.json").clone();
        ProfileData.open(this.context, folder, "profile-1");
        for (int round = 0; round < 2; round++) { assertEquals(2, this.library().getJSONObject("bindings").length()); assertEquals(1, this.notMoved()); this.restart(); }
        assertArrayEquals(before, folder.files.get("library.json"));
    }

    @Test public void anUnknownPlayerValueIsLeftOutAndTheOthersMove() throws Exception {
        EarlierFolder folder = earlier(); folder.store("playback", "future", "double", "1.5", "backward", "int", "many", "speed", "float", "1.5", "position." + KEY, "long", "7000");
        ProfileData.open(this.context, folder, "profile-1");
        assertEquals(1.5f, this.playback().getFloat("speed", 0), 0); assertEquals(7000, this.playback().getLong("position." + KEY, 0)); assertFalse(this.playback().contains("future")); assertEquals(15, this.playback().getInt("backward", 15));
    }

    @Test public void aMoveWorksAgainAfterAFailedOne() throws Exception {
        EarlierFolder folder = earlier(); byte[] good = folder.files.get("library.json"); File next = new File(ProfileData.home(this.context).getPath() + ".new");
        // The library has the right form, but no record of it can be read, so the work stops after the new folder was made.
        folder.put("library.json", LibraryDatabaseTest.store(new JSONObject().put("schemaVersion", 1).put("records", new JSONArray().put(new JSONObject().put("id", "x").put("kind", "unknown")))).toString()); Map<String, byte[]> before = new HashMap<>(folder.files);
        assertThrows(Exception.class, () -> ProfileData.open(this.context, folder, "profile-1"));
        assertTrue(new File(next, "shravanam.db").isFile()); assertFalse(ProfileData.ready(this.context));
        for (String path : before.keySet()) assertArrayEquals(before.get(path), folder.files.get(path));
        for (String path : new String[] { "shravanam.db", "shravanam.db-journal", "shravanam.db-wal", "covers/old.png", "state/library.json" }) Files.write(new File(next, path).toPath(), new byte[] { 1, 2, 3 });
        folder.files.put("library.json", good);
        ProfileData.open(this.context, folder, "profile-1");
        assertEquals(2, this.library().getJSONObject("bindings").length()); assertFalse(next.exists()); assertFalse(new File(ProfileData.home(this.context), "covers/old.png").exists());
    }

    @Test public void changesThatTheEarlierFolderDidNotAcceptAreNewer() throws Exception {
        File kept = new File(this.context.getNoBackupFilesDir(), "profile-unsaved/" + FolderCrypto.hex(FolderCrypto.sha256("profile-1".getBytes(StandardCharsets.UTF_8))).substring(0, 32)); assertTrue(kept.mkdirs());
        Files.write(new File(kept, "library.json").toPath(), LibraryDatabaseTest.library(5).toString().getBytes(StandardCharsets.UTF_8));
        ProfileData.open(this.context, earlier(), "profile-1");
        assertEquals(5, this.library().getJSONObject("bindings").length());
    }

    @Test public void privateDataWithoutAFolderMovesToo() throws Exception {
        AtomicFile file = new AtomicFile(new File(this.context.getNoBackupFilesDir(), "portable-library")); FileOutputStream output = file.startWrite(); DataOutputStream data = new DataOutputStream(output);
        data.writeLong(7); data.write(LibraryDatabaseTest.library(1).toString().getBytes(StandardCharsets.UTF_8)); file.finishWrite(output);
        assertTrue(this.playback().edit().putLong("position." + KEY, 3000).putInt("forward", 45).putString("recent", "[{\"uri\":\"content://private\"}]").commit());
        assertEquals(1, this.library().getJSONObject("bindings").length());
        ProfileData.open(this.context, null);
        assertEquals(1, this.library().getJSONObject("bindings").length()); assertEquals(3000, this.playback().getLong("position." + KEY, 0)); assertEquals(45, this.playback().getInt("forward", 0));
        assertTrue(this.playback().getString("recent", "").contains("content://private")); assertFalse(this.privateText("player/playback.json").contains("content://"));
        assertTrue(file.getBaseFile().exists());
    }

    @Test public void changesOfTheLibraryAndSettingsStay() throws Exception {
        ProfileData.open(this.context, earlier(), "profile-1");
        JSONObject store = this.library(); firstTitle(store).put("title", "New title"); long version = LibraryPlugin.documentVersion(this.context, "library");
        LibraryPlugin.writeDocument(this.context, "library", version, store.toString());
        assertThrows(LibraryChanged.class, () -> LibraryPlugin.writeDocument(this.context, "library", version, store.toString()));
        assertTrue(this.playback().edit().putFloat("speed", 1.1f).putString("notification-buttons", "{\"left\":\"back\"}").putLong("position." + KEY, 7000).commit());
        assertTrue(ProfilePreferences.get(this.context, "video-captions").edit().putString("languages", "[\"ru\"]").putString("m-0", "off").commit());
        ProfileData.save(); assertEquals("", ProfileData.failure());
        this.restart();
        assertEquals("New title", firstTitle(this.library()).getString("title")); assertEquals(1.1f, this.playback().getFloat("speed", 0), 0); assertEquals("{\"left\":\"back\"}", this.playback().getString("notification-buttons", "")); assertEquals(7000, this.playback().getLong("position." + KEY, 0));
        assertEquals("[\"ru\"]", ProfilePreferences.get(this.context, "video-captions").getString("languages", "")); assertEquals("off", ProfilePreferences.get(this.context, "video-captions").getString("m-0", ""));
    }

    @Test public void aChangeWaitsWhileOtherDevicesAreJoinedAndIsThenRefused() throws Exception {
        ProfileData.open(this.context, earlier(), "profile-1");
        JSONObject store = this.library(), next = new JSONObject(store.toString()); firstTitle(next).put("title", "Joined"); long version = LibraryPlugin.documentVersion(this.context, "library");
        java.util.concurrent.CountDownLatch started = new java.util.concurrent.CountDownLatch(1), finish = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.FutureTask<JSONObject> work = new java.util.concurrent.FutureTask<>(() -> ProfileData.withLibrary(this.context, true, (database, settings) -> { started.countDown(); finish.await(); return new JSONObject().put("store", next.toString()); }));
        new Thread(work).start(); assertTrue(started.await(10, TimeUnit.SECONDS));
        java.util.concurrent.FutureTask<Boolean> late = new java.util.concurrent.FutureTask<>(() -> { try { LibraryPlugin.writeDocument(this.context, "library", version, store.toString()); return false; } catch (LibraryChanged changed) { return true; } });
        new Thread(late).start(); assertThrows(java.util.concurrent.TimeoutException.class, () -> late.get(300, TimeUnit.MILLISECONDS));
        finish.countDown(); work.get(10, TimeUnit.SECONDS); assertTrue(late.get(10, TimeUnit.SECONDS));
        assertEquals("Joined", firstTitle(this.library()).getString("title"));
    }

    @Test public void settingsWithoutTheCoversSectionGiveTheDefaultAndACoverChangeIsSaved() throws Exception {
        ProfileData.open(this.context, earlier(), "profile-1"); this.restart();
        assertFalse(this.privateText("config.ini").contains("[Covers]"));
        assertEquals("720", YouTubeLibraryMetadata.coverQuality()); assertTrue(ProfileData.values("unknown-store").isEmpty()); assertFalse(ProfileData.edit("unknown-store", false, java.util.Collections.singletonMap("Name", "value")));
        assertTrue(ProfileData.edit("covers", false, java.util.Collections.singletonMap("Quality", "max"))); ProfileData.save(); this.restart();
        assertTrue(this.privateText("config.ini").contains("[Covers]\nQuality=max\n")); assertEquals("max", YouTubeLibraryMetadata.coverQuality());
        assertTrue(this.library().getJSONObject("library").getJSONArray("records").length() > 0);
    }

    @Test public void theSettingsCopyHasNoSecretsAndReturnsTheSettings() throws Exception {
        ProfileData.open(this.context, earlier(), "profile-1");
        Map<String, Object> interfaceValues = new HashMap<>(ProfileData.values(SettingsFile.INTERFACE)); interfaceValues.put("shravanam-access-token", "abc"); interfaceValues.put("shravanam-place", "content://tree/1"); interfaceValues.put("shravanam-form", "{\"password\":\"four words\"}");
        ProfileData.edit(SettingsFile.INTERFACE, true, interfaceValues); ProfileData.edit("sync", false, java.util.Collections.singletonMap("DeviceName", "Phone"));
        ProfileData.edit("cache", false, java.util.Collections.singletonMap("KeepDays", "30")); ProfileData.edit("trash", false, java.util.Collections.singletonMap("KeepDays", "7")); assertEquals(7, StorageCleanup.trashDays());
        String text = SettingsFile.copy(ProfileData.settings(), "device-1", 1700000000000L);
        for (String secret : new String[] { "abc", "content:", "four words", "example.org", "Phone", KEY }) assertFalse(secret, text.contains(secret));
        assertTrue(text.endsWith("\nChanged=1700000000000\n"));
        assertNull(SettingsFile.readCopy(text.substring(0, text.length() - 25)));
        this.removeApplicationData(); ProfileData.open(this.context, null);
        SettingsFile.Copy copy = SettingsFile.readCopy(text); assertEquals("device-1", copy.device); assertEquals(1700000000000L, copy.changed); assertEquals("[Shared]\nSpeed=1.5\nSeekBack=20\nSeekForward=30\n", copy.shared);
        ProfileData.restoreSettings(copy.sections); ProfileData.save(); this.restart();
        assertEquals("30", ProfileData.values("cache").get("KeepDays")); assertEquals(7, StorageCleanup.trashDays());
        assertEquals(1.5f, this.playback().getFloat("speed", 0), 0); assertTrue(this.playback().getBoolean("shuffle", false)); assertEquals("150", ProfileData.values(SettingsFile.INTERFACE).get("shravanam-ui-scale"));
        assertEquals(20, new JSONObject(ProfilePreferences.get(this.context, "shravanam.sleep").getString("state", "")).getJSONObject("settings").getInt("firstMinutes"));
    }
}

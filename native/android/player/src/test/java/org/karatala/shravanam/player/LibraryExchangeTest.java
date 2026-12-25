package org.karatala.shravanam.player;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import com.getcapacitor.JSObject;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public final class LibraryExchangeTest {
    private static final String PASSWORD = "four words for test";
    /** The library folder on a disk. Each write gives another time, as a real change later does. */
    private static final class DiskFolder implements SharedFolder {
        final File root; int writes; private long clock = 1700000000000L;
        DiskFolder(File root) { this.root = root; }
        File file(String folder, String name) { return new File(this.root, folder + "/" + name); }
        @Override public void check() throws Exception { if (!this.root.isDirectory()) throw new java.io.IOException("offline"); }
        @Override public Map<String, Item> list(String folder) { Map<String, Item> result = new LinkedHashMap<>(); File[] files = new File(this.root, folder).listFiles(); if (files != null) for (File file : files) result.put(file.getName(), new Item(file.length(), file.lastModified())); return result; }
        @Override public InputStream open(String folder, String name) throws Exception { File file = this.file(folder, name); return file.isFile() ? new FileInputStream(file) : null; }
        @Override public Item write(String folder, String name, long size, Content content) throws Exception {
            File file = this.file(folder, name); file.getParentFile().mkdirs(); try (OutputStream output = new FileOutputStream(file)) { content.write(output); }
            assertEquals(size, file.length()); this.writes++; assertTrue(file.setLastModified(this.clock += 2000)); return new Item(file.length(), file.lastModified());
        }
        @Override public void remove(String folder, String name) { this.file(folder, name).delete(); }
    }
    private static final class MemoryVault implements KeyVault { byte[] key; @Override public byte[] read() { return this.key; } @Override public void store(byte[] key) { this.key = key; } @Override public void remove() { this.key = null; } }
    /** The real player needs the main thread, which waits for the test. */
    private final class FakePlayer implements LibraryExchange.Player {
        boolean paused = true; int projected; JSONArray files = new JSONArray(); final List<String> attached = new ArrayList<>();
        @Override public void collect() { }
        @Override public BackgroundPlayback.Sample capture() { return new BackgroundPlayback.Sample(new JSObject().put("currentId", JSONObject.NULL).put("revision", "r1"), this.paused); }
        @Override public void project(BackgroundPlayback.Sample playback) { this.projected++; }
        @Override public boolean apply(JSONObject settings) throws Exception { return this.paused && ProfilePreferences.get(LibraryExchangeTest.this.context, "shravanam.playback").edit().putFloat("speed", (float) settings.getDouble("speed")).putInt("backward", settings.getInt("backward")).putInt("forward", settings.getInt("forward")).commit(); }
        @Override public JSONArray files() { return this.files; }
        @Override public void attach(JSONObject recording, File file, String extension) throws Exception { this.attached.add(recording.getString("mediaId") + ":" + extension + ":" + new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8)); }
    }
    @Rule public final TemporaryFolder folders = new TemporaryFolder();
    private Context context;
    private DiskFolder folder;
    private FakePlayer player;
    private MemoryVault vault;

    @Before public void prepare() throws Exception { this.context = RuntimeEnvironment.getApplication(); this.folder = new DiskFolder(this.folders.newFolder("shared")); this.install(2); }
    @After public void finish() throws Exception { this.removeApplicationData(); }
    private static void remove(File file) { File[] children = file.listFiles(); if (children != null) for (File child : children) remove(child); assertTrue(file.delete()); }
    private void removeApplicationData() throws Exception {
        ProfileData.forget();
        for (File place : new File[] { this.context.getNoBackupFilesDir(), this.context.getFilesDir() }) { File[] files = place.listFiles(); if (files != null) for (File file : files) remove(file); }
        for (String store : ProfileData.stores) assertTrue(this.context.getSharedPreferences(store, Context.MODE_PRIVATE).edit().clear().commit());
        assertTrue(ProfileStorage.preferences(this.context).edit().clear().commit());
    }
    /** A new installation with some recordings. */
    private void install(int recordings) throws Exception {
        this.removeApplicationData(); this.player = new FakePlayer(); this.vault = new MemoryVault();
        byte[] library = LibraryDatabaseTest.library(recordings).toString().getBytes(StandardCharsets.UTF_8);
        ProfileData.open(this.context, path -> recordings > 0 && path.equals("library.json") ? library : null, "profile-1");
    }
    private LibraryExchange exchange() throws Exception { return new LibraryExchange(this.context, this.player, this.vault, 100000); }
    /** The real owner of the exchange and of downloads starts with the packaged rules of the application. */
    @Test public void packagedRulesStart() throws Exception {
        assertNotNull(new LibraryPlayer(this.context));
        BackgroundRuntime rules = new BackgroundRuntime(this.context);
        assertTrue(rules.userCommand(command("clear-completed")));
        assertTrue(rules.feeds(new JSONObject().put("store", JSONObject.NULL).put("deviceId", "d00000000000000000000000000000001").put("action", command("due")).put("now", 1700000000000L)).has("state"));
    }
    @Test public void packagedRulesChooseOldFiles() throws Exception {
        long now = 1700000000000L, day = 86400000L; JSONArray cache = new JSONArray();
        for (long[] file : new long[][] { { 10, 20, 0 }, { 10, 20, 1 }, { 60, 3, 0 }, { 60, 1, 0 } }) cache.put(new JSONObject().put("id", "f" + cache.length()).put("bytes", file[0]).put("used", now - file[1] * day).put("busy", file[2] == 1));
        JSONArray trash = new JSONArray().put(new JSONObject().put("id", "old").put("trashedAt", now - 8 * day)).put(new JSONObject().put("id", "new").put("trashedAt", now - 6 * day));
        JSONObject old = new BackgroundRuntime(this.context).storage(new JSONObject().put("cache", cache).put("trash", trash).put("keepDays", 14).put("limitBytes", 100).put("trashDays", 7).put("now", now));
        assertEquals("[0,2]", old.getJSONArray("cache").toString()); assertEquals("[\"old\"]", old.getJSONArray("trash").toString());
    }
    private static JSONObject command(String type) throws Exception { return new JSONObject().put("type", type); }
    private LibraryExchange opened(String device) throws Exception {
        LibraryExchange exchange = this.exchange(); exchange.setFolder(this.folder); exchange.request(command("settings").put("device", device).put("minutes", 0));
        String status = exchange.state().getString("status");
        if (status.equals("new")) assertTrue(exchange.request(command("set-password").put("password", PASSWORD).put("remember", true)).getString("recoveryKey").length() > 50);
        else if (status.equals("locked")) exchange.request(command("unlock").put("password", PASSWORD).put("remember", true));
        return exchange;
    }
    private static JSONObject synced(LibraryExchange exchange) throws Exception { JSONObject state = exchange.request(command("sync")); assertEquals("[]", state.getJSONArray("problems").toString()); assertEquals("open", state.getString("status")); return state; }
    private byte[] key() throws Exception { return FolderCrypto.open(Files.readAllBytes(this.folder.file("sync", FolderKey.NAME).toPath()), PASSWORD); }
    private String text(String name) throws Exception { return new String(Files.readAllBytes(this.folder.file("sync", name).toPath()), StandardCharsets.UTF_8); }
    private int media() throws Exception { JSONObject document = LibraryPlugin.readDocument(this.context, "library"); if (document.isNull("data")) return 0; JSONArray records = new JSONObject(document.getString("data")).getJSONObject("library").getJSONArray("records"); int count = 0; for (int idx = 0; idx < records.length(); idx++) if ("media".equals(records.getJSONObject(idx).getString("kind"))) count++; return count; }
    /** Writes the library of another device, as the desktop does. */
    private void otherDevice(String name, int recordings) throws Exception {
        try (LibraryDatabase database = new LibraryDatabase(this.context, this.folders.newFolder())) {
            database.call(new JSONObject().put("type", "convert").put("store", LibraryDatabaseTest.library(recordings).toString()).put("sleeps", new JSONObject()).put("tapeRates", new JSONObject()).put("settings", LibraryDatabaseTest.settings()));
            byte[] encrypted = FolderCrypto.encrypt(this.key(), database.snapshot(LibraryDatabaseTest.settings()), "sync/library"); this.folder.write("sync", name + ".db", encrypted.length, output -> output.write(encrypted));
        }
    }
    private void sharedFile(String place, String name, double time, byte[] data) throws Exception { byte[] encrypted = FolderCrypto.encrypt(this.key(), FolderCrypto.join(ByteBuffer.allocate(8).putDouble(time).array(), data), place + "/" + name); this.folder.write(place, name, encrypted.length, output -> output.write(encrypted)); }

    @Test public void theLibraryIsEncryptedAndTheSettingsAreReadable() throws Exception {
        LibraryExchange exchange = this.opened("phone"); synced(exchange);
        byte[] snapshot = FolderCrypto.decrypt(this.key(), Files.readAllBytes(this.folder.file("sync", "phone.db").toPath()), "sync/library"); assertTrue(new String(snapshot, 0, 15, StandardCharsets.US_ASCII).startsWith("SQLite format 3"));
        assertEquals(2, this.folder.list("covers").size()); String settings = this.text("phone.ini"); assertTrue(settings.startsWith("[Shared]\nSpeed=")); assertTrue(settings.contains("[Copy]\n")); assertFalse(settings.contains(PASSWORD));
        for (String word : new String[] { "Password", "Token", "Cookie", "content://" }) assertFalse(settings.contains(word));
        int writes = this.folder.writes; synced(exchange); assertEquals(writes, this.folder.writes);
    }

    @Test public void anotherDeviceAndThisOneGetTheSameLibrary() throws Exception {
        LibraryExchange exchange = this.opened("phone"); synced(exchange); this.otherDevice("computer", 4);
        this.player.paused = false; assertTrue(synced(exchange).getBoolean("waitingForPause")); assertEquals(2, this.media());
        this.player.paused = true; assertFalse(synced(exchange).getBoolean("waitingForPause")); assertEquals(4, this.media()); assertEquals(1, this.player.projected);
        Files.write(this.folder.file("sync", "tablet.db").toPath(), new byte[] { 1, 2, 3 });
        assertTrue(exchange.request(command("sync")).getJSONArray("problems").getString(0).contains("sync/tablet.db")); assertEquals(4, this.media());
    }

    @Test public void aWebDavServerIsUsedAsTheFolder() throws Exception {
        DavFolderTest.Server server = new DavFolderTest.Server(); server.folder(server.password).connect();
        LibraryExchange exchange = this.exchange(); exchange.setFolder(server.folder(server.password)); exchange.request(command("settings").put("device", "phone").put("minutes", 0));
        assertEquals("new", exchange.state().getString("status")); exchange.request(command("set-password").put("password", PASSWORD).put("remember", false)); synced(exchange);
        assertTrue(server.files.keySet().toString(), server.files.keySet().containsAll(java.util.Arrays.asList("/dav/Shravanam/sync/library.key", "/dav/Shravanam/sync/phone.db", "/dav/Shravanam/sync/phone.ini")));
        for (Map.Entry<String, byte[]> file : server.files.entrySet()) if (!file.getKey().endsWith(".ini")) assertFalse(new String(file.getValue(), StandardCharsets.ISO_8859_1).contains("SQLite"));
        int before = server.requests.size(); synced(exchange); assertTrue(server.requests.subList(before, server.requests.size()).stream().allMatch(request -> request.startsWith("PROPFIND") || request.startsWith("GET")));
        // A phone without a connection is usual: no problem is shown, and a background task is complete.
        server.offline = true; assertTrue(exchange.sync()); assertEquals("unavailable", exchange.state().getString("status")); assertEquals("[]", exchange.state().getJSONArray("problems").toString());
        server.offline = false; server.password = "another"; assertTrue(exchange.sync()); assertEquals("signed-out", exchange.state().getString("status"));
        // A new installation gets the settings and then the library from the server.
        server.password = "app password"; this.install(0); exchange = this.exchange(); assertTrue(exchange.restoreSettings(server.folder(server.password))); exchange.setFolder(server.folder(server.password));
        exchange.request(command("unlock").put("password", PASSWORD).put("remember", false)); synced(exchange); assertEquals(2, this.media());
    }

    @Test public void aNewInstallationGetsEverythingBack() throws Exception {
        assertTrue(ProfilePreferences.get(this.context, "shravanam.playback").edit().putFloat("speed", 1.75f).putInt("forward", 45).putBoolean("shuffle", true).commit()); ProfileData.edit(SettingsFile.INTERFACE, false, Collections.singletonMap("shravanam-ui-scale", "150"));
        synced(this.opened("my phone"));
        this.install(0); assertEquals(0, this.media());
        LibraryExchange exchange = this.exchange(); assertTrue(exchange.restoreSettings(this.folder));
        for (int round = 0; round < 2; round++) {
            assertEquals(1.75f, ProfilePreferences.get(this.context, "shravanam.playback").getFloat("speed", 0), 0); assertEquals(45, ProfilePreferences.get(this.context, "shravanam.playback").getInt("forward", 0)); assertTrue(ProfilePreferences.get(this.context, "shravanam.playback").getBoolean("shuffle", false));
            assertEquals("150", ProfileData.values(SettingsFile.INTERFACE).get("shravanam-ui-scale")); assertEquals("my phone", ProfileData.values("sync").get("DeviceName"));
            ProfileData.forget(); assertTrue(ProfileData.ready(this.context));
        }
        exchange = this.exchange(); assertFalse(exchange.restoreSettings(this.folder)); exchange.setFolder(this.folder); assertEquals("locked", exchange.state().getString("status")); assertEquals(0, this.media());
        exchange.request(command("unlock").put("password", PASSWORD).put("remember", true)); synced(exchange);
        assertEquals(2, this.media()); assertEquals(2, new File(ProfileData.home(this.context), "covers").list().length);
    }

    @Test public void theLaterChangeOfSpeedAndSeekStepsWins() throws Exception {
        LibraryExchange exchange = this.opened("phone"); synced(exchange); long later = System.currentTimeMillis() + 60000;
        String other = SettingsFile.copy(SettingsFile.parse("[Shared]\nSpeed=2\nSeekBack=5\nSeekForward=60\n"), "other", later); this.folder.write("sync", "computer.ini", other.length(), output -> output.write(other.getBytes(StandardCharsets.UTF_8)));
        synced(exchange); assertEquals(2f, ProfilePreferences.get(this.context, "shravanam.playback").getFloat("speed", 0), 0); assertEquals(60, ProfilePreferences.get(this.context, "shravanam.playback").getInt("forward", 0));
        assertTrue(this.text("phone.ini").startsWith("[Shared]\nSpeed=2\nSeekBack=5\nSeekForward=60\n"));
        int writes = this.folder.writes; synced(exchange); assertEquals(writes, this.folder.writes);
    }

    @Test public void settingsAreCopiedBeforeThePasswordIsSet() throws Exception {
        LibraryExchange exchange = this.exchange(); exchange.setFolder(this.folder); JSONObject state = exchange.request(command("sync"));
        assertEquals("new", state.getString("status")); assertEquals(Collections.singleton(state.getString("device") + ".ini"), this.folder.list("sync").keySet());
    }

    @Test public void coversFollowTheLaterChange() throws Exception {
        LibraryExchange exchange = this.opened("phone"); synced(exchange); String[] names = new File(ProfileData.home(this.context), "covers").list(); byte[] cover = Files.readAllBytes(new File(ProfileData.home(this.context), "covers/" + names[0]).toPath());
        byte[] changed = FolderCrypto.join(cover, new byte[] { 7 }); double later = System.currentTimeMillis() + 60000;
        this.sharedFile("covers", names[0], later, changed); this.sharedFile("covers", names[1], later, new byte[0]); synced(exchange);
        assertArrayEquals(changed, Files.readAllBytes(new File(ProfileData.home(this.context), "covers/" + names[0]).toPath())); assertFalse(new File(ProfileData.home(this.context), "covers/" + names[1]).exists());
        int writes = this.folder.writes; synced(exchange); assertEquals(writes, this.folder.writes);
    }

    @Test public void audioIsCopiedAndComesBack() throws Exception {
        LibraryExchange exchange = this.opened("phone"); File audio = this.folders.newFile("talk.mp3"); Files.write(audio.toPath(), "sound of a talk".getBytes(StandardCharsets.UTF_8)); String url = "https://www.youtube.com/watch?v=00000000000";
        this.player.files = new JSONArray().put(LibraryPlayer.entry(String.format("%064x", 0), "Запись 0", "downloaded", false, "ready", audio.getPath(), audio.length()).put("url", url).put("quality", JSONObject.NULL));
        JSONObject state = synced(exchange).getJSONObject("media"); assertEquals(1, state.getJSONArray("available").length()); assertEquals(0, state.getJSONArray("copies").length());
        String media = state.getJSONArray("available").getJSONObject(0).getString("mediaId"); exchange.request(command("copy-media").put("mediaId", media)); exchange.waitForCopies();
        state = exchange.state().getJSONObject("media"); assertEquals("", state.getString("problem")); JSONObject copy = state.getJSONArray("copies").getJSONObject(0); assertTrue(copy.getBoolean("here"));
        ByteArrayOutputStream opened = new ByteArrayOutputStream(); FolderCrypto.decrypt(this.key(), new ByteArrayInputStream(Files.readAllBytes(this.folder.file("media", copy.getString("name")).toPath())), opened, "media"); assertEquals("sound of a talk", new String(opened.toByteArray(), StandardCharsets.UTF_8));
        this.player.files = new JSONArray(); assertTrue(audio.delete()); state = synced(exchange).getJSONObject("media"); assertFalse(state.getJSONArray("copies").getJSONObject(0).getBoolean("here"));
        exchange.request(command("restore-media").put("name", copy.getString("name"))); exchange.waitForCopies();
        assertEquals("", exchange.state().getJSONObject("media").getString("problem")); assertEquals(Collections.singletonList(media + ":mp3:sound of a talk"), this.player.attached);
        exchange.request(command("remove-media").put("name", "../sync/library.key")); assertTrue(this.folder.file("media", copy.getString("name")).isFile());
        assertEquals(0, exchange.request(command("remove-media").put("name", copy.getString("name"))).getJSONObject("media").getJSONArray("copies").length()); assertFalse(this.folder.file("media", copy.getString("name")).exists());
    }

    @Test public void copiesOfDeletedRecordingsLeaveTheFolder() throws Exception {
        MediaCopies copies = new MediaCopies(this.context, this.player); File media = this.folder.file("media", "yt-one.mp3"); media.getParentFile().mkdirs();
        for (String name : new String[] { "yt-one.mp3", "yt-two.mp3", "yt-one.txt" }) Files.write(this.folder.file("media", name).toPath(), new byte[] { 1 });
        copies.removeDeleted(this.folder, new java.util.HashSet<>(java.util.Arrays.asList("yt-one", "yt-none")));
        assertFalse(media.exists()); assertTrue(this.folder.file("media", "yt-two.mp3").isFile()); assertTrue(this.folder.file("media", "yt-one.txt").isFile());
    }

    @Test public void theEarlierFolderReplacesOnlyTheDataOfANewInstallation() throws Exception {
        this.install(0); byte[] library = LibraryDatabaseTest.library(3).toString().getBytes(StandardCharsets.UTF_8);
        ProfileData.adopt(this.context, path -> path.equals("library.json") ? library : null, "earlier"); ProfileData.forget(); assertTrue(ProfileData.ready(this.context)); assertEquals(3, this.media());
        String[] kept = this.context.getNoBackupFilesDir().list((place, name) -> name.startsWith("library.before-")); assertNotNull(kept); assertEquals(1, kept.length);
    }
}

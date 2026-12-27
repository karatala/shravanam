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
        @Override public String id() { return this.root.getPath(); }
        @Override public Item move(String folder, String from, String to) throws Exception { Files.move(this.file(folder, from).toPath(), this.file(folder, to).toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING); return this.list(folder).get(to); }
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
        boolean paused = true, busy; int projected; JSONArray files = new JSONArray(); final List<String> attached = new ArrayList<>();
        @Override public void collect() { if (this.busy) throw new LibraryChanged("Playback changed during background collection"); }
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
    /** Exchanges of this test. Their work stops before the data of the application is removed, as a real new installation has no older process. */
    private final List<LibraryExchange> made = new ArrayList<>();

    @Before public void prepare() throws Exception { this.context = RuntimeEnvironment.getApplication(); this.folder = new DiskFolder(this.folders.newFolder("shared")); this.install(2); }
    @After public void finish() throws Exception { this.removeApplicationData(); }
    private static void remove(File file) { File[] children = file.listFiles(); if (children != null) for (File child : children) remove(child); assertTrue(file.delete()); }
    private void removeApplicationData() throws Exception {
        for (LibraryExchange exchange : this.made) exchange.close();
        this.made.clear(); ProfileData.forget();
        for (File place : new File[] { this.context.getNoBackupFilesDir(), this.context.getFilesDir() }) { File[] files = place.listFiles(); if (files != null) for (File file : files) remove(file); }
        for (String store : ProfileData.stores) assertTrue(this.context.getSharedPreferences(store, Context.MODE_PRIVATE).edit().clear().commit());
        assertTrue(ProfileStorage.preferences(this.context).edit().clear().commit());
    }
    /** A new installation with some recordings. */
    private void install(int recordings) throws Exception {
        this.removeApplicationData(); this.player = new FakePlayer(); this.vault = new MemoryVault();
        byte[] library = LibraryDatabaseTest.library(recordings).toString().getBytes(StandardCharsets.UTF_8);
        ProfileData.open(this.context, path -> recordings > 0 && path.equals("library.json") ? library : null, "profile-1");
        this.waitUntilWritable(new File(ProfileData.home(this.context), "state"));
    }
    /** Windows can refuse a new file for a short time in a folder that was just renamed into place (a file scanner reads it). Android has no such lock, so the test waits for it and checks nothing less. */
    private void waitUntilWritable(File folder) throws Exception {
        File probe = new File(folder, "write-check");
        for (long end = System.currentTimeMillis() + 10000;;) {
            try { Files.write(probe.toPath(), new byte[0]); assertTrue(probe.delete()); return; }
            catch (java.io.IOException locked) { if (System.currentTimeMillis() > end) throw locked; Thread.sleep(50); }
        }
    }
    private LibraryExchange exchange() throws Exception { LibraryExchange exchange = new LibraryExchange(this.context, this.player, this.vault, 100000); this.made.add(exchange); return exchange; }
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
        assertEquals("open", exchange.state().getString("status")); return exchange;
    }
    private LibraryExchange encrypted(String device) throws Exception { LibraryExchange exchange = this.opened(device); assertTrue(exchange.request(command("set-password").put("password", PASSWORD).put("remember", true)).getString("recoveryKey").length() > 50); return exchange; }
    private boolean plain(String name) throws Exception { return new String(Files.readAllBytes(this.folder.file("sync", name).toPath()), StandardCharsets.ISO_8859_1).startsWith("SQLite format 3"); }
    private static JSONObject synced(LibraryExchange exchange) throws Exception { JSONObject state = exchange.request(command("sync")); assertEquals("[]", state.getJSONArray("problems").toString()); assertEquals("open", state.getString("status")); return state; }
    private byte[] key() throws Exception { return FolderCrypto.open(Files.readAllBytes(this.folder.file("sync", FolderKey.NAME).toPath()), PASSWORD); }
    private String text(String name) throws Exception { return new String(Files.readAllBytes(this.folder.file("sync", name).toPath()), StandardCharsets.UTF_8); }
    private int media() throws Exception { JSONObject document = LibraryPlugin.readDocument(this.context, "library"); if (document.isNull("data")) return 0; JSONArray records = new JSONObject(document.getString("data")).getJSONObject("library").getJSONArray("records"); int count = 0; for (int idx = 0; idx < records.length(); idx++) if ("media".equals(records.getJSONObject(idx).getString("kind"))) count++; return count; }
    /** Writes the library of another device, as the desktop does. */
    private void otherDevice(String name, int recordings) throws Exception {
        try (LibraryDatabase database = new LibraryDatabase(this.context, this.folders.newFolder())) {
            database.call(new JSONObject().put("type", "convert").put("store", LibraryDatabaseTest.library(recordings).toString()).put("sleeps", new JSONObject()).put("tapeRates", new JSONObject()).put("settings", LibraryDatabaseTest.settings()));
            byte[] snapshot = database.snapshot(LibraryDatabaseTest.settings()), data = this.folder.file("sync", FolderKey.NAME).isFile() ? FolderCrypto.encrypt(this.key(), snapshot, "sync/library") : snapshot; this.folder.write("sync", name + ".db", data.length, output -> output.write(data));
        }
    }
    private void sharedFile(String place, String name, long time, byte[] data) throws Exception { this.folder.write(place, name, data.length, output -> output.write(data)); assertTrue(this.folder.file(place, name).setLastModified(time)); }
    /** The same as earlier versions. */
    private void encryptedFile(String place, String name, double time, byte[] data) throws Exception { byte[] encrypted = FolderCrypto.encrypt(this.key(), FolderCrypto.join(ByteBuffer.allocate(8).putDouble(time).array(), data), place + "/" + name); this.folder.write(place, name, encrypted.length, output -> output.write(encrypted)); }

    @Test public void withoutEncryptionAllFilesAreUsualAndHaveNoSecrets() throws Exception {
        this.player.files = new JSONArray().put(LibraryPlayer.entry(String.format("%064x", 0), "Запись 0", "downloaded", false, "ready", "/storage/emulated/0/private/talk.mp3", 5).put("url", "https://www.youtube.com/watch?v=00000000000").put("quality", JSONObject.NULL));
        LibraryExchange exchange = this.opened("phone"); JSONObject state = synced(exchange); assertFalse(state.getBoolean("encrypt")); assertEquals("new", state.getString("key")); assertEquals("{\"devices\":[],\"files\":0}", state.getJSONObject("locked").toString());
        assertEquals(new java.util.HashSet<>(java.util.Arrays.asList("phone.db", "phone.ini")), this.folder.list("sync").keySet()); assertTrue(this.plain("phone.db"));
        byte[] snapshot = Files.readAllBytes(this.folder.file("sync", "phone.db").toPath()); assertEquals(1, snapshot[18]); assertTrue(FolderFiles.completeDatabase(snapshot)); assertFalse(FolderFiles.completeDatabase(java.util.Arrays.copyOf(snapshot, snapshot.length - 100)));
        for (String word : new String[] { "/storage/", "talk.mp3", "content://", this.context.getNoBackupFilesDir().getPath() }) assertFalse(word, new String(snapshot, StandardCharsets.UTF_8).contains(word));
        for (String name : this.folder.list("covers").keySet()) assertArrayEquals(Files.readAllBytes(new File(ProfileData.home(this.context), "covers/" + name).toPath()), Files.readAllBytes(this.folder.file("covers", name).toPath()));
        int writes = this.folder.writes; synced(exchange); assertEquals(writes, this.folder.writes);
    }

    @Test public void encryptionIsTurnedOnAndOff() throws Exception {
        LibraryExchange exchange = this.opened("phone"); synced(exchange); assertTrue(this.plain("phone.db"));
        assertTrue(org.junit.Assert.assertThrows(FolderKey.KeyException.class, () -> exchange.request(command("encrypt").put("value", true))).getMessage().contains("Type the folder password first"));
        exchange.request(command("set-password").put("password", PASSWORD).put("remember", false)); assertTrue(synced(exchange).getBoolean("encrypt")); assertFalse(this.plain("phone.db"));
        exchange.request(command("encrypt").put("value", false)); assertFalse(synced(exchange).getBoolean("encrypt")); assertTrue(this.plain("phone.db"));
        exchange.request(command("encrypt").put("value", true)); synced(exchange); assertFalse(this.plain("phone.db"));
        // Without the password an encrypted device sends nothing plain. The person can still turn encryption off.
        LibraryExchange again = this.exchange(); again.setFolder(this.folder); byte[] before = Files.readAllBytes(this.folder.file("sync", "phone.db").toPath()); assertEquals("locked", synced(again).getString("key"));
        assertArrayEquals(before, Files.readAllBytes(this.folder.file("sync", "phone.db").toPath())); again.request(command("encrypt").put("value", false)); synced(again); assertTrue(this.plain("phone.db"));
    }

    @Test public void plainAndEncryptedDevicesShareOneFolder() throws Exception {
        LibraryExchange exchange = this.encrypted("phone"); synced(exchange); this.otherDevice("computer", 4); exchange.request(command("encrypt").put("value", false)); synced(exchange); assertEquals(4, this.media());
        this.install(0); LibraryExchange tablet = this.opened("tablet"); JSONObject state = synced(tablet);
        // An encrypted library is in the folder, so a new device also starts with encryption. It says whose library it cannot read, and takes the plain one.
        assertTrue(state.getBoolean("encrypt")); assertEquals("locked", state.getString("key")); assertEquals("[\"computer\"]", state.getJSONObject("locked").getJSONArray("devices").toString()); assertEquals(4, this.media());
        tablet.request(command("encrypt").put("value", false)); synced(tablet); assertTrue(this.plain("tablet.db")); assertFalse(this.plain("computer.db"));
        tablet.request(command("unlock").put("password", PASSWORD).put("remember", false)); state = synced(tablet); assertEquals("[]", state.getJSONObject("locked").getJSONArray("devices").toString()); assertFalse(state.getBoolean("encrypt")); assertTrue(this.plain("tablet.db"));
    }

    @Test public void encryptedFilesOfAnEarlierVersionBecomeUsualFiles() throws Exception {
        LibraryExchange exchange = this.encrypted("phone"); synced(exchange); String[] names = this.folder.list("covers").keySet().toArray(new String[0]); byte[] cover = Files.readAllBytes(this.folder.file("covers", names[0]).toPath()), sound = "sound of a talk".getBytes(StandardCharsets.UTF_8);
        for (String name : names) this.encryptedFile("covers", name, 1700000000000.0, Files.readAllBytes(this.folder.file("covers", name).toPath()));
        ByteArrayOutputStream audio = new ByteArrayOutputStream(); FolderCrypto.encrypt(this.key(), new ByteArrayInputStream(sound), audio, "media", FolderCrypto.MEDIA_CHUNK); this.folder.write("media", "yt-00000000000.mp3", audio.size(), output -> output.write(audio.toByteArray()));
        // The state of an earlier version has the key as the place.
        File stateFile = new File(ProfileData.home(this.context), "state/sync.json"); JSONObject old = new JSONObject(LibraryFiles.readText(stateFile)); old.put("place", old.getString("key")); old.remove("key"); old.remove("plain"); LibraryFiles.write(stateFile, old.toString().getBytes(StandardCharsets.UTF_8)); ProfileData.edit("sync", false, Collections.singletonMap("Encrypt", 0));
        this.vault.remove(); byte[] before = Files.readAllBytes(this.folder.file("covers", names[0]).toPath()); LibraryExchange next = this.exchange(); next.setFolder(this.folder); JSONObject state = synced(next); next.waitForCopies();
        assertTrue(state.getBoolean("encrypt")); assertEquals("locked", state.getString("key")); assertEquals(names.length + 1, state.getJSONObject("locked").getInt("files")); assertArrayEquals(before, Files.readAllBytes(this.folder.file("covers", names[0]).toPath()));
        next.request(command("unlock").put("password", PASSWORD).put("remember", false)); state = synced(next); next.waitForCopies(); assertEquals(0, state.getJSONObject("locked").getInt("files")); assertEquals("", next.state().getJSONObject("media").getString("problem"));
        assertArrayEquals(cover, Files.readAllBytes(this.folder.file("covers", names[0]).toPath())); assertArrayEquals(sound, Files.readAllBytes(this.folder.file("media", "yt-00000000000.mp3").toPath())); assertEquals(1, this.folder.list("media").size()); assertEquals(names.length, this.folder.list("covers").size()); assertFalse(this.plain("phone.db"));
        // A damaged encrypted copy stays, and an interrupted replacement ends with one complete file.
        byte[] damaged = java.util.Arrays.copyOf(audio.toByteArray(), audio.size() - 3); this.folder.write("media", "yt-00000000000.mp3", damaged.length, output -> output.write(damaged)); this.folder.move("covers", names[0], names[0] + FolderFiles.NEXT);
        synced(next); next.waitForCopies(); assertTrue(next.state().getJSONObject("media").getString("problem").contains("The copy stays as it is")); assertArrayEquals(damaged, Files.readAllBytes(this.folder.file("media", "yt-00000000000.mp3").toPath())); assertArrayEquals(cover, Files.readAllBytes(this.folder.file("covers", names[0]).toPath()));
    }

    @Test public void onlyTheLibraryIsEncryptedAndTheSettingsHaveNoSecrets() throws Exception {
        LibraryExchange exchange = this.encrypted("phone"); synced(exchange);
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
        LibraryExchange exchange = this.exchange(); exchange.setFolder(server.folder(server.password)); exchange.request(command("settings").put("device", "phone").put("minutes", 0)); synced(exchange); assertTrue(new String(server.files.get("/dav/Shravanam/sync/phone.db"), StandardCharsets.ISO_8859_1).startsWith("SQLite"));
        exchange.request(command("set-password").put("password", PASSWORD).put("remember", false)); synced(exchange);
        assertTrue(server.files.keySet().toString(), server.files.keySet().containsAll(java.util.Arrays.asList("/dav/Shravanam/sync/library.key", "/dav/Shravanam/sync/phone.db", "/dav/Shravanam/sync/phone.ini")));
        assertTrue(server.requests.stream().filter(request -> request.startsWith("PUT") && request.contains("/covers/")).allMatch(request -> request.endsWith(".pending")));
        for (Map.Entry<String, byte[]> file : server.files.entrySet()) if (file.getKey().endsWith(".db")) assertFalse(new String(file.getValue(), StandardCharsets.ISO_8859_1).contains("SQLite"));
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
        exchange = this.exchange(); assertFalse(exchange.restoreSettings(this.folder)); exchange.setFolder(this.folder); assertEquals("new", exchange.state().getString("key")); synced(exchange);
        assertEquals(2, this.media()); assertEquals(2, new File(ProfileData.home(this.context), "covers").list().length);
    }

    @Test public void theLaterChangeOfSpeedAndSeekStepsWins() throws Exception {
        LibraryExchange exchange = this.opened("phone"); synced(exchange); long later = System.currentTimeMillis() + 60000;
        String other = SettingsFile.copy(SettingsFile.parse("[Shared]\nSpeed=2\nSeekBack=5\nSeekForward=60\n"), "other", later); this.folder.write("sync", "computer.ini", other.length(), output -> output.write(other.getBytes(StandardCharsets.UTF_8)));
        synced(exchange); assertEquals(2f, ProfilePreferences.get(this.context, "shravanam.playback").getFloat("speed", 0), 0); assertEquals(60, ProfilePreferences.get(this.context, "shravanam.playback").getInt("forward", 0));
        assertTrue(this.text("phone.ini").startsWith("[Shared]\nSpeed=2\nSeekBack=5\nSeekForward=60\n"));
        int writes = this.folder.writes; synced(exchange); assertEquals(writes, this.folder.writes);
    }

    @Test public void coversFollowTheLaterChange() throws Exception {
        LibraryExchange exchange = this.opened("phone"); synced(exchange); String[] names = new File(ProfileData.home(this.context), "covers").list(); byte[] cover = Files.readAllBytes(new File(ProfileData.home(this.context), "covers/" + names[0]).toPath());
        byte[] changed = FolderCrypto.join(cover, new byte[] { 7 }); long later = System.currentTimeMillis() + 60000;
        this.sharedFile("covers", names[0], later, changed); this.sharedFile("covers", names[1], later, FolderFiles.REMOVED); synced(exchange);
        assertArrayEquals(changed, Files.readAllBytes(new File(ProfileData.home(this.context), "covers/" + names[0]).toPath())); assertFalse(new File(ProfileData.home(this.context), "covers/" + names[1]).exists());
        int writes = this.folder.writes; synced(exchange); assertEquals(writes, this.folder.writes);
    }

    @Test public void audioIsCopiedAndComesBack() throws Exception {
        LibraryExchange exchange = this.opened("phone"); File audio = this.folders.newFile("talk.mp3"); Files.write(audio.toPath(), "sound of a talk".getBytes(StandardCharsets.UTF_8)); String url = "https://www.youtube.com/watch?v=00000000000";
        this.player.files = new JSONArray().put(LibraryPlayer.entry(String.format("%064x", 0), "Запись 0", "downloaded", false, "ready", audio.getPath(), audio.length()).put("url", url).put("quality", JSONObject.NULL));
        JSONObject state = synced(exchange).getJSONObject("media"); assertEquals(1, state.getJSONArray("available").length()); assertEquals(0, state.getJSONArray("copies").length());
        String media = state.getJSONArray("available").getJSONObject(0).getString("mediaId"); exchange.request(command("copy-media").put("mediaId", media)); exchange.waitForCopies();
        state = exchange.state().getJSONObject("media"); assertEquals("", state.getString("problem")); JSONObject copy = state.getJSONArray("copies").getJSONObject(0); assertTrue(copy.getBoolean("here"));
        assertEquals("sound of a talk", new String(Files.readAllBytes(this.folder.file("media", copy.getString("name")).toPath()), StandardCharsets.UTF_8));
        this.player.files = new JSONArray(); assertTrue(audio.delete()); state = synced(exchange).getJSONObject("media"); assertFalse(state.getJSONArray("copies").getJSONObject(0).getBoolean("here"));
        exchange.request(command("restore-media").put("name", copy.getString("name"))); exchange.waitForCopies();
        assertEquals("", exchange.state().getJSONObject("media").getString("problem")); assertEquals(Collections.singletonList(media + ":mp3:sound of a talk"), this.player.attached);
        exchange.request(command("remove-media").put("name", "../sync/phone.db")); assertTrue(this.folder.file("media", copy.getString("name")).isFile());
        assertEquals(0, exchange.request(command("remove-media").put("name", copy.getString("name"))).getJSONObject("media").getJSONArray("copies").length()); assertFalse(this.folder.file("media", copy.getString("name")).exists());
    }

    @Test public void copiesOfDeletedRecordingsLeaveTheFolder() throws Exception {
        MediaCopies copies = new MediaCopies(this.context, this.player, new FolderFiles(null)); File media = this.folder.file("media", "yt-one.mp3"); media.getParentFile().mkdirs();
        for (String name : new String[] { "yt-one.mp3", "yt-two.mp3", "yt-one.txt" }) Files.write(this.folder.file("media", name).toPath(), new byte[] { 1 });
        copies.removeDeleted(this.folder, new java.util.HashSet<>(java.util.Arrays.asList("yt-one", "yt-none")));
        assertFalse(media.exists()); assertTrue(this.folder.file("media", "yt-two.mp3").isFile()); assertTrue(this.folder.file("media", "yt-one.txt").isFile());
    }

    @Test public void theEarlierFolderReplacesOnlyTheDataOfANewInstallation() throws Exception {
        this.install(0); byte[] library = LibraryDatabaseTest.library(3).toString().getBytes(StandardCharsets.UTF_8);
        ProfileData.adopt(this.context, path -> path.equals("library.json") ? library : null, "earlier", null); ProfileData.forget(); assertTrue(ProfileData.ready(this.context)); assertEquals(3, this.media());
        String[] kept = this.context.getNoBackupFilesDir().list((place, name) -> name.startsWith("library.before-")); assertNotNull(kept); assertEquals(1, kept.length);
    }

    private void replaceLibrary(LibraryExchange exchange, SharedFolder target) throws Exception {
        byte[] library = LibraryDatabaseTest.library(1).toString().getBytes(StandardCharsets.UTF_8), player = "{\"version\":1,\"values\":{\"speed\":{\"type\":\"float\",\"value\":\"1.5\"}}}".getBytes(StandardCharsets.UTF_8);
        exchange.replace(path -> path.equals("library.json") ? library : path.equals("player/playback.json") ? player : null, "earlier", target); ProfileData.forget(); assertTrue(ProfileData.ready(this.context)); assertEquals(1, this.media());
    }
    private void replacedLibraryWins(LibraryExchange next) throws Exception {
        next.setFolder(this.folder); for (int round = 0; round < 2; round++) { assertEquals("phone", synced(next).getString("device")); assertEquals(1, this.media()); assertEquals(1.5f, ProfilePreferences.get(this.context, "shravanam.playback").getFloat("speed", 0), 0); }
    }

    private static BackgroundPlayback.Sample sample(String revision, String current, boolean paused) throws Exception { return new BackgroundPlayback.Sample(new JSObject().put("revision", revision).put("currentId", current == null ? JSONObject.NULL : current), paused); }
    /** While a recording plays, a touch, the screen or the volume gives a new revision; the collection still finishes. In a pause a new revision can be a seek, so it starts again. */
    @Test public void playbackThatOnlyGetsANewRevisionWhilePlayingStaysTheSame() throws Exception {
        assertTrue(BackgroundLibrary.unchanged(sample("r1", "a", false), sample("r2", "a", false)));
        assertFalse(BackgroundLibrary.unchanged(sample("r1", "a", true), sample("r2", "a", true))); assertTrue(BackgroundLibrary.unchanged(sample("r1", "a", true), sample("r1", "a", true)));
        assertFalse(BackgroundLibrary.unchanged(sample("r1", "a", false), sample("r1", "b", false))); assertFalse(BackgroundLibrary.unchanged(sample("r1", "a", false), sample("r1", "a", true)));
    }
    @Test public void aLibraryThatKeepsChangingGivesItsOwnMessageAndNotTheFolderOne() throws Exception {
        LibraryExchange exchange = this.opened("phone"); this.player.busy = true;
        JSONArray problems = exchange.request(command("sync")).getJSONArray("problems"); assertEquals(1, problems.length()); assertEquals(LibraryExchange.CHANGED, problems.getString(0));
        this.player.busy = false; synced(exchange);
    }

    @Test public void theExchangeDoesNotBringTheReplacedLibraryBack() throws Exception {
        LibraryExchange exchange = this.opened("phone"); exchange.request(command("settings").put("device", "phone").put("minutes", 45)); synced(exchange); byte[] before = Files.readAllBytes(this.folder.file("sync", "phone.db").toPath());
        this.replaceLibrary(exchange, null); this.replacedLibraryWins(this.exchange()); assertEquals("45", ProfileData.values("sync").get("EveryMin").toString());
        assertFalse(java.util.Arrays.equals(before, Files.readAllBytes(this.folder.file("sync", "phone.db").toPath())));
        // The snapshot is written again, so another device gets only the recording of the new library.
        this.install(0); LibraryExchange tablet = this.opened("tablet"); synced(tablet); assertEquals(1, this.media());
    }

    @Test public void aReplacementWithANewlyChosenFolderAlsoWins() throws Exception {
        synced(this.opened("phone")); this.install(2); ProfileData.edit("sync", false, Collections.singletonMap("DeviceName", "phone"));
        this.replaceLibrary(this.exchange(), this.folder); this.replacedLibraryWins(this.exchange());
    }

    @Test public void aReplacedLibraryStaysEncryptedInTheFolder() throws Exception {
        LibraryExchange exchange = this.encrypted("phone"); synced(exchange); assertFalse(this.plain("phone.db")); this.replaceLibrary(exchange, null); LibraryExchange next = this.exchange(); this.replacedLibraryWins(next);
        assertTrue(next.state().getBoolean("encrypt")); assertFalse(this.plain("phone.db"));
    }
}
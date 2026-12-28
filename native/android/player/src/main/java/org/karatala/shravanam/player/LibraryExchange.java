package org.karatala.shravanam.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Uri;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import okhttp3.HttpUrl;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Exchange with other devices through the folder that the person chose, the same as desktop/library-exchange.js. STORAGE_PLAN.md section 5 owns the format.
 * This device writes only its own `sync/<device>.db` and `sync/<device>.ini` and reads the others; `covers` and `subs` of the folder are common. All files are usual files that other programs can open, and the settings never hold a secret. Only `sync/<device>.db` is encrypted, when the person wants this on that device. Encrypted covers, subtitles and copies of earlier versions become usual files.
 * All work runs one after another on one thread. Changes of other devices wait while a recording plays.
 */
final class LibraryExchange {
    /** The player and the files of this device. */
    interface Player {
        /** Moves the new positions, history and bookmarks of the player into the library. */
        void collect() throws Exception;
        BackgroundPlayback.Sample capture() throws Exception;
        /** Gives the positions of other devices to the player. */
        void project(BackgroundPlayback.Sample playback) throws Exception;
        /** False: the player is busy. */
        boolean apply(JSONObject settings) throws Exception;
        JSONArray files() throws Exception;
        /** Connects a file that came from the folder with its recording. */
        void attach(JSONObject recording, File file, String extension) throws Exception;
    }
    /** A file for this device. Data of null means that the file was removed. */
    private static final class Incoming { String id, folder, name, local, shared; long time; byte[] data; }
    static final String DEVICE_EXAMPLE = "phone";
    private static final int SNAPSHOT_LIMIT = 64 * 1024 * 1024, FILE_LIMIT = 8 * 1024 * 1024, SETTINGS_LIMIT = 4 * 1024 * 1024, USUAL_MINUTES = 60;
    private static final long SOON_SECONDS = 2, BETWEEN_MS = 60000;
    private static final String CONTEXT = "sync/library";
    private static final Pattern DEVICE = Pattern.compile("[\\p{L}\\p{N}][\\p{L}\\p{N} _.-]{0,39}"), RESERVED = Pattern.compile("(?i)(?:con|prn|aux|nul|com\\d|lpt\\d)(?:\\..*)?"), COVER = Pattern.compile("(.+)\\.(?:jpg|png|webp)"), SUBTITLES = Pattern.compile("(.+?)\\.[A-Za-z0-9-]+\\.[a-z][a-z0-9-]*?(?:\\.edited)?\\.srt");
    private static final ScheduledExecutorService soon = Executors.newSingleThreadScheduledExecutor();
    private static volatile LibraryExchange instance;
    private static Future<?> planned;

    private final Context context;
    private final Player player;
    private final File home;
    private final FolderKey key;
    private final FolderFiles files;
    private final MediaCopies copies;
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor();
    private final JSONObject saved;
    private SharedFolder folder;
    /** Files that are joined already, and files that could not be read in the last run, with their facts. */
    private final Map<String, String> seen = new HashMap<>(), unread = new HashMap<>();
    private List<String> found = new ArrayList<>();
    private boolean sameName;
    private volatile List<String> lockedDevices = Collections.emptyList();
    private volatile int lockedFiles;
    private volatile boolean running, waiting;
    private volatile int merged;
    private volatile long finishedAt, startedAt;
    private volatile String status = "off";
    private volatile List<String> problems = Collections.emptyList();

    static synchronized LibraryExchange get(Context context) throws Exception {
        if (instance == null) {
            Context application = context.getApplicationContext(); if (!ProfileData.ready(application)) throw new IllegalStateException("Open Shravanam once to prepare its data");
            LibraryExchange next = new LibraryExchange(application, new LibraryPlayer(application), new KeyVault.Device(new File(ProfileData.home(application), "state/sync-secret"), "shravanam-library-folder"), FolderCrypto.ITERATIONS);
            SharedFolder folder = chosen(application);
            // A server can answer late. The first exchange waits for it, not the interface.
            if (folder instanceof DavFolder) { next.folder = folder; next.worker.execute(() -> next.look()); } else next.setFolder(folder);
            instance = next;
        }
        return instance;
    }
    static SharedPreferences choice(Context context) { return context.getSharedPreferences("shravanam.folder", Context.MODE_PRIVATE); }
    private static SharedFolder chosen(Context context) throws Exception {
        String tree = choice(context).getString("tree", ""), server = choice(context).getString("server", ""), user = choice(context).getString("user", "");
        if (!tree.isEmpty()) return new TreeFolder(context, Uri.parse(tree));
        return server.isEmpty() ? null : new DavFolder(HttpUrl.get(server), user, serverPassword(context, server, user), pendingName(context));
    }
    static boolean connected(Context context) { return !choice(context).getString("tree", "").isEmpty() || !choice(context).getString("server", "").isEmpty(); }
    private static String pendingName(Context context) throws Exception { return ProfileStorage.deviceKey(context).replaceAll("[^A-Za-z0-9]", "").substring(0, 8); }

    // The login of the server: in memory, and in the protected storage when the person allows it.
    private static JSONObject login;
    private static KeyVault serverVault(Context context) { return new KeyVault.Device(new File(ProfileData.home(context), "state/webdav-secret"), "shravanam-webdav"); }
    /** Null: the person must type it. A password goes only to the address and the user that it was typed for. */
    private static synchronized String serverPassword(Context context, String server, String user) {
        if (login == null) { byte[] saved = serverVault(context).read(); if (saved != null) try { login = new JSONObject(new String(saved, StandardCharsets.UTF_8)); } catch (org.json.JSONException damaged) { PlaybackDiagnostics.record("exchange.server.login", "Cannot read the saved WebDAV login; the password is needed", damaged); } }
        return login != null && server.equals(login.optString("url")) && user.equals(login.optString("user")) ? login.optString("password") : null;
    }
    static synchronized void forgetServer(Context context) { login = null; serverVault(context).remove(); }
    /** Uses a folder on a WebDAV server. True: the settings of this phone came back from it, so the application must start again. */
    boolean connect(String address, String user, String password, boolean remember) throws Exception {
        DavFolder next = new DavFolder(DavFolder.address(address), user.trim(), password, pendingName(this.context)); next.connect();
        this.copies.cancel(); boolean restored = this.restoreSettings(next);
        synchronized (LibraryExchange.class) {
            login = new JSONObject().put("url", next.url.toString()).put("user", next.user).put("password", password);
            if (remember) serverVault(this.context).store(login.toString().getBytes(StandardCharsets.UTF_8)); else serverVault(this.context).remove();
        }
        if (!choice(this.context).edit().remove("tree").remove("label").putString("server", next.url.toString()).putString("user", next.user).putBoolean("prompted", true).commit()) throw new IllegalStateException("Cannot save the server");
        if (!restored) { this.setFolder(next); this.soonSync(); }
        return restored;
    }
    /** Minutes between automatic exchanges. 0: no folder, or only by the button. */
    static int minutes(Context context) { return !connected(context) || !ProfileData.ready(context) ? 0 : minutes(); }
    static boolean copiesMedia(Context context) { return connected(context) && ProfileData.ready(context) && "auto".equals(ProfileData.values("sync").get("CopyMedia")); }
    private static int minutes() { Object saved = ProfileData.values("sync").get("EveryMin"); return saved != null && saved.toString().matches("\\d{1,5}") ? Integer.parseInt(saved.toString()) : USUAL_MINUTES; }
    /** Playback stopped or the person left the application. The copies in the folder are written at most one time in a minute. */
    static void soon(Context context) {
        // The main thread calls this. It must not wait for `get`, which reads the folder.
        synchronized (soon) {
            if (planned != null && !planned.isDone()) return;
            LibraryExchange current = instance; long wait = current == null ? 0 : current.startedAt + BETWEEN_MS - System.currentTimeMillis();
            planned = soon.schedule(() -> { try { if (minutes(context) > 0) get(context).sync(); } catch (Exception failure) { PlaybackDiagnostics.record("exchange.failed", "Cannot start the exchange with the library folder", failure); } }, Math.max(SOON_SECONDS * 1000, wait), TimeUnit.MILLISECONDS);
        }
    }

    LibraryExchange(Context context, Player player, KeyVault vault, int iterations) throws Exception {
        this.context = context; this.player = player; this.home = ProfileData.home(context); this.key = new FolderKey(new File(this.home, "state"), vault, iterations);
        String text = LibraryFiles.readText(new File(this.home, "state/sync.json")); JSONObject state = new JSONObject();
        if (text != null) try { state = new JSONObject(text); } catch (org.json.JSONException damaged) { PlaybackDiagnostics.record("exchange.state.damaged", "Cannot read the state of the exchange; all files are compared again", damaged); }
        this.saved = state; this.files = new FolderFiles(state.optJSONObject("plain")); this.copies = new MediaCopies(context, player, this.files);
    }

    // Names.
    static boolean validDevice(String name) { return DEVICE.matcher(name).matches() && !name.endsWith(" ") && !name.endsWith(".") && !RESERVED.matcher(name).matches(); }
    private static String deviceOf(String file, String extension) { String name = file.endsWith(extension) ? file.substring(0, file.length() - extension.length()) : ""; return validDevice(name) ? name : null; }
    private static String device() {
        Object saved = ProfileData.values("sync").get("DeviceName"); if (saved != null && !saved.toString().isEmpty()) return saved.toString();
        String name = (android.os.Build.MODEL == null ? "" : android.os.Build.MODEL).replaceAll("[^\\p{L}\\p{N} _.-]+", "-").replaceAll("^[^\\p{L}\\p{N}]+", ""); name = name.substring(0, Math.min(40, name.length())).replaceAll("[ .]+$", "");
        return validDevice(name) ? name : DEVICE_EXAMPLE;
    }
    private static String ownerCode(String folder, String name) { Matcher match = (folder.equals("covers") ? COVER : SUBTITLES).matcher(name); return match.matches() ? match.group(1) : null; }

    // Texts for the person.
    private static String copyProblem(String name) { return "Cannot read the library of another device from sync/" + name + ". The file is not copied completely yet or is damaged. Wait until your sync application finishes, then press Sync now. / Не удалось прочитать библиотеку другого устройства из sync/" + name + ". Файл ещё не скопирован полностью или повреждён. Дождитесь окончания синхронизации папки и нажмите «Обменяться сейчас»."; }
    private static String settingsProblem(String name) { return "Cannot read the speed and seek steps of another device from sync/" + name + ". The file is not copied completely yet or is damaged. Wait until your sync application finishes, then press Sync now. / Не удалось прочитать скорость и шаги перемотки другого устройства из sync/" + name + ". Файл ещё не скопирован полностью или повреждён. Дождитесь окончания синхронизации папки и нажмите «Обменяться сейчас»."; }
    /** A cover or subtitle file above the limit of one file, named with its recording. The shared TypeScript writes the text. */
    private String largeFileProblem(String id) {
        try { return ProfileData.withLibrary(this.context, false, (database, settings) -> database.call(new JSONObject().put("type", "large-file").put("id", id))).getString("message"); }
        catch (Exception failure) { return largeProblem(id); }
    }
    private static String largeProblem(String name) { return "The file " + name + " in the library folder is too large and was not read. / Файл " + name + " в папке библиотеки слишком большой и не был прочитан."; }
    private static String versionProblem(String name) { return "The library in sync/" + name + " was made by a newer Shravanam. Install the newest version on this device. / Библиотеку в sync/" + name + " создала более новая версия Shravanam. Установите на это устройство последнюю версию."; }
    private static String sameNameProblem(String device) { return "Another device also uses the name \"" + device + "\". Give each device its own name in Settings, Library and sync, for example \"" + DEVICE_EXAMPLE + "\". / Имя «" + device + "» использует и другое устройство. Дайте каждому устройству своё имя в Настройках, раздел «Библиотека и обмен», например «" + DEVICE_EXAMPLE + "»."; }
    private static String nameProblem(String device) { return "The device name \"" + device + "\" cannot be a file name. Use up to 40 letters, digits, spaces, \"-\", \"_\" or \".\", for example \"" + DEVICE_EXAMPLE + "\". / Имя устройства «" + device + "» не подходит для имени файла. Используйте до 40 букв, цифр, пробелов и знаков \"-\", \"_\", \".\", например «" + DEVICE_EXAMPLE + "»."; }
    private static String filesProblem(List<String> names) { return "Cannot read " + names.size() + " covers or subtitles from the library folder, for example " + names.get(0) + ". Wait until your sync application finishes, then press Sync now. / Не удалось прочитать обложки или субтитры из папки библиотеки: " + names.size() + ", например " + names.get(0) + ". Дождитесь окончания синхронизации папки и нажмите «Обменяться сейчас»."; }
    private static final String PASSWORD_FIRST = "Type the folder password first: press Type… in Settings, Library and sync. Then the library of this device can be encrypted. / Сначала введите пароль папки: кнопка «Ввести…» в Настройках, раздел «Библиотека и обмен». После этого библиотеку этого устройства можно шифровать.";
    private static final String SERVER_FAILED = "The exchange with the WebDAV server did not finish. Check the internet connection and the free space on the server, then press Sync now. / Обмен с сервером WebDAV не завершён. Проверьте интернет и свободное место на сервере, затем нажмите «Обменяться сейчас».";
    private String failed() { return this.folder instanceof DavFolder ? SERVER_FAILED : FAILED; }
    /** The library or the player changed again and again while the exchange read them. The folder and the space are not the problem. */
    static final String CHANGED = "The exchange did not finish because the library or the player changed while it read them. It runs again with the next exchange, or press Sync now. / Обмен не завершён: библиотека или плеер менялись, пока он их читал. Он повторится при следующем обмене, или нажмите «Обменяться сейчас».";
    static final String FAILED = "The exchange with the library folder did not finish. Check that the folder is available, that you can write to it and that the device has free space, then press Sync now. / Обмен с папкой библиотеки не завершён. Проверьте, что папка доступна, в неё можно записывать и на устройстве есть место, затем нажмите «Обменяться сейчас».";

    // State of the exchange.
    private void save() throws Exception { this.saved.put("plain", this.files.state()); LibraryFiles.write(new File(this.home, "state/sync.json"), this.saved.toString().getBytes(StandardCharsets.UTF_8)); }
    private static String hash(byte[] bytes) { return FolderCrypto.hex(FolderCrypto.sha256(bytes)); }
    private List<String> own() { List<String> result = new ArrayList<>(); JSONArray list = this.saved.optJSONArray("own"); for (int idx = 0; list != null && idx < list.length(); idx++) result.add(list.optString(idx)); return result; }
    private <Result> Result run(Callable<Result> task) throws Exception { try { return this.worker.submit(task).get(); } catch (ExecutionException failure) { throw failure.getCause() instanceof Exception ? (Exception) failure.getCause() : failure; } }
    JSONObject state() throws Exception {
        JSONObject result = new JSONObject().put("status", this.status).put("running", this.running).put("device", device()).put("minutes", minutes()).put("finishedAt", this.finishedAt == 0 ? JSONObject.NULL : this.finishedAt).put("waitingForPause", this.waiting).put("held", held()).put("merged", this.merged).put("problems", new JSONArray(this.problems)).put("media", this.copies.state().put("auto", this.automatic()));
        result.put("encrypt", encrypts()).put("key", this.key.status()).put("locked", new JSONObject().put("devices", new JSONArray(this.lockedDevices)).put("files", this.lockedFiles + this.copies.locked()));
        this.key.state(result); return result;
    }
    /** The exchange of this device is on pause (`Hold` of config.ini), for example after the library was replaced from a file only on this device. */
    static boolean held() { return "1".equals(String.valueOf(ProfileData.values("sync").get("Hold"))); }
    static void hold(boolean value) { ProfileData.edit("sync", false, Collections.singletonMap("Hold", value ? 1 : 0)); }
    private static boolean encrypts() { return "1".equals(String.valueOf(ProfileData.values("sync").get("Encrypt"))); }
    private static void encrypt(boolean value) { ProfileData.edit("sync", false, Collections.singletonMap("Encrypt", value ? 1 : 0)); }
    private boolean automatic() { return "auto".equals(ProfileData.values("sync").get("CopyMedia")); }

    private List<String> encryptedSnapshots() throws Exception {
        List<String> names = new ArrayList<>();
        for (Map.Entry<String, SharedFolder.Item> file : this.folder.list("sync").entrySet()) if (deviceOf(file.getKey(), ".db") != null && file.getValue().size <= SNAPSHOT_LIMIT && this.files.encrypted(this.folder, "sync", file.getKey(), file.getValue())) names.add(file.getKey());
        return names;
    }
    /** Finds the folder and its key. False: the exchange cannot work now. Only encrypted files need the key. */
    private boolean attach() throws Exception {
        this.copies.access(null, null);
        if (this.folder == null) { this.status = "off"; return false; }
        try {
            this.folder.check(); String place = this.saved.optString("place");
            if (!place.equals(this.folder.id())) {
                // Earlier versions always encrypted and kept the key as the place. An encrypted folder stays encrypted until the person changes this.
                boolean same = place.matches("[0-9a-f]{64}") && place.equals(FolderKey.idOf(this.folder));
                if (!encrypts() && (same || !this.encryptedSnapshots().isEmpty())) encrypt(true);
                this.saved.put("place", this.folder.id()).put("key", same ? place : "");
                if (!same) {
                    JSONArray replaced = this.saved.optJSONArray("replaced"); this.saved.remove("replaced"); this.saved.put("device", "").put("own", replaced == null ? new JSONArray() : replaced).put("library", "").put("files", new JSONObject());
                    if (this.saved.has("shared")) this.saved.getJSONObject("shared").put("written", "");
                    this.seen.clear(); this.unread.clear(); this.files.clear(); this.lockedDevices = Collections.emptyList(); this.lockedFiles = 0;
                }
                this.save();
            }
            this.key.attach(this.folder, encrypts(), opened -> {
                List<String> others = this.encryptedSnapshots(); if (others.isEmpty()) return this.lockedFiles == 0 ? null : (Boolean) (opened != null);
                if (opened != null) for (String name : others) try { FolderCrypto.decrypt(opened, this.read("sync", name, SNAPSHOT_LIMIT), CONTEXT); return true; } catch (IOException incomplete) { /* The next one can be complete. */ }
                return false;
            });
        } catch (DavFolder.SignedOut locked) { this.status = "signed-out"; return false; }
        catch (Exception failure) { this.status = "unavailable"; PlaybackDiagnostics.record("exchange.folder.unavailable", "The library folder is not available", failure); return false; }
        this.status = "open"; this.copies.access(this.folder, this.key.key());
        return true;
    }
    private byte[] read(String place, String name, int limit) throws Exception { return read(this.folder, place, name, limit); }
    private static byte[] read(SharedFolder folder, String place, String name, int limit) throws Exception {
        try (InputStream input = FolderFiles.open(folder, place, name)) {
            ByteArrayOutputStream output = new ByteArrayOutputStream(); byte[] buffer = new byte[65536]; int count;
            while ((count = input.read(buffer)) != -1) { if (output.size() + count > limit) throw new IOException("The file is too large"); output.write(buffer, 0, count); }
            return output.toByteArray();
        }
    }

    /** Joins the libraries of the other devices. A file with the name of this device that this device did not write is joined too: a new installation gets its library back this way. */
    private boolean readDevices(String device) throws Exception {
        String ownName = device.toLowerCase(Locale.ROOT) + ".db"; boolean ownUnknown = false; List<String> names = new ArrayList<>(), devices = new ArrayList<>(); Map<String, String> facts = new HashMap<>(); List<File> files = new ArrayList<>();
        List<String> locked = new ArrayList<>(); File incoming = new File(this.home, "incoming"); if (!incoming.isDirectory() && !incoming.mkdirs()) throw new IOException("Cannot create a private folder");
        try {
            for (Map.Entry<String, SharedFolder.Item> file : this.folder.list("sync").entrySet()) {
                String name = file.getKey(), from = deviceOf(name, ".db"), fact = file.getValue().fact(); boolean isOwn = name.toLowerCase(Locale.ROOT).equals(ownName);
                if (from == null || fact.equals(this.seen.get(name))) continue;
                if (file.getValue().size > SNAPSHOT_LIMIT) { this.found.add(largeProblem("sync/" + name)); continue; }
                if (this.key.key() == null && ("locked:" + fact).equals(this.unread.get(name))) { locked.add(from); ownUnknown |= isOwn; continue; }
                byte[] data = this.read("sync", name, SNAPSHOT_LIMIT); boolean encrypted = FolderFiles.encryptedHead(data);
                if (isOwn && this.own().contains(hash(data))) { this.seen.put(name, fact); continue; }
                if (encrypted && this.key.key() == null) { this.unread.put(name, "locked:" + fact); locked.add(from); ownUnknown |= isOwn; continue; }
                try {
                    if (!encrypted && !FolderFiles.completeDatabase(data)) throw new FolderCrypto.CryptoException("data");
                    byte[] bytes = encrypted ? FolderCrypto.decrypt(this.key.key(), data, CONTEXT) : data; File copy = new File(incoming, files.size() + ".db"); LibraryFiles.write(copy, bytes);
                    names.add(name); devices.add(from); files.add(copy); facts.put(name, fact);
                } catch (FolderCrypto.CryptoException incomplete) {
                    // The same unreadable file for the second time is not a copy in progress, so this device writes its own file again.
                    if (isOwn && fact.equals(this.unread.get(name))) { this.unread.remove(name); continue; }
                    this.unread.put(name, fact); this.found.add(copyProblem(name));
                }
                if (isOwn) ownUnknown = true;
            }
            if (ownUnknown && !this.own().isEmpty()) this.sameName = true;
            if (names.isEmpty()) return !ownUnknown;
            BackgroundPlayback.Sample playback = this.player.capture();
            if (!playback.paused) { this.waiting = true; return !ownUnknown; }
            JSONObject result = ProfileData.withLibrary(this.context, true, (database, settings) -> database.merge(devices, files, playback.facts.isNull("currentId") ? null : playback.facts.getString("currentId"), settings, playback.facts.optString("revision", null)));
            if (result.getBoolean("changed")) { this.merged++; this.player.project(playback); }
            JSONArray failed = result.getJSONArray("failed"); Map<String, Boolean> problems = new HashMap<>(); for (int idx = 0; idx < failed.length(); idx++) problems.put(failed.getJSONObject(idx).getString("device"), failed.getJSONObject(idx).getBoolean("version"));
            boolean publish = true;
            for (int idx = 0; idx < names.size(); idx++) {
                String name = names.get(idx); boolean isOwn = name.toLowerCase(Locale.ROOT).equals(ownName); Boolean version = problems.get(devices.get(idx));
                if (version == null) { if (!isOwn) this.seen.put(name, facts.get(name)); continue; }
                // The same damaged file for the second time, as above.
                if (isOwn && !version && facts.get(name).equals(this.unread.get(name))) { this.unread.remove(name); continue; }
                this.found.add(version ? versionProblem(name) : copyProblem(name)); if (isOwn) { this.unread.put(name, facts.get(name)); publish = false; }
            }
            return publish;
        } finally { this.lockedDevices = locked; for (File file : files) LibraryFiles.remove(file); }
    }

    /** Writes the library of this device when it changed. With encryption it waits for the key and never goes to the folder as a plain file. */
    private void publish(String device) throws Exception {
        boolean encrypts = encrypts(); if (encrypts && this.key.key() == null) return;
        String keyId = encrypts ? this.key.id() : "", name = device + ".db"; byte[][] snapshot = new byte[1][];
        ProfileData.withLibrary(this.context, false, (database, settings) -> { snapshot[0] = database.snapshot(settings); return new JSONObject(); });
        String library = hash(snapshot[0]), previous = this.saved.optString("device"); Map<String, SharedFolder.Item> files = this.folder.list("sync"); SharedFolder.Item item = files.get(name);
        if (!library.equals(this.saved.optString("library")) || !keyId.equals(this.saved.optString("key")) || !device.equals(previous) || item == null || !item.fact().equals(this.seen.get(name))) {
            byte[] data = encrypts ? FolderCrypto.encrypt(this.key.key(), snapshot[0], CONTEXT) : snapshot[0]; List<String> own = this.own(); own.add(0, hash(data));
            // The hash is saved first. After a crash between the two steps the file is still known as an own one.
            this.saved.put("own", new JSONArray(own.subList(0, Math.min(3, own.size())))); this.save();
            SharedFolder.Item written = this.folder.write("sync", name, data.length, output -> output.write(data)); this.seen.put(name, written.fact()); if (!encrypts) this.files.plain("sync", name, written);
        }
        if (!previous.isEmpty() && !previous.equalsIgnoreCase(device) && files.containsKey(previous + ".db") && this.own().contains(hash(this.read("sync", previous + ".db", SNAPSHOT_LIMIT)))) { this.folder.remove("sync", previous + ".db"); this.folder.remove("sync", previous + ".ini"); }
        this.saved.put("library", library).put("key", keyId).put("device", device); this.save();
    }

    /** Keeps the time when the common settings changed here. Usual values of a new device are older than any choice. */
    private JSONObject noteShared() throws Exception {
        String text = SettingsFile.sharedText(ProfileData.values("shravanam.playback")); JSONObject shared = this.saved.optJSONObject("shared");
        if (shared != null && shared.getString("text").equals(text)) return shared;
        shared = new JSONObject().put("text", text).put("changed", shared != null ? System.currentTimeMillis() : text.equals(SettingsFile.sharedText(null)) ? 0 : 1).put("written", shared == null ? "" : shared.optString("written"));
        this.saved.put("shared", shared); this.save(); return shared;
    }
    /** Makes the speed and seek steps of all devices equal. The later change wins. The copy of this device has all its settings, for a new installation. */
    private void exchangeSettings(String device) throws Exception {
        JSONObject first = this.noteShared(); String text = first.getString("text"); long changed = first.getLong("changed"); boolean blocked = false; Map<String, String> read = new HashMap<>();
        for (Map.Entry<String, SharedFolder.Item> file : this.folder.list("sync").entrySet()) {
            String name = file.getKey(), fact = file.getValue().fact(); if (deviceOf(name, ".ini") == null || fact.equals(this.seen.get(name))) continue;
            if (file.getValue().size > SETTINGS_LIMIT) { this.found.add(largeProblem("sync/" + name)); continue; }
            SettingsFile.Copy copy = SettingsFile.readCopy(new String(this.read("sync", name, SETTINGS_LIMIT), StandardCharsets.UTF_8)); boolean isOwn = name.equalsIgnoreCase(device + ".ini");
            if (copy == null) {
                // The same unreadable file for the second time is not a copy in progress, so this device writes its own file again.
                if (isOwn && fact.equals(this.unread.get(name))) { this.unread.remove(name); continue; }
                this.unread.put(name, fact); this.found.add(settingsProblem(name)); blocked |= isOwn; continue;
            }
            if (copy.changed > changed || copy.changed == changed && copy.shared.compareTo(text) > 0) { text = copy.shared; changed = copy.changed; }
            read.put(name, fact);
        }
        if (!text.equals(first.getString("text"))) {
            Map<String, Object> values = SettingsFile.readSharedText(text);
            if (!this.player.apply(new JSONObject().put("speed", Double.parseDouble(values.get("speed").toString())).put("backward", values.get("backward")).put("forward", values.get("forward")))) { this.waiting = true; return; }
            this.merged++;
        }
        this.seen.putAll(read);
        first.put("text", text).put("changed", changed); this.save();
        if (blocked) return;
        String copy = SettingsFile.copy(ProfileData.settings(), ProfileStorage.deviceKey(this.context), changed), written = hash((device + "\n" + copy).getBytes(StandardCharsets.UTF_8));
        if (written.equals(first.optString("written")) && this.folder.list("sync").containsKey(device + ".ini")) return;
        this.seen.put(device + ".ini", this.folder.write("sync", device + ".ini", copy.getBytes(StandardCharsets.UTF_8).length, output -> output.write(copy.getBytes(StandardCharsets.UTF_8))).fact());
        first.put("written", written); this.save();
    }

    private Incoming readShared(String folder, String name, long time) throws Exception {
        byte[] data = this.read(folder, name, FILE_LIMIT); if (data.length == 0 || FolderFiles.encryptedHead(data)) throw new IOException("Incomplete file");
        Incoming result = new Incoming(); result.id = folder + "/" + name; result.folder = folder; result.name = name; result.time = time; result.data = Arrays.equals(data, FolderFiles.REMOVED) ? null : data; return result;
    }
    /** Data of null: the file was removed. */
    private SharedFolder.Item writeShared(String folder, String name, byte[] data) throws Exception { byte[] bytes = data == null ? FolderFiles.REMOVED : data; SharedFolder.Item item = this.folder.write(folder, name, bytes.length, output -> output.write(bytes)); this.files.plain(folder, name, item); return item; }
    /** Makes a usual file from an encrypted one of an earlier version: 8 bytes with the time, then the contents, or nothing for a removed file. */
    private SharedFolder.Item decryptShared(String folder, String name) throws Exception {
        byte[] bytes = FolderCrypto.decrypt(this.key.key(), this.read(folder, name, FILE_LIMIT + 65536), folder + "/" + name); if (bytes.length < 8) throw new IOException("Incomplete file");
        byte[] data = bytes.length > 8 ? Arrays.copyOfRange(bytes, 8, bytes.length) : FolderFiles.REMOVED; return this.files.replace(this.folder, folder, name, data.length, output -> output.write(data), input -> input);
    }
    private Map<String, SharedFolder.Item> local(String folder) {
        Map<String, SharedFolder.Item> result = new LinkedHashMap<>(); File[] files = new File(this.home, folder).listFiles();
        if (files != null) for (File file : files) if (file.isFile() && !file.getName().endsWith(".new") && !file.getName().endsWith(".bak")) result.put(file.getName(), new SharedFolder.Item(file.length(), file.lastModified()));
        return result;
    }
    /** An empty file is the same as no file. */
    private static String fact(SharedFolder.Item item) { return item == null || item.size == 0 ? null : item.fact(); }
    private String localFact(String folder, String name) { File file = new File(this.home, folder + "/" + name); return file.isFile() ? fact(new SharedFolder.Item(file.length(), file.lastModified())) : null; }
    private static JSONArray record(String local, String shared) { return new JSONArray().put(local == null ? JSONObject.NULL : local).put(shared == null ? JSONObject.NULL : shared); }
    private static String saved(JSONArray record, int place) { return record == null || record.isNull(place) ? null : record.optString(place); }

    /** Makes `covers` and `subs` of this device and of the folder equal. The later change of a file wins. */
    private void exchangeFiles() throws Exception {
        JSONObject codes = ProfileData.withLibrary(this.context, false, (database, settings) -> database.call(new JSONObject().put("type", "media").put("settings", settings))).getJSONObject("codes"), renamed = codes.getJSONObject("renamed");
        Set<String> live = strings(codes.getJSONArray("live")), deleted = strings(codes.getJSONArray("deleted")); List<String> bad = new ArrayList<>(); List<Incoming> incoming = new ArrayList<>(); JSONArray moves = new JSONArray(), versions = new JSONArray(); Set<String> targets = new HashSet<>();
        JSONObject before = this.saved.optJSONObject("files") == null ? new JSONObject() : this.saved.getJSONObject("files"), records = new JSONObject();
        this.lockedFiles = 0;
        for (String folder : new String[] { "covers", "subs" }) {
            Map<String, SharedFolder.Item> here = this.local(folder), there = this.folder.list(folder); Set<String> locked = new HashSet<>(); FolderFiles.finish(this.folder, folder, there); this.files.keep(folder, there.keySet());
            for (String name : new ArrayList<>(there.keySet())) {
                String id = folder + "/" + name; SharedFolder.Item item = there.get(name);
                if (ownerCode(folder, name) == null || item.size > FILE_LIMIT || !this.files.encrypted(this.folder, folder, name, item)) continue;
                if (this.key.key() == null) { locked.add(name); this.lockedFiles++; continue; }
                try { SharedFolder.Item next = this.decryptShared(folder, name); JSONArray record = before.optJSONArray(id); if (item.fact().equals(saved(record, 1))) before.put(id, record(saved(record, 0), next.fact())); there.put(name, next); this.unread.remove(id); }
                catch (Exception failure) {
                    PlaybackDiagnostics.record("exchange.file.plain", "Cannot make a usual file from an encrypted one", failure);
                    // The same unreadable file for the second time is not a copy in progress. The file of this device replaces it below.
                    if (item.fact().equals(this.unread.get(id)) && fact(here.get(name)) != null) { before.remove(id); continue; }
                    this.unread.put(id, item.fact()); bad.add(id); locked.add(name);
                }
            }
            Set<String> names = new LinkedHashSet<>(here.keySet()); names.addAll(there.keySet());
            for (String name : names) {
                String code = ownerCode(folder, name), next = code == null ? null : renamed.optString(code, null), id = folder + "/" + name;
                if (code == null || next == null && !deleted.contains(code)) continue;
                String target = next == null ? null : next + name.substring(code.length()); boolean waits = target != null && locked.contains(name);
                // A locked file gets its new name after it becomes a usual one.
                if (target != null && !waits && there.containsKey(name) && !there.containsKey(target)) {
                    try { there.put(target, this.writeShared(folder, target, this.readShared(folder, name, 0).data)); }
                    catch (Exception incomplete) { bad.add(id); continue; }
                }
                if (!waits && there.remove(name) != null) this.folder.remove(folder, name);
                if (here.remove(name) != null) { moves.put(new JSONObject().put("folder", folder).put("name", name).put("to", target == null ? JSONObject.NULL : target)); if (target != null) targets.add(folder + "/" + target); }
            }
            names = new LinkedHashSet<>(here.keySet()); names.addAll(there.keySet()); for (Iterator<String> keys = before.keys(); keys.hasNext();) { String id = keys.next(); if (id.startsWith(folder + "/")) names.add(id.substring(folder.length() + 1)); }
            for (String name : names) {
                String id = folder + "/" + name, code = ownerCode(folder, name); JSONArray record = before.optJSONArray(id); SharedFolder.Item local = here.get(name), shared = there.get(name);
                // An unknown file can belong to a recording whose library did not arrive yet.
                if (code == null || !live.contains(code)) { if (record != null && (local != null || shared != null)) records.put(id, record); continue; }
                // A file that moves to this name in this run is compared in the next one.
                if (targets.contains(id)) continue;
                if (locked.contains(name)) { if (record != null) records.put(id, record); continue; }
                String localFact = fact(local), sharedFact = shared == null ? null : shared.fact(); boolean localChanged = !Objects.equals(localFact, saved(record, 0)), sharedChanged = !Objects.equals(sharedFact, saved(record, 1));
                if (Math.max(local == null ? 0 : local.size, shared == null ? 0 : shared.size) > FILE_LIMIT) { this.found.add(this.largeFileProblem(id)); if (record != null) records.put(id, record); continue; }
                boolean upload = shared == null ? localFact != null : !sharedChanged && localChanged; Incoming file = null; byte[] own = null;
                if (shared == null && localFact == null) continue;
                if (shared != null && !sharedChanged && !localChanged) { records.put(id, record); continue; }
                if (!upload) {
                    try { file = this.readShared(folder, name, shared.time); this.unread.remove(id); }
                    catch (Exception incomplete) {
                        // The same unreadable file for the second time is not a copy in progress.
                        if (localFact != null && sharedFact.equals(this.unread.get(id))) { this.unread.remove(id); upload = true; }
                        else { this.unread.put(id, sharedFact); bad.add(id); if (record != null) records.put(id, record); continue; }
                    }
                }
                if (localFact != null) own = LibraryFiles.read(new File(this.home, id));
                boolean conflict = false;
                if (file != null && !upload) {
                    if (Arrays.equals(own, file.data)) { records.put(id, record(localFact, sharedFact)); continue; }
                    upload = localChanged && local != null && local.time > file.time;
                    // Both devices changed this subtitle file: the later one wins, and the other one stays on this device as another version (src/data/db/versions.ts).
                    conflict = folder.equals("subs") && localChanged && own != null && file.data != null;
                }
                if (conflict) versions.put(new JSONObject().put("id", id).put("text", new String(upload ? file.data : own, StandardCharsets.UTF_8)).put("changed", (upload ? file.time : local.time) / 1000));
                if (upload) { records.put(id, record(localFact, this.writeShared(folder, name, own).fact())); continue; }
                file.local = localFact; file.shared = sharedFact; incoming.add(file);
                if (record != null) records.put(id, record);
            }
        }
        if (!incoming.isEmpty() || moves.length() > 0 || versions.length() > 0) this.takeFiles(incoming, moves, versions, records, bad);
        if (!bad.isEmpty()) this.found.add(filesProblem(bad));
        if (!this.waiting) this.copies.removeDeleted(this.folder, deleted);
        this.saved.put("files", records); this.save();
    }
    private void takeFiles(List<Incoming> incoming, JSONArray moves, JSONArray versions, JSONObject records, List<String> bad) throws Exception {
        if (!this.player.capture().paused) { this.waiting = true; return; }
        List<Incoming> ready = new ArrayList<>();
        try {
            JSONObject result = ProfileData.withLibrary(this.context, true, (database, settings) -> {
                JSONArray names = new JSONArray();
                // A file that changed after the comparison waits for the next run.
                for (Incoming file : incoming) if (Objects.equals(this.localFact(file.folder, file.name), file.local)) {
                    ready.add(file); JSONObject name = new JSONObject().put("folder", file.folder).put("name", file.name);
                    if (file.data == null) moves.put(name.put("to", JSONObject.NULL)); else { LibraryFiles.write(new File(this.home, "incoming-" + file.folder + "/" + file.name), file.data); names.put(name); }
                }
                return database.call(new JSONObject().put("type", "accept").put("names", names).put("moves", moves).put("versions", versions).put("settings", settings));
            });
            Set<String> accepted = new HashSet<>(); JSONArray list = result.getJSONArray("accepted"); for (int idx = 0; idx < list.length(); idx++) accepted.add(list.getJSONObject(idx).getString("folder") + "/" + list.getJSONObject(idx).getString("name"));
            // A complete file that the library did not take breaks a size limit of the library; the message names its recording (exchange-limits.ts).
            Set<String> refused = new HashSet<>(); JSONArray limits = result.optJSONArray("refused"); if (limits != null) for (int idx = 0; idx < limits.length(); idx++) { refused.add(limits.getJSONObject(idx).getString("id")); this.found.add(limits.getJSONObject(idx).getString("message")); }
            if (!result.isNull("store")) this.merged++;
            for (Incoming file : ready) {
                if (file.data != null && !accepted.contains(file.id)) { if (!refused.contains(file.id)) bad.add(file.id); continue; }
                if (file.data != null && !new File(this.home, file.id).setLastModified(file.time)) PlaybackDiagnostics.record("exchange.file.time", "Cannot keep the time of a file from the library folder");
                records.put(file.id, record(this.localFact(file.folder, file.name), file.shared));
            }
        } finally { for (Incoming file : ready) if (file.data != null) LibraryFiles.remove(new File(this.home, "incoming-" + file.folder + "/" + file.name)); }
    }
    private static Set<String> strings(JSONArray list) throws Exception { Set<String> result = new HashSet<>(); for (int idx = 0; idx < list.length(); idx++) result.add(list.getString(idx)); return result; }

    /** One exchange. False: it did not finish. */
    private boolean exchange() {
        this.found = new ArrayList<>(); this.waiting = false; this.running = true; this.startedAt = System.currentTimeMillis(); boolean complete = true;
        try {
            String device = device(); this.player.collect();
            JSONArray files = this.player.files(); ProfileData.withLibrary(this.context, false, (database, settings) -> database.call(new JSONObject().put("type", "files").put("files", files).put("settings", settings)));
            // A server without a connection is usual for a phone. The next exchange tries again.
            if (!this.attach()) return this.folder == null || this.folder instanceof DavFolder;
            if (held()) return true;
            if (!validDevice(device)) { this.found.add(nameProblem(device)); return true; }
            if (this.readDevices(device)) this.publish(device);
            if (this.sameName) this.found.add(sameNameProblem(device));
            this.exchangeFiles();
            this.exchangeSettings(device);
            this.copies.refresh(); if (!this.paidNetwork()) this.copies.copyMissing(this.automatic());
            this.save(); if (!this.waiting) this.finishedAt = System.currentTimeMillis();
        } catch (Exception failure) { complete = false; PlaybackDiagnostics.record("exchange.failed", "The exchange with the library folder failed", failure); this.found.add(LibraryChanged.in(failure) ? CHANGED : this.failed()); }
        finally { this.running = false; this.problems = this.found; }
        return complete;
    }
    boolean sync() throws Exception { return this.run(this::exchange); }
    void soonSync() { this.worker.execute(this::exchange); }
    /** Waits for the copies of audio and video, so a background task does not end before them. */
    void waitForCopies() throws Exception { this.copies.await(); }
    void cancelCopies() { this.copies.cancel(); }
    /** Stops the work of this object. The application keeps one object; tests stop theirs before they remove the data of the application. */
    void close() throws InterruptedException { this.copies.cancel(); this.worker.shutdown(); if (!this.worker.awaitTermination(30, TimeUnit.SECONDS)) throw new IllegalStateException("The exchange did not stop"); }

    /** Automatic copies of audio and video go to a server only through a network without a data limit. */
    private boolean paidNetwork() { return this.folder instanceof DavFolder && this.context.getSystemService(ConnectivityManager.class).isActiveNetworkMetered(); }
    /** Finds the folder at the start of the application. */
    private void look() { try { this.attach(); if (this.status.equals("open")) this.copies.refresh(); } catch (Exception failure) { PlaybackDiagnostics.record("exchange.server.start", "Cannot read the WebDAV folder", failure); } }
    /** Null disconnects the folder. The files there stay. */
    void setFolder(SharedFolder next) throws Exception { this.copies.cancel(); this.run(() -> { this.folder = next; this.seen.clear(); this.unread.clear(); if (next != null && !ProfileData.values("sync").containsKey("DeviceName")) ProfileData.edit("sync", false, Collections.singletonMap("DeviceName", device())); this.attach(); if (this.status.equals("open")) this.copies.refresh(); return null; }); }
    /**
     * Replaces the library and settings after the person agreed. The snapshot of this device in the folder has the replaced data, so it stays known as an own file: it is not joined, and the next exchange writes it again.
     * Target: the folder that becomes the exchange folder, or null for the present one. The caller starts the application again; until then there is no exchange.
     */
    void replace(ProfileData.Folder earlier, String owner, SharedFolder target) throws Exception { this.copies.cancel(); this.run(() -> {
        SharedFolder next = target == null ? this.folder : target; String place = this.saved.optString("place"); List<String> own = this.own(); boolean same = next != null && place.equals(next.id());
        JSONObject state = new JSONObject().put("place", place).put("key", this.saved.optString("key")).put("device", this.saved.optString("device")).put("own", new JSONArray(own));
        if (next != null && (!same || own.isEmpty())) {
            JSONArray known = new JSONArray(); for (Map.Entry<String, SharedFolder.Item> file : next.list("sync").entrySet()) if (file.getKey().equalsIgnoreCase(device() + ".db") && file.getValue().size <= SNAPSHOT_LIMIT) known.put(hash(read(next, "sync", file.getKey(), SNAPSHOT_LIMIT)));
            state.put(same ? "own" : "replaced", known);
        }
        ProfileData.adopt(this.context, earlier, owner, state); this.folder = null; this.status = "off"; return null;
    }); }
    /** The newest settings that this phone wrote to the folder, by the device name. Null: there are none. It changes nothing. */
    static Map.Entry<String, SettingsFile.Copy> ownSettings(Context context, SharedFolder source) throws Exception {
        String key = ProfileStorage.deviceKey(context); Map.Entry<String, SettingsFile.Copy> best = null; long time = -1;
        for (Map.Entry<String, SharedFolder.Item> file : source.list("sync").entrySet()) {
            String from = deviceOf(file.getKey(), ".ini"); if (from == null || file.getValue().size > SETTINGS_LIMIT || file.getValue().time <= time) continue;
            SettingsFile.Copy copy = SettingsFile.readCopy(new String(read(source, "sync", file.getKey(), SETTINGS_LIMIT), StandardCharsets.UTF_8));
            if (copy != null && key.equals(copy.device)) { best = new java.util.AbstractMap.SimpleEntry<>(from, copy); time = file.getValue().time; }
        }
        return best;
    }
    /** For a new installation: takes the settings that this phone wrote to the folder earlier. The library follows with the first exchange, after the password when it is encrypted. False: there is no such copy, or this installation already used an exchange. */
    boolean restoreSettings(SharedFolder source) throws Exception { return this.run(() -> {
        if (ProfileData.values("sync").containsKey("DeviceName")) return false;
        this.folder = source; source.check(); Map.Entry<String, SettingsFile.Copy> own = ownSettings(this.context, source); if (own == null) return false;
        SettingsFile.Copy best = own.getValue(); ProfileData.restoreSettings(best.sections); ProfileData.edit("sync", false, Collections.singletonMap("DeviceName", own.getKey()));
        this.saved.put("shared", new JSONObject().put("text", best.shared).put("changed", best.changed).put("written", "")); this.save(); ProfileData.save();
        return true;
    }); }

    /** A command of the interface. src/library-exchange.ts owns the protocol. */
    JSONObject request(JSONObject command) throws Exception {
        String type = command.getString("type"), recoveryKey = null;
        switch (type) {
            case "state": return this.state();
            case "sync": this.sync(); return this.state();
            // After the pause the libraries of the other devices are read again, as after a restart.
            case "resume": this.run(() -> { hold(false); this.seen.clear(); return null; }); this.sync(); return this.state();
            case "cancel-media": this.copies.cancel(); return this.state();
            case "copy-media": this.copies.copy(command.getString("mediaId")); return this.state();
            case "restore-media": this.copies.restore(command.getString("name")); return this.state();
            case "remove-media": this.run(() -> { this.copies.remove(command.getString("name")); return null; }); return this.state();
            case "media": case "media-mode":
                this.run(() -> { if (type.equals("media-mode")) ProfileData.edit("sync", false, Collections.singletonMap("CopyMedia", command.getBoolean("auto") ? "auto" : "manual")); this.copies.refresh(); return null; });
                if (!this.paidNetwork()) this.copies.copyMissing(this.automatic());
                return this.state();
            case "settings":
                String device = command.getString("device"); int minutes = command.getInt("minutes");
                if (!validDevice(device)) throw new FolderKey.KeyException(nameProblem(device));
                if (minutes < 0 || minutes > 10080) throw new IllegalArgumentException("Invalid number of minutes");
                Map<String, Object> values = new HashMap<>(); values.put("DeviceName", device); values.put("EveryMin", minutes);
                this.run(() -> { this.sameName = false; ProfileData.edit("sync", false, values); return null; });
                break;
            default:
                try {
                    recoveryKey = this.run(() -> {
                        this.attach(); String created = null;
                        switch (type) {
                            case "set-password": created = this.key.create(this.folder, command.getString("password"), command.getBoolean("remember")); encrypt(true); break;
                            // The next exchange writes the library of this device again.
                            case "encrypt": if (command.getBoolean("value") && this.key.key() == null) throw new FolderKey.KeyException(PASSWORD_FIRST); encrypt(command.getBoolean("value")); break;
                            case "unlock": this.key.unlock(command.getString("password"), command.getBoolean("remember")); break;
                            case "change-password": this.key.change(this.folder, command.getString("current"), command.getString("next")); break;
                            case "reset-password": this.key.reset(this.folder, command.getString("recoveryKey"), command.getString("password")); break;
                            case "remember": this.key.remember(command.getBoolean("value"), command.getString("password")); break;
                            default: throw new IllegalArgumentException("Unknown exchange command");
                        }
                        this.attach(); return created;
                    });
                } catch (FolderKey.KeyException known) { throw known; }
                catch (Exception failure) { PlaybackDiagnostics.record("exchange.command.failed", "Cannot change the password of the library folder", failure); throw new FolderKey.KeyException(this.failed()); }
        }
        if (Arrays.asList("settings", "encrypt", "set-password", "unlock", "reset-password").contains(type) && this.status.equals("open")) this.soonSync();
        JSONObject result = this.state(); return recoveryKey == null ? result : result.put("recoveryKey", recoveryKey);
    }
}

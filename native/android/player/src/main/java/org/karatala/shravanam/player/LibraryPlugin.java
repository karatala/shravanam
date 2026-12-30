package org.karatala.shravanam.player;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

@CapacitorPlugin(name = "ShravanamLibrary")
public final class LibraryPlugin extends Plugin {
    /** An exported archive or text file. Subtitles and transcripts have their own limit since 2026-12-28 (model.ts), so an archive can be larger than the 16 MiB library; 64 MiB is the library-file limit of Android. */
    private static final int MAX_ARCHIVE = 64 * 1024 * 1024;
    /** A library file or copy: the page opens it with SQLite in the WebView, which takes about 5 to 9 times its size in memory (androidLibraryFileBytes). */
    private static final int MAX_FILE = 64 * 1024 * 1024;
    static final int MAX_STORE = 52 * 1024 * 1024;
    static final Object fileLock = new Object();
    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private boolean saving;
    private boolean choosingRelink;
    private int relinkSequence;
    // The library can still open or join changes of other devices, so its reads and writes do not hold the thread of all plugins.
    private final java.util.concurrent.ExecutorService documents = java.util.concurrent.Executors.newSingleThreadExecutor();
    private String relinkToken;
    private MediaFile relinkMedia;

    static byte[] readBounded(InputStream input, int limit) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = input.read(buffer)) != -1) {
            if (output.size() + count > limit) throw new IOException("Data too large");
            output.write(buffer, 0, count);
        }
        return output.toByteArray();
    }

    /** "space" when the memory of the phone is full: the interface then says what to free. The save itself is a transaction, so the earlier data stays. */
    static String saveFailure(Throwable failure) {
        int depth = 0;
        for (Throwable cause = failure; cause != null && depth++ < 8; cause = cause.getCause()) {
            String message = String.valueOf(cause.getMessage()).toLowerCase(java.util.Locale.ROOT);
            if (cause instanceof android.database.sqlite.SQLiteFullException || message.contains("enospc") || message.contains("no space left") || message.contains("database or disk is full")) return "space";
        }
        return "storage";
    }

    static String libraryDeviceId(android.content.Context context) throws Exception {
        return portableLibrary(context).getString("deviceId");
    }
    static JSONObject portableLibrary(android.content.Context context) throws Exception {
        return new JSONObject(readDocument(context, "library").getString("data"));
    }
    private static String checked(String name) throws IOException { if (!ProfileData.documents.contains(name)) throw new IOException("Unknown library file"); return name; }
    static long documentVersion(android.content.Context context, String name) throws Exception { return ProfileData.version(context, checked(name)); }
    static JSObject readDocument(android.content.Context context, String name) throws Exception { return ProfileData.read(context, checked(name)); }
    static long writeDocument(android.content.Context context, String name, long expected, String data) throws Exception { return writeDocument(context, name, expected, data, null); }
    static long writeDocument(android.content.Context context, String name, long expected, String data, ProfileData.LibraryChange change) throws Exception {
        byte[] bytes = data.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_STORE) throw new IOException("Data too large");
        synchronized (fileLock) { return ProfileData.write(context, checked(name), expected, bytes, change); }
    }

    @PluginMethod
    public void read(PluginCall call) {
        this.documents.execute(() -> {
            try {
                String name = call.getString("name", ""); long known = call.getData().optLong("known", -1);
                // The page already has the text of this version, so the large text does not go through the bridge again.
                call.resolve(known > 0 && documentVersion(this.getContext(), name) == known ? new JSObject().put("version", known).put("same", true) : readDocument(this.getContext(), name));
            }
            catch (Exception failure) { PlaybackDiagnostics.record("library.read.failed", "Cannot read the library", failure); call.reject("Cannot read library file", "storage"); }
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        this.documents.execute(() -> {
            try {
                String name = call.getString("name", ""), change = call.getString("change"); long started = android.os.SystemClock.elapsedRealtime();
                long version = writeDocument(this.getContext(), name, call.getData().optLong("version", -1), call.getString("data", ""), change == null ? null : new ProfileData.LibraryChange(change, call.getString("previous")));
                // The answer comes after the write, so "saved" in the interface means saved on the device.
                ProfileData.afterWrite(name, () -> call.resolve(new JSObject().put("version", version).put("savedMs", android.os.SystemClock.elapsedRealtime() - started)));
            } catch (LibraryChanged changed) { call.reject("Library changed", "changed"); }
            catch (Exception failure) { PlaybackDiagnostics.record("library.write.failed", "Cannot save the library", failure); call.reject("Cannot save library file", saveFailure(failure)); }
        });
    }

    @PluginMethod
    public void importLibrary(PluginCall call) {
      this.documents.execute(() -> {
        try {
            boolean check = Boolean.TRUE.equals(call.getBoolean("check", false));
            JSONObject request = new JSONObject().put("type", "import").put("library", call.getString("library", "")).put("prefer", call.getString("prefer", "saved")).put("check", check).putOpt("revision", call.getString("revision"));
            JSONObject result = ProfileData.withLibrary(this.getContext(), !check, (database, settings) -> database.call(request.put("settings", settings)));
            JSObject answer = new JSObject();
            for (String name : new String[] { "added", "conflicts", "duplicates", "failed" }) answer.put(name, result.opt(name));
            call.resolve(answer);
        } catch (Exception failure) { PlaybackDiagnostics.record("library.import.failed", "Cannot import the archive", failure); call.reject("Cannot save library file", saveFailure(failure)); }
      });
    }

    /** Joins a library file that the person opened, in the form of a database that the page made from it, or replaces the library with it. `check` only counts; nothing changes. A replacement only on this phone puts the exchange with the folder on pause. */
    @PluginMethod
    public void joinLibraryFile(PluginCall call) {
      String data = call.getString("file", "");
      call.getData().remove("file");
      this.documents.execute(() -> {
        File staged = null;
        try {
            byte[] bytes = android.util.Base64.decode(data, android.util.Base64.DEFAULT);
            if (bytes.length == 0 || bytes.length > MAX_FILE) { call.reject("The library file is empty or too large", "size"); return; }
            staged = File.createTempFile("shravanam-join-", ".db", this.getContext().getCacheDir());
            try (OutputStream output = new FileOutputStream(staged)) { output.write(bytes); }
            boolean check = Boolean.TRUE.equals(call.getBoolean("check", true)), revive = Boolean.TRUE.equals(call.getBoolean("revive", false)), replace = Boolean.TRUE.equals(call.getBoolean("replace", false)), everywhere = Boolean.TRUE.equals(call.getBoolean("everywhere", false));
            File file = staged;
            JSONObject result = ProfileData.withLibrary(this.getContext(), !check, (database, settings) -> database.joinFile(file, revive, check, replace, everywhere, null, settings, call.getString("revision")));
            if (result.has("failed")) { call.reject("Cannot join the library file", result.getString("failed")); return; }
            if (replace && !everywhere && !check && result.getBoolean("changed") && LibraryExchange.connected(this.getContext())) LibraryExchange.hold(true);
            call.resolve(new JSObject().put("changed", result.getBoolean("changed")).put("counts", result.getJSONObject("counts")));
        } catch (Exception failure) { PlaybackDiagnostics.record("library.join.failed", "Cannot join the library file", failure); call.reject("Cannot save library file", saveFailure(failure)); }
        finally { if (staged != null) staged.delete(); }
      });
    }

    @PluginMethod
    public void sha256(PluginCall call) {
        try {
            byte[] bytes = call.getString("text", "").getBytes(StandardCharsets.UTF_8);
            StringBuilder hash = new StringBuilder();
            for (byte value : MessageDigest.getInstance("SHA-256").digest(bytes)) {
                hash.append(Character.forDigit((value >>> 4) & 15, 16)).append(Character.forDigit(value & 15, 16));
            }
            call.resolve(new JSObject().put("hash", hash.toString()));
        } catch (Exception failure) { call.reject("Cannot check archive integrity"); }
    }

    @PluginMethod
    public void saveArchive(PluginCall call) {
        this.prepareDocument(call, call.getString("archive", "").getBytes(StandardCharsets.UTF_8), "application/json", call.getString("filename", "shravanam-library.json"), MAX_ARCHIVE);
    }

    @PluginMethod
    public void saveDocument(PluginCall call) {
        String mime = call.getString("mime", "");
        String filename = call.getString("filename", "");
        String extension = "application/json".equals(mime) ? "json" : "text/markdown".equals(mime) ? "md" : "text/vtt".equals(mime) ? "vtt" : "application/x-subrip".equals(mime) ? "srt" : "";
        if (extension.isEmpty() || !filename.matches("[A-Za-z0-9_-]{1,100}\\." + extension)) { call.reject("Choose JSON, Markdown, SRT or VTT for text export"); return; }
        this.prepareDocument(call, call.getString("text", "").getBytes(StandardCharsets.UTF_8), mime, filename, MAX_ARCHIVE);
    }

    /** The snapshot of the current library, the same one that goes to the library folder: no local path, file grant or secret. The page checks it before it saves it with saveCopy. */
    @PluginMethod
    public void copyLibrary(PluginCall call) {
        this.documents.execute(() -> {
            try {
                byte[][] copy = new byte[1][];
                ProfileData.withLibrary(this.getContext(), false, (database, settings) -> { copy[0] = database.snapshot(settings); return new JSONObject(); });
                if (copy[0].length > MAX_FILE) { call.reject("The library is too large for a copy on this device", "size"); return; }
                call.resolve(new JSObject().put("copy", android.util.Base64.encodeToString(copy[0], android.util.Base64.NO_WRAP)));
            } catch (Exception failure) { PlaybackDiagnostics.record("library.copy.failed", "Cannot copy the library", failure); call.reject("Cannot copy the library", "storage"); }
        });
    }

    @PluginMethod
    public void saveCopy(PluginCall call) {
        String filename = call.getString("filename", "");
        if (!filename.matches("shravanam-copy-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}\\.db")) { call.reject("Use a name such as shravanam-copy-2026-12-26-0130.db"); return; }
        byte[] bytes;
        try { bytes = android.util.Base64.decode(call.getString("copy", ""), android.util.Base64.DEFAULT); } catch (IllegalArgumentException damaged) { call.reject("The copy is damaged"); return; }
        this.prepareDocument(call, bytes, "application/vnd.sqlite3", filename, MAX_FILE);
    }

    private void prepareDocument(PluginCall call, byte[] bytes, String mime, String filename, int limit) {
        if (this.saving) { call.reject("Finish the open file dialog first"); return; }
        if (bytes.length > limit) { call.reject("Archive too large"); return; }
        // Capacitor saves picker call arguments in the Activity bundle. Keep only the cache filename there.
        call.getData().remove("archive");
        call.getData().remove("text");
        call.getData().remove("copy");
        File staged = null;
        try {
            staged = File.createTempFile("shravanam-export-", ".json", this.getContext().getCacheDir());
            try (OutputStream output = new FileOutputStream(staged)) { output.write(bytes); }
            call.getData().put("staged", staged.getName());
        } catch (IOException failure) {
            if (staged != null) staged.delete();
            call.reject("Cannot prepare archive");
            return;
        }
        this.saving = true;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        try { this.startActivityForResult(call, intent, "destinationSelected"); }
        catch (Exception failure) { this.saving = false; staged.delete(); call.reject("Cannot open the file picker"); }
    }

    @ActivityCallback
    private void destinationSelected(PluginCall call, ActivityResult result) {
        this.saving = false;
        if (call == null) return;
        String name = call.getString("staged", "");
        if (!name.matches("shravanam-export-[A-Za-z0-9_-]+\\.json")) { call.reject("Export has expired"); return; }
        File staged = new File(this.getContext().getCacheDir(), name);
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) { staged.delete(); call.resolve(new JSObject().put("saved", false)); return; }
        this.getBridge().execute(() -> {
            try (InputStream input = new FileInputStream(staged); OutputStream output = this.getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (output == null) throw new IOException("Cannot open document");
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            } catch (Exception failure) { call.reject("Cannot write the selected file"); return; }
            finally { staged.delete(); }
            call.resolve(new JSObject().put("saved", true));
        });
    }

    @PluginMethod
    public void pickRelink(PluginCall call) {
        if (this.choosingRelink) {call.reject("Finish the open file selection first"); return;}
        this.choosingRelink = true;
        this.relinkMedia = null;
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        picker.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"audio/*", "video/*"});
        try {this.startActivityForResult(call,picker,"relinkSelected");}
        catch(Exception failure) {this.choosingRelink=false; call.reject("Cannot open the file picker");}
    }

    @ActivityCallback
    private void relinkSelected(PluginCall call, ActivityResult result) {
        this.choosingRelink = false;
        if(call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if(result.getResultCode() != Activity.RESULT_OK || uri == null) {call.resolve(new JSObject().put("cancelled",true));return;}
        try {this.getContext().getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);} catch(SecurityException failure) { /* The selected document may have a temporary grant. */ }
        this.files.execute(() -> {
            try {
                JSONObject types;
                try(InputStream input=this.getContext().getResources().openRawResource(R.raw.shravanam_media_types)) {types=new JSONObject(new String(readBounded(input,128*1024),StandardCharsets.UTF_8));}
                MediaFile media=MediaFile.read(this.getContext().getContentResolver(),uri,types,new android.os.CancellationSignal());
                MessageDigest digest=MessageDigest.getInstance("SHA-256"); long size=0; long deadline=android.os.SystemClock.elapsedRealtime()+600000;
                try(InputStream input=this.getContext().getContentResolver().openInputStream(uri)) {
                    if(input == null) throw new IOException("Cannot read selected document");
                    byte[] buffer=new byte[65536];int count;
                    while((count=input.read(buffer))!=-1) {if(Thread.currentThread().isInterrupted() || android.os.SystemClock.elapsedRealtime()>deadline) throw new IOException("File check timed out");digest.update(buffer,0,count);size+=count;}
                }
                MediaFile after=MediaFile.read(this.getContext().getContentResolver(),uri,types,new android.os.CancellationSignal());
                if(!media.stored().toString().equals(after.stored().toString())) throw new IOException("File changed while reading");
                StringBuilder hash=new StringBuilder();for(byte value:digest.digest()) {hash.append(Character.forDigit((value>>>4)&15,16)).append(Character.forDigit(value&15,16));}
                JSONObject metadata=after.portable().optJSONObject("file");
                long modified=metadata == null ? 0 : metadata.optLong("lastModified",0);
                this.relinkMedia=after; this.relinkToken="relink-"+(++this.relinkSequence);
                JSObject identity=new JSObject().put("name",after.name).put("size",size).put("lastModified",modified).put("sha256",hash.toString());
                call.resolve(new JSObject().put("token",this.relinkToken).put("key",after.id).put("kind",after.kind).put("file",identity));
            }catch(Exception failure) {call.reject("Cannot check selected file. Select a readable audio/video file and try again.");}
        });
    }

    @PluginMethod
    public void acceptRelink(PluginCall call) {
        if(this.relinkMedia == null || !call.getString("token", "").equals(this.relinkToken)) {call.reject("Select the file again");return;}
        MediaFile file=this.relinkMedia;
        this.getActivity().runOnUiThread(() -> {
            try {
                if(PlaybackService.instance != null) PlaybackService.instance.registerRelink(file);
                else {
                    android.content.SharedPreferences settings=ProfilePreferences.get(this.getContext(), "shravanam.playback");
                    org.json.JSONArray saved=new org.json.JSONArray();saved.put(file.stored());
                    org.json.JSONArray old=new org.json.JSONArray(settings.getString("recent","[]"));
                    for(int idx=0;idx<old.length() && saved.length()<20;idx++) {JSONObject entry=old.getJSONObject(idx);if(!file.uri.toString().equals(entry.optString("uri"))) saved.put(entry);}
                    if(!settings.edit().putString("recent",saved.toString()).commit()) throw new IOException("Cannot save file access");
                }
                call.resolve(new JSObject().put("saved",true));
            }catch(Exception failure) {call.reject("Cannot retain selected file access");}
        });
    }

    @Override protected void handleOnDestroy() {
        this.documents.shutdown();
        this.files.shutdownNow();
        super.handleOnDestroy();
    }
}

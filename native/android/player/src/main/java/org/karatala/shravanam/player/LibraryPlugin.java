package org.karatala.shravanam.player;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.AtomicFile;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import org.json.JSONObject;

@CapacitorPlugin(name = "ShravanamLibrary")
public final class LibraryPlugin extends Plugin {
    private static final int MAX_ARCHIVE = 16 * 1024 * 1024;
    private static final int MAX_STORE = 52 * 1024 * 1024;
    static final Object fileLock = new Object();
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final OkHttpClient client = new OkHttpClient.Builder().callTimeout(30, TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build();
    private boolean saving;
    private boolean choosingRelink;
    private int relinkSequence;
    private String relinkToken;
    private MediaFile relinkMedia;

    private AtomicFile file(PluginCall call) throws IOException {
        String name = call.getString("name", "");
        if (!name.matches("library|webdav|backup|schedule")) throw new IOException("Unknown library file");
        return new AtomicFile(new File(this.getContext().getNoBackupFilesDir(), "portable-" + name));
    }

    private static byte[] readBounded(InputStream input, int limit) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = input.read(buffer)) != -1) {
            if (output.size() + count > limit) throw new IOException("Data too large");
            output.write(buffer, 0, count);
        }
        return output.toByteArray();
    }

    static String libraryDeviceId(android.content.Context context) throws Exception {
        return portableLibrary(context).getString("deviceId");
    }
    static JSONObject portableLibrary(android.content.Context context) throws Exception {
        return new JSONObject(readDocument(context, "library").getString("data"));
    }
    static long documentVersion(android.content.Context context, String name) throws Exception {
        if (!name.matches("library|webdav|backup|schedule")) throw new IOException("Unknown library file");
        AtomicFile file = new AtomicFile(new File(context.getNoBackupFilesDir(), "portable-" + name));
        synchronized (fileLock) {
            try (DataInputStream input = new DataInputStream(file.openRead())) { return input.readLong(); }
            catch (FileNotFoundException failure) { if (file.getBaseFile().exists()) throw failure; return 0; }
        }
    }
    static JSObject readDocument(android.content.Context context, String name) throws Exception {
        if (!name.matches("library|webdav|backup|schedule")) throw new IOException("Unknown library file");
        AtomicFile file = new AtomicFile(new File(context.getNoBackupFilesDir(), "portable-" + name));
        synchronized (fileLock) {
            try (DataInputStream input = new DataInputStream(file.openRead())) { return new JSObject().put("version", input.readLong()).put("data", new String(readBounded(input, MAX_STORE), StandardCharsets.UTF_8)); }
            catch (FileNotFoundException failure) { if (file.getBaseFile().exists()) throw failure; return new JSObject().put("version", 0).put("data", JSONObject.NULL); }
        }
    }
    static long writeDocument(android.content.Context context, String name, long expected, String data) throws Exception {
        ProfileCopy.checkNotFrozen();
        long version = storeDocument(context, name, expected, data);
        ProfileCopy.changed(context, 60);
        return version;
    }
    /** Only for data from the chosen folder: it replaces the private copy and is not a new change. */
    static void replaceDocument(android.content.Context context, String name, String data) throws Exception {
        synchronized (fileLock) { storeDocument(context, name, documentVersion(context, name), data); }
    }
    private static long storeDocument(android.content.Context context, String name, long expected, String data) throws Exception {
        if (!name.matches("library|webdav|backup|schedule")) throw new IOException("Unknown library file");
        byte[] bytes = data.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_STORE) throw new IOException("Data too large");
        AtomicFile file = new AtomicFile(new File(context.getNoBackupFilesDir(), "portable-" + name));
        synchronized (fileLock) {
            long current = version(file);
            if (current != expected) throw new IllegalStateException("Library changed");
            FileOutputStream stream = file.startWrite();
            try { DataOutputStream output = new DataOutputStream(stream); output.writeLong(current + 1); output.write(bytes); file.finishWrite(stream); }
            catch (Exception failure) { file.failWrite(stream); throw failure; }
            return current + 1;
        }
    }

    private static long version(AtomicFile file) throws IOException {
        try (DataInputStream input = new DataInputStream(file.openRead())) { return input.readLong(); }
        catch (FileNotFoundException failure) { if (file.getBaseFile().exists()) throw failure; return 0; }
    }

    @PluginMethod
    public void read(PluginCall call) {
        try {
            AtomicFile file = this.file(call);
            synchronized (fileLock) {
                try (DataInputStream input = new DataInputStream(file.openRead())) {
                    call.resolve(new JSObject().put("version", input.readLong()).put("data", new String(readBounded(input, MAX_STORE), StandardCharsets.UTF_8)));
                } catch (FileNotFoundException failure) {
                    if (file.getBaseFile().exists()) throw failure;
                    call.resolve(new JSObject().put("version", 0).put("data", JSONObject.NULL));
                }
            }
        } catch (Exception failure) { call.reject("Cannot read library file", "storage"); }
    }

    @PluginMethod
    public void write(PluginCall call) {
        try {
            AtomicFile file = this.file(call);
            byte[] bytes = call.getString("data", "").getBytes(StandardCharsets.UTF_8);
            if (bytes.length > MAX_STORE) throw new IOException("Data too large");
            ProfileCopy.checkNotFrozen();
            synchronized (fileLock) {
                long current = version(file);
                if (current != call.getData().optLong("version", -1)) { call.reject("Library changed", "changed"); return; }
                FileOutputStream stream = file.startWrite();
                try {
                    DataOutputStream output = new DataOutputStream(stream);
                    output.writeLong(current + 1);
                    output.write(bytes);
                    file.finishWrite(stream);
                } catch (Exception failure) { file.failWrite(stream); throw failure; }
                ProfileCopy.changed(this.getContext(), 60);
                call.resolve(new JSObject().put("version", current + 1));
            }
        } catch (Exception failure) { call.reject("Cannot save library file", "storage"); }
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
    public void dav(PluginCall call) {
        this.network.execute(() -> {
            try {
                URI uri = new URI(call.getString("url", ""));
                String method = call.getString("method", "");
                if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getRawUserInfo() != null || uri.getRawFragment() != null || uri.getRawQuery() != null) throw new IOException("Invalid destination");
                boolean folder = uri.getRawPath().endsWith("/shravanam-v1/");
                boolean snapshot = uri.getRawPath().matches(".*/shravanam-v1/d[a-f0-9]{32}\\.json");
                if (!(folder && method.matches("MKCOL|PROPFIND") || snapshot && method.matches("PUT|GET"))) throw new IOException("Invalid WebDAV request");
                Request.Builder request = new Request.Builder().url(uri.toString());
                JSObject headers = call.getObject("headers", new JSObject());
                for (Iterator<String> keys = headers.keys(); keys.hasNext();) {
                    String name = keys.next();
                    if (!name.toLowerCase(Locale.ROOT).matches("authorization|depth|if-match|if-none-match|content-type")) throw new IOException("Invalid header");
                    request.header(name, headers.getString(name));
                }
                byte[] bytes = call.getString("body", "").getBytes(StandardCharsets.UTF_8);
                if (bytes.length > MAX_ARCHIVE) throw new IOException("Data too large");
                RequestBody body = method.equals("GET") ? null : RequestBody.create(bytes, (MediaType) null);
                try (Response response = this.client.newCall(request.method(method, body).build()).execute()) {
                    int limit = method.equals("PROPFIND") ? 1024 * 1024 : MAX_ARCHIVE;
                    String content = "";
                    if (response.isSuccessful() && response.body() != null && (method.equals("PROPFIND") || method.equals("GET"))) content = new String(readBounded(response.body().byteStream(), limit), StandardCharsets.UTF_8);
                    call.resolve(new JSObject().put("status", response.code()).put("etag", response.header("etag")).put("body", content));
                }
            } catch (Exception failure) { call.reject("WebDAV connection failed"); }
        });
    }

    @PluginMethod
    public void saveArchive(PluginCall call) {
        this.prepareDocument(call, call.getString("archive", "").getBytes(StandardCharsets.UTF_8), "application/json", call.getString("filename", "shravanam-library.json"));
    }

    @PluginMethod
    public void saveDocument(PluginCall call) {
        String mime = call.getString("mime", "");
        String filename = call.getString("filename", "");
        String extension = "application/json".equals(mime) ? "json" : "text/markdown".equals(mime) ? "md" : "text/vtt".equals(mime) ? "vtt" : "application/x-subrip".equals(mime) ? "srt" : "";
        if (extension.isEmpty() || !filename.matches("[A-Za-z0-9_-]{1,100}\\." + extension)) { call.reject("Choose JSON, Markdown, SRT or VTT for text export"); return; }
        this.prepareDocument(call, call.getString("text", "").getBytes(StandardCharsets.UTF_8), mime, filename);
    }

    private void prepareDocument(PluginCall call, byte[] bytes, String mime, String filename) {
        if (this.saving) { call.reject("Finish the open file dialog first"); return; }
        if (bytes.length > MAX_ARCHIVE) { call.reject("Archive too large"); return; }
        // Capacitor saves picker call arguments in the Activity bundle. Keep only the cache filename there.
        call.getData().remove("archive");
        call.getData().remove("text");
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
        this.network.execute(() -> {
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
                    android.content.SharedPreferences settings=this.getContext().getSharedPreferences("shravanam.playback",android.content.Context.MODE_PRIVATE);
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
        this.client.dispatcher().cancelAll();
        this.network.shutdownNow();
        super.handleOnDestroy();
    }
}

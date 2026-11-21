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
    private static final Object fileLock = new Object();
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final OkHttpClient client = new OkHttpClient.Builder().callTimeout(30, TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build();
    private boolean saving;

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
        if (this.saving) { call.reject("Finish the open file dialog first"); return; }
        byte[] bytes = call.getString("archive", "").getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_ARCHIVE) { call.reject("Archive too large"); return; }
        // Capacitor saves picker call arguments in the Activity bundle. Keep only the cache filename there.
        call.getData().remove("archive");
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
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("filename", "shravanam-library.json"));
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

    @Override protected void handleOnDestroy() {
        this.client.dispatcher().cancelAll();
        this.network.shutdownNow();
        super.handleOnDestroy();
    }
}

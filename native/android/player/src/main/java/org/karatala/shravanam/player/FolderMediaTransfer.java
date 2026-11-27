package org.karatala.shravanam.player;

import android.content.Context;
import android.content.ContentResolver;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

// Provider streams and process-local cancellation only. Shared TS owns selection and queue policy.
final class FolderMediaTransfer {
    interface Folder { Uri get() throws Exception; }
    private static final long LIMIT = 20L * 1024 * 1024 * 1024;
    private final Context context;
    private volatile Folder folder;
    private static FolderMediaTransfer instance;
    static synchronized FolderMediaTransfer get(Context context, Folder folder) { if (instance == null) instance = new FolderMediaTransfer(context,folder); else instance.folder = folder; return instance; }
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ExecutorService interrupts = Executors.newSingleThreadExecutor();
    private volatile InputStream activeInput;
    private volatile OutputStream activeOutput;
    private final Object lock = new Object();
    private JSONObject job;
    private boolean active, refreshing;
    private volatile boolean cancelled;
    private volatile java.util.function.Consumer<JSONObject> progress;
    interface Guard { void check() throws Exception; }
    private volatile Guard publicationGuard;
    private long checkedAt;
    private JSONArray available = new JSONArray();
    private long sequence;
    FolderMediaTransfer(Context context, Folder folder) {
        this.context = context.getApplicationContext(); this.folder = folder;
        SharedPreferences settings = this.context.getSharedPreferences("shravanam.foldermedia", Context.MODE_PRIVATE);
        this.sequence = settings.getLong("sequence", 0);
        try { this.job = new JSONObject(settings.getString("job", "")); if ("copying".equals(this.job.optString("status"))) this.job.put("status", "failed").put("error", "Copy interrupted. Retry when the folder is available. / Копирование прервано. Повторите, когда папка будет доступна."); } catch (Exception ignored) { this.job = null; }
    }
    private ContentResolver resolver() { return this.context.getContentResolver(); }
    private boolean readable(MediaFile file) { return MediaFile.persistedRead(this.resolver(), file.uri) || this.context.checkUriPermission(file.uri, android.os.Process.myPid(), android.os.Process.myUid(), android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION) == android.content.pm.PackageManager.PERMISSION_GRANTED; }
    private void persist() { if (this.job != null) this.context.getSharedPreferences("shravanam.foldermedia", Context.MODE_PRIVATE).edit().putLong("sequence", this.sequence).putString("job", this.job.toString()).commit(); }
    JSObject state() throws Exception {
        synchronized (this.lock) {
            if (!this.active && !this.refreshing && SystemClock.elapsedRealtime() - this.checkedAt > 10000) { this.refreshing = true; this.worker.execute(() -> { try { this.refreshAvailable(); } catch (Exception ignored) { } finally { synchronized (this.lock) { this.refreshing = false; this.checkedAt = SystemClock.elapsedRealtime(); } } }); }
            return new JSObject().put("supported", true).put("job", this.job == null ? JSONObject.NULL : new JSObject(this.job.toString())).put("availableIds", this.available);
        }
    }
    private HashMap<String, MediaFile> known() {
        HashMap<String, MediaFile> result = new HashMap<>();
        SharedPreferences settings = this.context.getSharedPreferences("shravanam.playback", Context.MODE_PRIVATE);
        for (String key : new String[] { "recent", "recent-youtube" }) try { JSONArray items = new JSONArray(settings.getString(key, "[]")); for (int idx = 0; idx < Math.min(20, items.length()); idx++) try { MediaFile file = MediaFile.fromStored(items.getJSONObject(idx)); result.put(file.id, file); } catch (Exception ignored) { } } catch (Exception ignored) { }
        try { for (OfflineDownloads.Copy copy : OfflineDownloads.get(this.context).readyCopies()) if (!result.containsKey(copy.sourceId)) result.put(copy.sourceId, MediaFile.youtube(YouTubeSource.parse(copy.url), copy.title)); } catch (Exception failure) { PlaybackDiagnostics.record("background.sources.failed", "Cannot read completed local downloads", failure); }
        return result;
    }
    private void refreshAvailable() throws Exception {
        JSONObject bindings = LibraryPlugin.portableLibrary(this.context).getJSONObject("bindings");
        HashMap<String, MediaFile> known = this.known(); JSONArray result = new JSONArray(); java.util.HashSet<String> seen = new java.util.HashSet<>();
        for (Iterator<String> keys = bindings.keys(); keys.hasNext();) { String key = keys.next(); MediaFile file = known.get(key); if (file == null) continue; boolean readable = file.youtube() ? OfflineDownloads.get(this.context).ready(key, false, null) != null : this.readable(file); String mediaId = bindings.getJSONObject(key).optString("mediaId"); if (readable && mediaId.matches("[a-z][a-z0-9_-]{0,95}") && seen.add(mediaId)) result.put(mediaId); }
        synchronized (this.lock) { this.available = result; }
    }
    JSONArray availableIds() throws Exception { this.refreshAvailable(); synchronized (this.lock) { return new JSONArray(this.available.toString()); } }
    void progress(java.util.function.Consumer<JSONObject> listener) { this.progress = listener; }
    void publicationGuard(Guard guard) { this.publicationGuard = guard; }
    private void publicationCheck() throws Exception { Guard guard = this.publicationGuard; if (guard != null) guard.check(); }
    private void report() throws Exception { java.util.function.Consumer<JSONObject> listener = this.progress; if (listener != null) { JSONObject value; synchronized (this.lock) { value = new JSONObject(this.job.toString()); } listener.accept(value); } }
    private String sourceIdentity(Source source) { return new JSONArray().put(source.file.uri.toString()).put(source.local == null ? "" : source.local.getPath()).put(source.name).put(source.size).put(source.modified).put(source.expectedHash).toString(); }
    private JSONObject checkpoint(String mediaId) { try { return new JSONObject(this.context.getSharedPreferences("shravanam.foldermedia", Context.MODE_PRIVATE).getString("checkpoint." + mediaId, "")); } catch (Exception missing) { return null; } }
    private void checkpoint(String mediaId, Uri tree, Source source, Uri pending, long bytes) throws Exception { JSONObject value = new JSONObject().put("tree", tree.toString()).put("source", this.sourceIdentity(source)).put("pending", pending.toString()).put("bytes", bytes); if (!this.context.getSharedPreferences("shravanam.foldermedia", Context.MODE_PRIVATE).edit().putString("checkpoint." + mediaId, value.toString()).commit()) throw new IllegalStateException("Cannot save copy checkpoint"); }
    private void clearCheckpoint(String mediaId) { this.context.getSharedPreferences("shravanam.foldermedia", Context.MODE_PRIVATE).edit().remove("checkpoint." + mediaId).commit(); }
    private Uri resumeDocument(JSONObject checkpoint, Uri tree, Source source) {
        try { if (checkpoint == null || source.size <= 0 || !tree.toString().equals(checkpoint.getString("tree")) || !this.sourceIdentity(source).equals(checkpoint.getString("source")) || checkpoint.getLong("bytes") <= 0 || checkpoint.getLong("bytes") > source.size) return null; Uri pending = Uri.parse(checkpoint.getString("pending")); if (!"content".equals(pending.getScheme()) || !java.util.Objects.equals(tree.getAuthority(), pending.getAuthority()) || !DocumentsContract.getTreeDocumentId(tree).equals(DocumentsContract.getTreeDocumentId(pending))) return null; try (Cursor info = this.resolver().query(pending, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) { if (info == null || !info.moveToFirst() || !info.getString(0).matches("\\.shravanam-media-[db][a-f0-9]{32}-[0-9]+-audio\\.pending")) return null; } return pending; } catch (Exception unavailable) { return null; }
    }
    private void verifiedPrefix(Uri pending, InputStream source, long offset, MessageDigest digest, long deadline) throws Exception {
        try (InputStream previous = this.resolver().openInputStream(pending)) {
            if (previous == null) throw new IllegalStateException("Partial copy is not available"); this.activeInput = previous; long[] reported = { 0 };
            TransferPrefix.verify(previous, source, offset, digest, count -> { this.check(deadline); if (count > 0) { synchronized (this.lock) { this.job.put("transferred", this.job.optLong("transferred", 0) + count); } reported[0] += count; if (reported[0] >= 1024 * 1024) { this.report(); reported[0] = 0; } } });
            this.report();
        } finally { this.activeInput = null; }
    }
    private OutputStream resumeOutput(Uri pending, long offset) throws Exception { android.os.ParcelFileDescriptor descriptor = this.resolver().openFileDescriptor(pending, "rw"); if (descriptor == null) throw new IllegalStateException("Provider does not support partial writes"); try { android.system.Os.lseek(descriptor.getFileDescriptor(), offset, android.system.OsConstants.SEEK_SET); android.system.Os.ftruncate(descriptor.getFileDescriptor(), offset); return new android.os.ParcelFileDescriptor.AutoCloseOutputStream(descriptor); } catch (Exception unsupported) { descriptor.close(); throw unsupported; } }
    private static final class Source { MediaFile file; File local; String title, name, kind, expectedHash = ""; long size, modified; InputStream open(ContentResolver resolver) throws Exception { return this.local == null ? resolver.openInputStream(this.file.uri) : new FileInputStream(this.local); } }
    private Source source(String mediaId) throws Exception {
        JSONObject store = LibraryPlugin.portableLibrary(this.context), bindings = store.getJSONObject("bindings"); HashMap<String, MediaFile> known = this.known();
        String title = "", expectedHash = ""; JSONArray records = store.getJSONObject("library").getJSONArray("records");
        for (int idx = 0; idx < records.length(); idx++) { JSONObject record = records.getJSONObject(idx); if (mediaId.equals(record.optString("id")) && "media".equals(record.optString("kind"))) { JSONObject value = record.getJSONObject("value"); title = value.getString("title"); JSONObject identity = value.optJSONObject("file"); expectedHash = identity == null ? "" : identity.optString("sha256", ""); break; } }
        for (Iterator<String> keys = bindings.keys(); keys.hasNext();) {
            String key = keys.next(); if (!mediaId.equals(bindings.getJSONObject(key).optString("mediaId"))) continue; MediaFile file = known.get(key); if (file == null) continue;
            Source source = new Source(); source.file = file; source.title = title; source.expectedHash = expectedHash;
            if (file.youtube()) { OfflineDownloads.Copy copy = OfflineDownloads.get(this.context).ready(key, false, null); if (copy == null) continue; source.local = copy.file; source.name = copy.file.getName(); source.kind = copy.video ? "video" : "audio"; source.size = copy.file.length(); source.modified = copy.file.lastModified(); }
            else { if (!this.readable(file)) continue; source.name = file.name; source.kind = file.kind; JSONObject stored = file.stored(); source.size = Math.max(0, stored.optLong("byteSize", 0)); source.modified = Math.max(0, stored.optLong("modified", 0)); }
            if (source.size > LIMIT || source.name.length() > 1024 || source.name.contains("/") || source.name.contains("\\")) throw new IllegalStateException("Invalid source file"); return source;
        }
        throw new IllegalStateException("Open a local file or finish its download on this device first");
    }
    private ArrayList<JSONObject> entries(Uri tree) throws Exception {
        ArrayList<JSONObject> entries = new ArrayList<>(); Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        try (Cursor cursor = this.resolver().query(children, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_MIME_TYPE }, null, null, null)) {
            if (cursor == null) throw new IllegalStateException("Cannot list media folder"); int scanned = 0;
            while (cursor.moveToNext()) { if (++scanned > 32768) throw new IllegalStateException("Choose a separate data folder"); String name = cursor.getString(1); if (name != null && !DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(3))) entries.add(new JSONObject().put("id", cursor.getString(0)).put("name", name).put("size", Math.max(0, cursor.getLong(2)))); }
        }
        return entries;
    }
    private Uri find(Uri tree, String name) throws Exception { Uri found = null; for (JSONObject entry : this.entries(tree)) if (name.equals(entry.getString("name"))) { if (found != null) throw new IllegalStateException("Duplicate media filename"); found = DocumentsContract.buildDocumentUriUsingTree(tree, entry.getString("id")); } return found; }
    private Uri pending(Uri tree, String suffix) throws Exception {
        Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        Uri pending = DocumentsContract.createDocument(this.resolver(), root, "application/octet-stream", ".shravanam-media-" + LibraryPlugin.libraryDeviceId(this.context) + "-" + this.sequence + "-" + suffix + ".pending");
        if (pending == null) throw new IllegalStateException("Cannot create staged media");
        try (Cursor cursor = this.resolver().query(pending, new String[] { DocumentsContract.Document.COLUMN_FLAGS }, null, null, null)) { if (cursor == null || !cursor.moveToFirst() || (cursor.getLong(0) & DocumentsContract.Document.FLAG_SUPPORTS_RENAME) == 0) throw new IllegalStateException("Provider must support verified document rename"); }
        return pending;
    }
    private void check(long deadline) throws Exception { if (this.cancelled || Thread.currentThread().isInterrupted() || SystemClock.elapsedRealtime() > deadline) throw new IllegalStateException("Copy cancelled or timed out"); }
    private static String hex(byte[] bytes) { StringBuilder result = new StringBuilder(); for (byte value : bytes) result.append(Character.forDigit((value >>> 4) & 15, 16)).append(Character.forDigit(value & 15, 16)); return result.toString(); }
    private String digest(Uri uri, long expected, long deadline) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256"); long bytes = 0, reported = 0;
        try (InputStream input = this.resolver().openInputStream(uri)) { if (input == null) throw new IllegalStateException("Cannot read media"); this.activeInput = input; byte[] buffer = new byte[65536]; int count; while ((count = input.read(buffer)) != -1) { this.check(deadline); bytes += count; if (bytes > LIMIT || bytes > expected) throw new IllegalArgumentException("Media size differs"); digest.update(buffer, 0, count); synchronized (this.lock) { if (this.job != null && "copying".equals(this.job.optString("status"))) this.job.put("bytes", Math.max(bytes, this.job.optLong("bytes", 0))).put("transferred", this.job.optLong("transferred", 0) + count); } if (bytes - reported >= 1024 * 1024) { this.report(); reported = bytes; } } this.report(); } finally { this.activeInput = null; }
        if (bytes != expected || bytes == 0) throw new IllegalStateException("Incomplete media"); return hex(digest.digest());
    }
    private byte[] text(Uri uri) throws Exception { try (InputStream input = this.resolver().openInputStream(uri); ByteArrayOutputStream output = new ByteArrayOutputStream()) { if (input == null) throw new IllegalStateException("Cannot read manifest"); byte[] buffer = new byte[4096]; int count; while ((count = input.read(buffer)) != -1) { if (Thread.currentThread().isInterrupted()) throw new InterruptedException("Media text read stopped"); if (output.size() + count > 16384) throw new IllegalStateException("Manifest too large"); output.write(buffer, 0, count); } return output.toByteArray(); } }
    private JSONObject manifest(String name, String text) throws Exception {
        if (!name.matches("asset-[a-z][a-z0-9_-]{0,95}-[a-f0-9]{64}\\.json") || text.getBytes(StandardCharsets.UTF_8).length > 16384) throw new IllegalArgumentException("Invalid media manifest");
        JSONObject value = new JSONObject(text), file = value.getJSONObject("file"); String mediaId = value.getString("mediaId"), hash = file.getString("sha256"), blob = value.getString("blob"), kind = value.getString("kind");
        if (value.length() != 7 || !"shravanam-media".equals(value.getString("format")) || value.getInt("version") != 1 || !mediaId.matches("[a-z][a-z0-9_-]{0,95}") || value.getString("title").length() > 4096 || !("audio".equals(kind) || "video".equals(kind)) || !hash.matches("[a-f0-9]{64}") || file.getLong("size") < 1 || file.getLong("size") > LIMIT || !name.equals("asset-" + mediaId + "-" + hash + ".json") || !blob.matches("media-" + hash + "\\.[a-z0-9]{1,8}")) throw new IllegalArgumentException("Invalid media manifest");
        return value;
    }
    JSObject list() throws Exception { return this.list(bytes -> {}); }
    private JSObject list(java.util.function.LongConsumer progress) throws Exception {
        Uri tree = this.folder.get(); JSONArray manifests = new JSONArray(); int scanned = 0; long transferred = 0;
        for (JSONObject entry : this.entries(tree)) {
            String name = entry.getString("name"); if (!name.matches("asset-[a-z][a-z0-9_-]{0,95}-[a-f0-9]{64}\\.json")) continue;
            if (++scanned > 2048) throw new IllegalStateException("Too many media manifests");
            try { if (entry.getLong("size") > 16384) continue; Uri uri = DocumentsContract.buildDocumentUriUsingTree(tree, entry.getString("id")); String text = new String(this.text(uri), StandardCharsets.UTF_8); transferred += text.getBytes(StandardCharsets.UTF_8).length; progress.accept(transferred); if (Thread.currentThread().isInterrupted()) throw new InterruptedException("Media plan stopped"); this.manifest(name, text); manifests.put(new JSONObject().put("name", name).put("text", text)); }
            catch (SecurityException failure) { throw failure; }
            catch (Exception incomplete) { if (Thread.currentThread().isInterrupted()) throw incomplete; /* A cloud sidecar can arrive before its complete content. Keep other checked copies visible. */ }
        }
        return new JSObject().put("manifests", manifests);
    }
    JSONArray planManifests(java.util.function.LongConsumer progress) throws Exception { Uri tree = this.folder.get(); HashMap<String, Long> sizes = new HashMap<>(); for (JSONObject entry : this.entries(tree)) { String name = entry.getString("name"); sizes.put(name, sizes.containsKey(name) ? -1 : entry.getLong("size")); } JSONArray manifests = this.list(progress).getJSONArray("manifests"); for (int idx = 0; idx < manifests.length(); idx++) { JSONObject item = manifests.getJSONObject(idx), value = this.manifest(item.getString("name"), item.getString("text")); Long size = sizes.get(value.getString("blob")); item.put("blobSize", size == null || size < 0 ? JSONObject.NULL : size); if (Thread.currentThread().isInterrupted()) throw new InterruptedException("Media plan stopped"); } if (!tree.equals(this.folder.get())) throw new InterruptedException("Data folder changed"); return manifests; }
    JSObject start(String mediaId) throws Exception {
        if (!mediaId.matches("[a-z][a-z0-9_-]{0,95}")) throw new IllegalArgumentException("Choose a recording");
        synchronized (this.lock) { if (this.active) throw new IllegalStateException("Wait for the active copy or cancel it"); this.active = true; this.cancelled = false; this.job = new JSONObject().put("id", "native-" + (++this.sequence)).put("mediaId", mediaId).put("status", "copying").put("bytes", 0).put("total", 0); this.persist(); }
        this.worker.execute(() -> this.copy(mediaId)); return this.state();
    }
    JSObject cancel() throws Exception { this.cancelled = true; InputStream input = this.activeInput; OutputStream output = this.activeOutput; this.interrupts.execute(() -> { if (input != null) try { input.close(); } catch (Exception ignored) { } if (output != null) try { output.close(); } catch (Exception ignored) { } }); return this.state(); }
    private void copy(String mediaId) {
        Uri stagedMedia = null, stagedManifest = null;
        java.util.Timer timer = this.deadlineTimer();
        try {
            Uri tree = this.folder.get(); Source source = this.source(mediaId); long deadline = SystemClock.elapsedRealtime() + 6 * 60 * 60 * 1000L;
            String extension = source.name.substring(source.name.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT);
            JSONObject types = this.types();
            if (!source.kind.equals(types.optString(extension)) && !("audio".equals(source.kind) && "webm".equals(extension) && types.has(extension))) throw new IllegalStateException("Use a supported audio/video filename");
            synchronized (this.lock) { this.job.put("total", source.size); }
            JSONObject checkpoint = this.checkpoint(mediaId); stagedMedia = this.resumeDocument(checkpoint, tree, source); MessageDigest digest = MessageDigest.getInstance("SHA-256"); long size = stagedMedia == null ? 0 : checkpoint.getLong("bytes"); InputStream opened = source.open(this.resolver()); OutputStream target = null;
            try {
                if (opened == null) throw new IllegalStateException("Cannot open media source");
                if (stagedMedia != null) try { this.verifiedPrefix(stagedMedia, opened, size, digest, deadline); target = this.resumeOutput(stagedMedia, size); } catch (Exception unsupported) { this.check(deadline); if (unsupported instanceof IllegalArgumentException) throw unsupported; opened.close(); try { DocumentsContract.deleteDocument(this.resolver(), stagedMedia); } catch (Exception retained) { } stagedMedia = null; opened = source.open(this.resolver()); size = 0; digest.reset(); }
                if (stagedMedia == null) { stagedMedia = this.pending(tree, "audio"); target = this.resolver().openOutputStream(stagedMedia, "wt"); }
                if (target == null || opened == null) throw new IllegalStateException("Cannot open media streams"); this.activeInput = opened; this.activeOutput = target; long saved = size; byte[] buffer = new byte[65536]; int count;
                while ((count = opened.read(buffer)) != -1) { this.check(deadline); size += count; if (size > LIMIT) throw new IllegalArgumentException("Media exceeds 20 GiB"); target.write(buffer, 0, count); digest.update(buffer, 0, count); synchronized (this.lock) { this.job.put("bytes", size).put("transferred", this.job.optLong("transferred", 0) + count); } if (size - saved >= 1024 * 1024) { target.flush(); this.checkpoint(mediaId, tree, source, stagedMedia, size); saved = size; this.report(); } }
                target.flush(); this.checkpoint(mediaId, tree, source, stagedMedia, size);
            } finally { if (target != null) try { target.close(); } finally { if (opened != null) opened.close(); } else if (opened != null) opened.close(); this.activeInput = null; this.activeOutput = null; }
            if (size == 0 || source.size > 0 && size != source.size) throw new IllegalStateException("Source size changed"); String hash = hex(digest.digest());
            if (!source.expectedHash.isEmpty() && !hash.equals(source.expectedHash)) throw new IllegalStateException("Source content changed; link the correct file again");
            if (!hash.equals(this.digest(stagedMedia, size, deadline))) throw new IllegalStateException("Media verification failed");
            Source current = this.source(mediaId);
            if (!current.file.uri.equals(source.file.uri) || !java.util.Objects.equals(current.local, source.local)) throw new IllegalStateException("Source binding changed");
            if (source.local != null) { if (source.local.length() != size || source.local.lastModified() != source.modified) throw new IllegalStateException("Source file changed"); }
            else { MediaFile after = MediaFile.read(this.resolver(), source.file.uri, types, new android.os.CancellationSignal()); JSONObject beforeMetadata = source.file.stored(), afterMetadata = after.stored(); if (!after.name.equals(source.name) || beforeMetadata.optLong("byteSize", -1) != afterMetadata.optLong("byteSize", -1) || beforeMetadata.optLong("modified", -1) != afterMetadata.optLong("modified", -1)) throw new IllegalStateException("Source file changed"); }
            this.publicationCheck(); this.check(deadline); String blob = "media-" + hash + "." + extension; Uri existing = this.find(tree, blob);
            if (existing != null) { if (!hash.equals(this.digest(existing, size, deadline))) throw new IllegalStateException("Existing media copy is damaged"); }
            else { Uri committed = DocumentsContract.renameDocument(this.resolver(), stagedMedia, blob); Uri found = this.find(tree, blob); if (committed == null || found == null || !hash.equals(this.digest(found, size, deadline))) throw new IllegalStateException("Provider must support verified document rename"); stagedMedia = null; }
            this.check(deadline);
            JSONObject identity = new JSONObject().put("name", source.name).put("size", size).put("lastModified", source.modified).put("sha256", hash);
            JSONObject manifest = new JSONObject().put("format", "shravanam-media").put("version", 1).put("mediaId", mediaId).put("title", source.title).put("kind", source.kind).put("file", identity).put("blob", blob);
            String name = "asset-" + mediaId + "-" + hash + ".json", text = manifest.toString(); this.manifest(name, text);
            existing = this.find(tree, name);
            if (existing != null) { JSONObject previous = this.manifest(name, new String(this.text(existing), StandardCharsets.UTF_8)); if (!blob.equals(previous.getString("blob")) || size != previous.getJSONObject("file").getLong("size")) throw new IllegalStateException("Manifest differs"); }
            else { stagedManifest = this.pending(tree, "manifest"); try (OutputStream output = this.resolver().openOutputStream(stagedManifest, "wt")) { if (output == null) throw new IllegalStateException("Cannot save manifest"); output.write(text.getBytes(StandardCharsets.UTF_8)); output.flush(); } if (!text.equals(new String(this.text(stagedManifest), StandardCharsets.UTF_8))) throw new IllegalStateException("Manifest verification failed"); this.check(deadline); this.publicationCheck(); Uri committed = DocumentsContract.renameDocument(this.resolver(), stagedManifest, name); Uri found = this.find(tree, name); if (committed == null || found == null || !text.equals(new String(this.text(found), StandardCharsets.UTF_8))) throw new IllegalStateException("Provider must support verified document rename"); stagedManifest = null; }
            this.clearCheckpoint(mediaId); synchronized (this.lock) { this.job.put("status", "ready").put("total", size); }
        } catch (Exception failure) { synchronized (this.lock) { try { this.job.put("status", this.cancelled ? "cancelled" : "failed").put("reason", failure instanceof SecurityException ? "permission" : failure instanceof IllegalArgumentException ? "validation" : "transient"); if (failure instanceof IllegalArgumentException) this.clearCheckpoint(mediaId); if (!this.cancelled) this.job.put("error", failure.getMessage() != null && failure.getMessage().contains("Provider must support") ? "This folder provider cannot publish checked media copies. Choose another folder in Settings. / Этот провайдер папки не поддерживает проверенную публикацию медиа. Выберите другую папку в настройках." : "Cannot copy media. Check folder access, free space and a completed local download, then retry. / Не удалось скопировать медиа. Проверьте доступ к папке, свободное место и готовность локальной загрузки, затем повторите."); } catch (Exception ignored) { } } }
        finally { timer.cancel(); for (Uri owned : new Uri[] { "ready".equals(this.job.optString("status")) || this.checkpoint(mediaId) == null ? stagedMedia : null, stagedManifest }) if (owned != null) this.removePending(owned); synchronized (this.lock) { this.active = false; this.persist(); this.checkedAt = 0; } }
    }
    JSObject restore(String name) throws Exception {
        if (!name.matches("asset-[a-z][a-z0-9_-]{0,95}-[a-f0-9]{64}\\.json")) throw new IllegalArgumentException("Choose a media manifest");
        synchronized (this.lock) { if (this.active) throw new IllegalStateException("Wait for the active copy"); this.active = true; this.cancelled = false; this.job = new JSONObject().put("id", "native-" + (++this.sequence)).put("mediaId", name.substring(6, name.length() - 70)).put("status", "copying").put("bytes", 0).put("total", 0); this.persist(); }
        java.util.Timer timer = this.deadlineTimer();
        try { JSObject result = this.restoreChecked(name); synchronized (this.lock) { this.job.put("status", "ready").put("bytes", result.getJSObject("file").getLong("size")).put("total", result.getJSObject("file").getLong("size")); } return result; }
        catch (Exception failure) { synchronized (this.lock) { this.job.put("status", this.cancelled ? "cancelled" : "failed").put("error", "Cannot verify this media copy. Wait for complete synchronization and retry. / Не удалось проверить копию медиа. Дождитесь полной синхронизации и повторите."); } throw failure; }
        finally { timer.cancel(); synchronized (this.lock) { this.active = false; this.persist(); } }
    }
    private JSObject restoreChecked(String name) throws Exception {
        Uri tree = this.folder.get(); if (!name.matches("asset-[a-z][a-z0-9_-]{0,95}-[a-f0-9]{64}\\.json")) throw new IllegalArgumentException("Choose a media manifest"); Uri item = this.find(tree, name); if (item == null) throw new IllegalStateException("Media manifest is unavailable"); JSONObject value = this.manifest(name, new String(this.text(item), StandardCharsets.UTF_8)), identity = value.getJSONObject("file"); Uri blob = this.find(tree, value.getString("blob")); if (blob == null) throw new IllegalStateException("Media copy has not arrived yet");
        synchronized (this.lock) { this.job.put("total", identity.getLong("size")); }
        if (!identity.getString("sha256").equals(this.digest(blob, identity.getLong("size"), SystemClock.elapsedRealtime() + 6 * 60 * 60 * 1000L))) throw new IllegalStateException("Media copy is damaged");
        JSONObject types = this.types();
        MediaFile opened = MediaFile.read(this.resolver(), blob, types, new android.os.CancellationSignal());
        final MediaFile file = "audio".equals(value.getString("kind")) && value.getString("blob").endsWith(".webm") ? MediaFile.fromStored(opened.stored().put("kind", "audio")) : opened;
        if (!file.kind.equals(value.getString("kind"))) throw new IllegalStateException("Media kind differs from its checked manifest");
        SharedPreferences settings = this.context.getSharedPreferences("shravanam.playback", Context.MODE_PRIVATE); JSONArray recent = new JSONArray(); recent.put(file.stored()); JSONArray old = new JSONArray(settings.getString("recent", "[]")); for (int idx = 0; idx < old.length() && recent.length() < 20; idx++) if (!file.id.equals(old.getJSONObject(idx).optString("id"))) recent.put(old.getJSONObject(idx)); if (!settings.edit().putString("recent", recent.toString()).commit()) throw new IllegalStateException("Cannot retain media access");
        java.util.concurrent.FutureTask<Void> registration = new java.util.concurrent.FutureTask<>(() -> { if (PlaybackService.instance != null) PlaybackService.instance.registerRelink(file); return null; });
        new Handler(Looper.getMainLooper()).post(registration); registration.get(10, java.util.concurrent.TimeUnit.SECONDS);
        JSObject actual = new JSObject().put("name", file.name).put("size", identity.getLong("size")).put("lastModified", Math.max(0, file.stored().optLong("modified", 0))).put("sha256", identity.getString("sha256"));
        this.checkedAt = 0; return new JSObject().put("mediaId", value.getString("mediaId")).put("key", file.id).put("kind", file.kind).put("file", actual);
    }
    private void removePending(Uri uri) { try (Cursor info = this.resolver().query(uri, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) { if (info != null && info.moveToFirst() && info.getString(0).matches("\\.shravanam-media-[db][a-f0-9]{32}-[0-9]+-(audio|manifest)\\.pending")) DocumentsContract.deleteDocument(this.resolver(), uri); } catch (Exception ignored) { } }
    private java.util.Timer deadlineTimer() {
        String id; synchronized (this.lock) { id = this.job.optString("id"); } java.util.Timer timer = new java.util.Timer(true);
        timer.schedule(new java.util.TimerTask() { public void run() { synchronized (FolderMediaTransfer.this.lock) { if (FolderMediaTransfer.this.active && id.equals(FolderMediaTransfer.this.job.optString("id"))) try { FolderMediaTransfer.this.cancel(); } catch (Exception ignored) { } } } }, 6 * 60 * 60 * 1000L); return timer;
    }
    void execute(Runnable operation) { this.worker.execute(operation); }
    private JSONObject types() throws Exception { try(InputStream input = this.context.getResources().openRawResource(R.raw.shravanam_media_types); ByteArrayOutputStream output = new ByteArrayOutputStream()) { byte[] buffer = new byte[4096]; int count; while((count = input.read(buffer)) != -1) { if(output.size() + count > 131072) throw new IllegalStateException("Invalid media type table"); output.write(buffer,0,count); } return new JSONObject(new String(output.toByteArray(),StandardCharsets.UTF_8)); } }
}

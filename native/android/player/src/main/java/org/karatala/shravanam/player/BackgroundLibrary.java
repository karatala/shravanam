package org.karatala.shravanam.player;

import android.content.Context;
import android.net.Uri;
import com.getcapacitor.JSObject;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Objects;
import java.util.function.LongConsumer;
import org.json.JSONArray;
import org.json.JSONObject;

// File CAS and provider I/O only. Shared TS owns collection, projection, archives and causal merges.
final class BackgroundLibrary {
    private final Context context;
    private final BackgroundRuntime runtime;
    private final FolderAccess folder;
    private final Uri selectedTree;
    private final LongConsumer progress;
    private long transferred;
    BackgroundLibrary(Context context, BackgroundRuntime runtime, FolderAccess folder) { this(context, runtime, folder, bytes -> {}); }
    BackgroundLibrary(Context context, BackgroundRuntime runtime, FolderAccess folder, LongConsumer progress) { this(context, runtime, folder, progress, folder.tree()); }
    BackgroundLibrary(Context context, BackgroundRuntime runtime, FolderAccess folder, LongConsumer progress, Uri selectedTree) { this.context = context; this.runtime = runtime; this.folder = folder; this.progress = progress; this.selectedTree = selectedTree; }
    private void check() throws InterruptedException { if (Thread.currentThread().isInterrupted() || !Objects.equals(this.selectedTree, this.folder.tree())) throw new InterruptedException("Folder work stopped or the selected folder changed"); }
    private void transferred(String text) throws Exception { this.transferred += text.getBytes(StandardCharsets.UTF_8).length; this.progress.accept(this.transferred); this.check(); }
    private String read(String name) throws Exception { this.check(); String text = this.folder.read(name); this.transferred(text); return text; }
    private JSONArray files() throws Exception { this.check(); JSONArray files = this.folder.files(); this.check(); return files; }
    private static boolean unchanged(BackgroundPlayback.Sample before, BackgroundPlayback.Sample after) { return before.paused == after.paused && before.facts.optString("revision").equals(after.facts.optString("revision")) && Objects.equals(before.facts.opt("currentId"), after.facts.opt("currentId")); }
    private String deviceId() { byte[] bytes = new byte[16]; new SecureRandom().nextBytes(bytes); StringBuilder text = new StringBuilder("d"); for (byte value : bytes) text.append(Character.forDigit((value >>> 4) & 15, 16)).append(Character.forDigit(value & 15, 16)); return text.toString(); }
    private static String data(JSONObject document) throws Exception { return document.isNull("data") ? null : document.getString("data"); }
    private void save(JSONObject document, String store) throws Exception {
        this.check();
        synchronized (FolderAccess.lock) { synchronized (LibraryPlugin.fileLock) {
            this.check();
            if (LibraryPlugin.readDocument(this.context, "library").getLong("version") != document.getLong("version")) throw new IllegalStateException("Library changed during background work");
            if (!store.equals(data(document))) LibraryPlugin.writeDocument(this.context, "library", document.getLong("version"), store);
        } }
    }
    private JSONObject call(String type, String store) throws Exception { return new JSONObject().put("type", type).put("store", store == null ? JSONObject.NULL : store); }
    void collect() throws Exception {
        for (int attempt = 0; attempt < 3; attempt++) {
            this.check();
            JSONObject document = LibraryPlugin.readDocument(this.context, "library");
            BackgroundPlayback.Sample playback = BackgroundPlayback.capture(this.context);
            JSONObject result = this.runtime.policy(this.call("collect", data(document)).put("facts", playback.facts).put("now", System.currentTimeMillis()).put("deviceId", this.deviceId()));
            if (!unchanged(playback, BackgroundPlayback.capture(this.context))) continue;
            this.save(document, result.getString("store"));
            this.check(); BackgroundPlayback.acknowledge(this.context, result.getJSONObject("ack"));
            this.project(result.optJSONObject("pending"), playback);
            return;
        }
        throw new IllegalStateException("Playback changed during background collection");
    }
    private void project(JSONObject pending, BackgroundPlayback.Sample playback) throws Exception {
        this.check();
        if (pending == null || !playback.paused || !BackgroundPlayback.project(this.context, pending, playback)) return;
        this.check();
        JSONObject document = LibraryPlugin.readDocument(this.context, "library"), cleared = this.runtime.policy(this.call("project-clear", data(document)).put("expectedPending", pending));
        this.save(document, cleared.getString("store"));
    }
    private void publish() throws Exception {
        this.check(); JSONObject document = LibraryPlugin.readDocument(this.context, "library"); JSONArray files = this.files(); String store = data(document); if (store == null) throw new IllegalStateException("Open the library once before background publication");
        String deviceId = new JSONObject(store).getString("deviceId"), latest = null;
        JSONArray groups = this.runtime.policy(new JSONObject().put("type", "folder-plan").put("files", files)).getJSONArray("groups");
        for (int idx = 0; idx < groups.length(); idx++) { JSONObject group = groups.getJSONObject(idx); if (deviceId.equals(group.getString("deviceId"))) latest = group.getJSONArray("files").getJSONObject(0).getString("name"); }
        String previous = null; if (latest != null) try { previous = this.read(latest); } catch (SecurityException failure) { throw failure; } catch (Exception incomplete) { this.check(); }
        JSONObject publication = this.runtime.policy(this.call("publish", store).put("files", files).put("own", previous == null ? JSONObject.NULL : previous).put("now", System.currentTimeMillis()));
        if (publication.getBoolean("written")) { String name = publication.getString("name"), text = publication.getString("text"); this.check(); this.folder.write(name, text); this.transferred(text); if (!text.equals(this.read(name))) throw new IllegalStateException("Publication verification failed"); }
        this.check(); JSONObject current = LibraryPlugin.readDocument(this.context, "library"), result = this.runtime.policy(this.call("ack", data(current)).put("changes", publication.getJSONArray("changes")));
        this.save(current, result.getString("store"));
    }
    boolean sync() throws Exception {
        this.collect(); this.publish();
        if (BackgroundTransfers.interfaceVisible() || Thread.currentThread().isInterrupted()) return false;
        JSONArray groups = this.runtime.policy(new JSONObject().put("type", "folder-plan").put("files", this.files())).getJSONArray("groups"), archives = new JSONArray(); long bytes = 0;
        for (int idx = 0; idx < groups.length(); idx++) {
            JSONArray candidates = groups.getJSONObject(idx).getJSONArray("files");
            for (int candidate = 0; candidate < candidates.length(); candidate++) {
                this.check();
                try { String text = this.read(candidates.getJSONObject(candidate).getString("name")); if (!this.runtime.policy(new JSONObject().put("type", "check-archive").put("text", text)).getBoolean("valid")) continue; bytes += text.getBytes(StandardCharsets.UTF_8).length; if (bytes > 32 * 1024 * 1024) throw new IllegalArgumentException("Folder publications exceed the read limit"); archives.put(text); break; }
                catch (SecurityException failure) { throw failure; }
                catch (IllegalArgumentException failure) { throw failure; }
                catch (Exception incomplete) { this.check(); /* Cloud delivery can leave a newer file incomplete. */ }
            }
        }
        this.collect(); this.check(); JSONObject document = LibraryPlugin.readDocument(this.context, "library"); BackgroundPlayback.Sample playback = BackgroundPlayback.capture(this.context); JSONObject result;
        if (!playback.paused || BackgroundTransfers.interfaceVisible()) return false;
        result = this.runtime.policy(this.call("merge", data(document)).put("archives", archives).put("facts", playback.facts).put("paused", playback.paused).put("interfaceVisible", BackgroundTransfers.interfaceVisible()).put("now", System.currentTimeMillis()));
        BackgroundPlayback.Sample current = BackgroundPlayback.capture(this.context);
        if (!current.paused || BackgroundTransfers.interfaceVisible() || !unchanged(playback, current)) return false;
        this.check(); this.save(document, result.getString("store"));
        this.project(result.optJSONObject("pending"), playback);
        if (result.optInt("conflicts", 0) > 0) return true;
        this.publish();
        return false;
    }
    void bind(JSONObject restored, String expected) throws Exception {
        this.check(); JSONObject document = LibraryPlugin.readDocument(this.context, "library"); BackgroundPlayback.Sample playback = BackgroundPlayback.capture(this.context);
        JSONObject result;
        result = this.runtime.policy(this.call("media-bind", data(document)).put("restored", restored).put("expected", expected).put("facts", playback.facts).put("now", System.currentTimeMillis()));
        this.save(document, result.getString("store"));
        JSONObject pending = result.optJSONObject("pending");
        if (pending != null) {
            this.check(); BackgroundPlayback.cacheRestored(this.context, restored.getString("key"), pending); this.check();
            JSONObject current = LibraryPlugin.readDocument(this.context, "library"), cleared = this.runtime.policy(this.call("project-clear-key", data(current)).put("key", restored.getString("key")).put("expectedPending", pending));
            this.save(current, cleared.getString("store")); pending = cleared.optJSONObject("pending");
        }
        this.project(pending, playback);
    }
}

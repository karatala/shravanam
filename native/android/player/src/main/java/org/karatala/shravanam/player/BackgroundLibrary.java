package org.karatala.shravanam.player;

import android.content.Context;
import java.security.SecureRandom;
import java.util.Objects;
import org.json.JSONObject;

// Moves facts between the player and the library. Shared TS owns the rules.
final class BackgroundLibrary {
    private final Context context;
    private final BackgroundRuntime runtime;
    BackgroundLibrary(Context context, BackgroundRuntime runtime) { this.context = context; this.runtime = runtime; }
    private void check() throws InterruptedException { if (Thread.currentThread().isInterrupted()) throw new InterruptedException("Library work stopped"); }
    /**
     * The facts of the first sample are written when the player stayed on the same recording and in the same play state.
     * While a recording plays, its position changes all the time without a new revision, and a touch in the interface, the screen or the volume gives a new revision; so then the revision is not compared.
     * In a pause the revision is compared too, because a seek changes it.
     */
    static boolean unchanged(BackgroundPlayback.Sample before, BackgroundPlayback.Sample after) { return before.paused == after.paused && Objects.equals(before.facts.opt("currentId"), after.facts.opt("currentId")) && (!after.paused || before.facts.optString("revision").equals(after.facts.optString("revision"))); }
    private String deviceId() { byte[] bytes = new byte[16]; new SecureRandom().nextBytes(bytes); StringBuilder text = new StringBuilder("d"); for (byte value : bytes) text.append(Character.forDigit((value >>> 4) & 15, 16)).append(Character.forDigit(value & 15, 16)); return text.toString(); }
    private static String data(JSONObject document) throws Exception { return document.isNull("data") ? null : document.getString("data"); }
    private void save(JSONObject document, String store) throws Exception {
        this.check();
        if (LibraryPlugin.documentVersion(this.context, "library") != document.getLong("version")) throw new LibraryChanged("Library changed during background work");
        if (!store.equals(data(document))) LibraryPlugin.writeDocument(this.context, "library", document.getLong("version"), store);
    }
    private JSONObject call(String type, String store) throws Exception { return new JSONObject().put("type", type).put("store", store == null ? JSONObject.NULL : store); }
    void collect() throws Exception {
        // The interface can write the library at the same time. The work starts again with the newer data.
        for (int attempt = 0; attempt < 3; attempt++) try {
            this.check();
            JSONObject document = LibraryPlugin.readDocument(this.context, "library");
            BackgroundPlayback.Sample playback = BackgroundPlayback.capture(this.context);
            JSONObject result = this.runtime.policy(this.call("collect", data(document)).put("facts", playback.facts).put("now", System.currentTimeMillis()).put("deviceId", this.deviceId()));
            if (!unchanged(playback, BackgroundPlayback.capture(this.context))) continue;
            this.save(document, result.getString("store"));
            this.check(); BackgroundPlayback.acknowledge(this.context, result.getJSONObject("ack"));
            this.project(result.optJSONObject("pending"), playback);
            return;
        } catch (LibraryChanged changed) { if (attempt == 2) throw changed; }
        throw new LibraryChanged("Playback changed during background collection");
    }
    /** Gives the player the positions that wait in the library. */
    void project(BackgroundPlayback.Sample playback) throws Exception { this.project(ProfileData.ask(this.context, new JSONObject().put("type", "pending")).optJSONObject("pending"), playback); }
    private void project(JSONObject pending, BackgroundPlayback.Sample playback) throws Exception {
        this.check();
        if (pending == null || !playback.paused || !BackgroundPlayback.project(this.context, pending, playback)) return;
        this.check();
        JSONObject document = LibraryPlugin.readDocument(this.context, "library"), cleared = this.runtime.policy(this.call("project-clear", data(document)).put("expectedPending", pending));
        this.save(document, cleared.getString("store"));
    }
    void bind(JSONObject restored) throws Exception {
        this.check(); JSONObject document = LibraryPlugin.readDocument(this.context, "library"); BackgroundPlayback.Sample playback = BackgroundPlayback.capture(this.context);
        JSONObject result;
        result = this.runtime.policy(this.call("media-bind", data(document)).put("restored", restored).put("facts", playback.facts).put("now", System.currentTimeMillis()));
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

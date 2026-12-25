package org.karatala.shravanam.player;

import static org.junit.Assert.*;
import java.io.InputStreamReader;
import java.io.FileInputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.mozilla.javascript.BaseFunction;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.Scriptable;
import org.mozilla.javascript.ScriptableObject;

/** Executes the same three ES5 entry points loaded by BackgroundRuntime on Android. */
public final class SourceFeedsRuntimeTest {
    private static final String URL = "https://www.youtube.com/playlist?list=PL0123456789";
    private JSONObject settings() throws Exception { return new JSONObject().put("enabled", true).put("intervalHours", 24).put("autoDownload", "audio").put("quality", 720); }
    private static final class Harness implements AutoCloseable {
        final Context runtime; final ScriptableObject scope; final BaseFunction primitives; String store; long now = 100000;
        Harness() throws Exception {
            this.runtime = Context.enter(); this.runtime.setOptimizationLevel(-1); this.runtime.setLanguageVersion(Context.VERSION_ES6); this.runtime.setClassShutter(name -> false); this.scope = this.runtime.initSafeStandardObjects(); ScriptableObject.putProperty(this.scope, "globalThis", this.scope);
            for (String name : new String[] {"background", "feeds", "transfers"}) { String directory = System.getProperty("shravanam.runtimeDirectory"); String path = directory == null ? "src/main/res/raw/shravanam_" + name + ".js" : directory + "/" + name + ".js"; try (InputStreamReader input = new InputStreamReader(new FileInputStream(path), StandardCharsets.UTF_8)) { this.runtime.evaluateReader(this.scope, input, name, 1, null); } }
            this.primitives = new BaseFunction() { @Override public Object call(Context runtime, Scriptable scope, Scriptable self, Object[] args) { try { String operation = Context.toString(args[0]), input = Context.toString(args[1]); if (operation.equals("url")) { URI uri = new URI(input); return new JSONObject().put("protocol", uri.getScheme() + ":").put("username", "").put("password", "").toString(); } byte[] bytes = MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8)); StringBuilder hex = new StringBuilder(); for (byte value : bytes) hex.append(String.format("%02x", value & 255)); return hex.toString(); } catch (Exception failure) { throw new IllegalArgumentException(failure); } } };
            this.call("shravanamBackground", new JSONObject().put("type", "collect").put("store", JSONObject.NULL).put("deviceId", "d00000000000000000000000000000001").put("now", this.now).put("facts", new JSONObject().put("revision", "r1").put("currentId", JSONObject.NULL).put("files", new JSONArray()).put("history", new JSONArray()).put("settings", new JSONObject().put("speed", 1).put("backward", 15).put("forward", 30))));
        }
        JSONObject action(JSONObject action) throws Exception { JSONObject result = this.call("shravanamSourceFeeds", new JSONObject().put("store", this.store == null ? JSONObject.NULL : this.store).put("deviceId", "d00000000000000000000000000000001").put("now", this.now++).put("action", action)); this.store = result.getString("store"); return result; }
        JSONObject call(String name, JSONObject input) throws Exception { return new JSONObject(Context.toString(((Function) ScriptableObject.getProperty(this.scope, name)).call(this.runtime, this.scope, this.scope, name.equals("shravanamBackground") ? new Object[] {input.toString(), this.primitives} : new Object[] {input.toString()}))); }
        @Override public void close() { Context.exit(); }
    }
    private JSONObject page(String id) throws Exception { return new JSONObject().put("id", "PL0123456789").put("title", "Курс").put("playlist_count", 1).put("entries", new JSONArray().put(new JSONObject().put("id", id).put("title", "Полное название"))); }
    @Test public void realRhinoImportsAndRefreshesWithAtomicPendingDownloadAck() throws Exception {
        try (Harness host = new Harness()) {
            JSONObject queued = host.action(new JSONObject().put("type", "public").put("command", new JSONObject().put("type", "import").put("url", URL).put("subscription", this.settings()))); long id = queued.getJSONObject("operation").getLong("id");
            assertTrue(queued.getJSONArray("arguments").toString().contains("--ignore-config")); host.action(new JSONObject().put("type", "claim").put("id", id));
            JSONObject imported = host.action(new JSONObject().put("type", "complete").put("id", id).put("raw", "WARNING: unavailable entry\n" + this.page("abcdefghijk") + "\n")); assertEquals(1, imported.getJSONObject("state").getJSONArray("feeds").length()); assertEquals(0, imported.getJSONArray("pending").length());
            String source = imported.getJSONObject("operation").getString("sourceId"); StringBuilder digest = new StringBuilder(); for (byte value : MessageDigest.getInstance("SHA-256").digest(URL.getBytes(StandardCharsets.UTF_8))) digest.append(String.format("%02x", value & 255)); assertEquals("s-feed-" + digest, source);
            JSONObject refresh = host.action(new JSONObject().put("type", "public").put("command", new JSONObject().put("type", "refresh").put("sourceId", source))); id = refresh.getJSONObject("operation").getLong("id"); host.action(new JSONObject().put("type", "claim").put("id", id));
            JSONObject completed = host.action(new JSONObject().put("type", "complete").put("id", id).put("raw", this.page("lmnopqrstuv").toString())); assertEquals(1, completed.getJSONArray("pending").length()); JSONObject download = completed.getJSONArray("pending").getJSONObject(0);
            JSONObject state = host.action(new JSONObject().put("type", "state")); assertEquals(1, state.getJSONArray("pending").length()); assertEquals(0, host.action(new JSONObject().put("type", "ack-download").put("download", download)).getJSONArray("pending").length()); assertTrue(new JSONObject(host.store).getJSONObject("sync").getJSONArray("pending").length() > 0);
        }
    }
    @Test public void cancellationRejectsLateMetadataAndFeedJobsRequireNetwork() throws Exception {
        try (Harness host = new Harness()) {
            JSONObject queued = host.action(new JSONObject().put("type", "public").put("command", new JSONObject().put("type", "import").put("url", URL).put("subscription", this.settings()))); long id = queued.getJSONObject("operation").getLong("id"); host.action(new JSONObject().put("type", "claim").put("id", id)); host.action(new JSONObject().put("type", "public").put("command", new JSONObject().put("type", "cancel")));
            String before = host.store; try { host.action(new JSONObject().put("type", "complete").put("id", id).put("raw", this.page("abcdefghijk").toString())); fail("Late result must be rejected"); } catch (Exception expected) { assertEquals(before, host.store); }
            JSONObject context = new JSONObject().put("now", 1).put("connected", false).put("wifi", false).put("metered", false).put("storedBytes", 0).put("freeBytes", 1024L * 1024 * 1024);
            JSONObject queue = host.call("shravanamTransferQueue", new JSONObject().put("state", JSONObject.NULL).put("command", new JSONObject().put("type", "enqueue").put("origin", "manual").put("request", new JSONObject().put("type", "feed").put("operationId", id).put("title", "Курс"))).put("context", context)); assertTrue(queue.isNull("next")); assertTrue(queue.getJSONObject("state").getJSONArray("jobs").getJSONObject(0).getBoolean("requiresNetwork"));
        }
    }
    @Test public void explicitRetryRestartsOnlyTheExactFailedOperation() throws Exception {
        try (Harness host = new Harness()) {
            JSONObject queued = host.action(new JSONObject().put("type", "public").put("command", new JSONObject().put("type", "import").put("url", URL).put("subscription", this.settings()))); long id = queued.getJSONObject("operation").getLong("id");
            host.action(new JSONObject().put("type", "claim").put("id", id)); assertEquals("failed", host.action(new JSONObject().put("type", "fail").put("id", id).put("code", "format")).getJSONObject("operation").getString("status"));
            JSONObject retry = host.action(new JSONObject().put("type", "retry").put("id", id)); assertEquals("queued", retry.getJSONObject("operation").getString("status")); assertEquals(0, retry.getJSONObject("operation").getInt("attempts"));
            String before = host.store; try { host.action(new JSONObject().put("type", "retry").put("id", id + 1)); fail("Old operation cannot be retargeted"); } catch (Exception expected) { assertEquals(before, host.store); }
            host.action(new JSONObject().put("type", "claim").put("id", id)); assertEquals("complete", host.action(new JSONObject().put("type", "complete").put("id", id).put("raw", this.page("abcdefghijk").toString())).getJSONObject("operation").getString("status"));
        }
    }
    @Test public void cancelledOperationStaysStoppedUntilExplicitRetry() throws Exception {
        try (Harness host = new Harness()) {
            JSONObject queued = host.action(new JSONObject().put("type", "public").put("command", new JSONObject().put("type", "import").put("url", URL).put("subscription", this.settings()))); long id = queued.getJSONObject("operation").getLong("id");
            host.action(new JSONObject().put("type", "public").put("command", new JSONObject().put("type", "cancel")));
            assertEquals("cancelled", host.action(new JSONObject().put("type", "recover")).getJSONObject("operation").getString("status"));
            assertEquals("cancelled", host.action(new JSONObject().put("type", "due")).getJSONObject("operation").getString("status"));
            assertEquals("queued", host.action(new JSONObject().put("type", "retry").put("id", id)).getJSONObject("operation").getString("status"));
            assertEquals("running", host.action(new JSONObject().put("type", "claim").put("id", id)).getJSONObject("operation").getString("status"));
        }
    }
    @Test public void malformedFeedJournalDoesNotBlockOrdinaryQueueOrFolderCollection() throws Exception {
        try (Harness host = new Harness()) {
            host.action(new JSONObject().put("type", "state")); host.store = new JSONObject(host.store).put("sourceFeeds", new JSONObject().put("version", 99).put("retain", "user data")).toString(); String damaged = host.store; int[] reports = {0};
            BackgroundTransfers.isolateFeedWork(() -> host.action(new JSONObject().put("type", "recover")), failure -> reports[0]++);
            assertEquals(1, reports[0]); assertEquals(damaged, host.store);
            try { host.action(new JSONObject().put("type", "state")); fail("Subscriptions must still report their damaged journal"); } catch (Exception expected) { assertEquals(damaged, host.store); }
            JSONObject facts = new JSONObject().put("revision", "r1").put("currentId", JSONObject.NULL).put("files", new JSONArray()).put("history", new JSONArray()).put("settings", new JSONObject().put("speed", 1).put("backward", 15).put("forward", 30));
            JSONObject collected = host.call("shravanamBackground", new JSONObject().put("type", "collect").put("store", damaged).put("facts", facts).put("now", 200000)); assertEquals("user data", new JSONObject(collected.getString("store")).getJSONObject("sourceFeeds").getString("retain"));
            JSONObject context = new JSONObject().put("now", 1).put("connected", true).put("wifi", true).put("metered", false).put("storedBytes", 0).put("freeBytes", 1024L * 1024 * 1024);
            JSONObject queue = host.call("shravanamTransferQueue", new JSONObject().put("state", JSONObject.NULL).put("command", new JSONObject().put("type", "enqueue").put("origin", "manual").put("request", new JSONObject().put("type", "download").put("url", "https://www.youtube.com/watch?v=abcdefghijk").put("audioOnly", true).put("quality", 0))).put("context", context)); assertEquals("download", queue.getJSONObject("next").getJSONObject("request").getString("type"));
        }
    }
    @Test public void feedFailureIsolationNeverSwallowsOsCancellation() throws Exception {
        int[] reports = {0};
        try { BackgroundTransfers.isolateFeedWork(() -> { throw new InterruptedException("OS stop"); }, failure -> reports[0]++); fail("Cancellation must reach the worker owner"); } catch (InterruptedException expected) { assertEquals(0, reports[0]); }
        try { Thread.currentThread().interrupt(); BackgroundTransfers.isolateFeedWork(() -> { throw new IllegalStateException("Rhino observer stop"); }, failure -> reports[0]++); fail("Interrupted policy must stop"); } catch (InterruptedException expected) { assertEquals(0, reports[0]); } finally { Thread.interrupted(); }
    }
}

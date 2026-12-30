package org.karatala.shravanam.player;

import android.content.Context;
import android.os.SystemClock;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Timer;
import java.util.TimerTask;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongConsumer;
import kotlin.Unit;
import org.json.JSONObject;

/** Private CAS, pinned extractor execution and cancellation only. All feed policy is bundled TS. */
final class SourceFeedBackend {
    private static final AtomicLong processes = new AtomicLong();
    private final Context context;
    /** Own rules, not the ones of the transfer queue: a check of the subscriptions reads the complete library for seconds, and the queue must answer the interface during this time. */
    private BackgroundRuntime runtime;
    private boolean recovered;
    private volatile String process;
    private volatile Thread extraction;
    private volatile boolean cancelled;
    private volatile boolean timedOut, limited;
    private final java.util.concurrent.atomic.AtomicBoolean cancelStarted = new java.util.concurrent.atomic.AtomicBoolean();
    private JSONObject cached;
    private long cachedVersion = -1;
    SourceFeedBackend(Context context) { this.context = context.getApplicationContext(); }
    private synchronized BackgroundRuntime rules() throws Exception { if (this.runtime == null) this.runtime = BackgroundRuntime.subscriptions(this.context); return this.runtime; }
    static boolean scheduled(Context context) { try { return context.getSharedPreferences("source-feeds-background", 0).getBoolean("scheduled", false); } catch (ClassCastException failure) { PlaybackDiagnostics.record("feed.schedule.failed", "Malformed subscription wake flag; existing data is kept", failure); return false; } }
    private String deviceId() { byte[] bytes = new byte[16]; new SecureRandom().nextBytes(bytes); StringBuilder value = new StringBuilder("d"); for (byte part : bytes) value.append(Character.forDigit((part >>> 4) & 15, 16)).append(Character.forDigit(part & 15, 16)); return value.toString(); }
    private org.json.JSONArray metadataLanguages() {
        Object saved = ProfilePreferences.get(this.context, "video-captions").getAll().get("languages");
        if (saved instanceof String) {
            try { return new org.json.JSONArray((String) saved); }
            catch (org.json.JSONException ignored) { /* Fall back to the device locale. */ }
        }
        return new org.json.JSONArray();
    }
    /** Waits before each new attempt after another writer changed the library. The interface often saves several times in a row (for example after a YouTube metadata import), so immediate retries can all collide. */
    static final long[] conflictDelaysMs = { 0, 150, 400, 800, 1500, 2500 };
    synchronized JSONObject apply(JSONObject action) throws Exception { this.recover(); return this.change(action); }
    /** One time in a process, before the first use: work that the end of the last process stopped can start again. It needs the library, so the start of the transfer queue does not wait for it. */
    synchronized void recover() throws InterruptedException {
        if (this.recovered) return;
        BackgroundTransfers.isolateFeedWork(() -> this.change(new JSONObject().put("type", "recover")), BackgroundTransfers::feedProblem); this.recovered = true;
    }
    private JSONObject change(JSONObject action) throws Exception {
        for (int attempt = 0; attempt < conflictDelaysMs.length; attempt++) {
            if (conflictDelaysMs[attempt] > 0) Thread.sleep(conflictDelaysMs[attempt]);
            if (Thread.currentThread().isInterrupted()) throw new InterruptedException("Feed work stopped");
            JSONObject document = LibraryPlugin.readDocument(this.context, "library"); String before = document.isNull("data") ? null : document.getString("data");
            JSONObject result = this.rules().feeds(new JSONObject().put("store", before == null ? JSONObject.NULL : before).put("deviceId", this.deviceId()).put("action", action).put("languages", this.metadataLanguages()).put("siteConfigs", SiteConfigs.load(this.context)).put("locale", java.util.Locale.getDefault().toLanguageTag()).put("now", System.currentTimeMillis()));
            synchronized (LibraryPlugin.fileLock) {
                if (Thread.currentThread().isInterrupted()) throw new InterruptedException("Feed work stopped");
                if (LibraryPlugin.documentVersion(this.context, "library") != document.getLong("version")) continue;
                // An extra wake after a crash is safe; losing the journal's only wake is not.
                if (result.getBoolean("scheduled")) this.context.getSharedPreferences("source-feeds-background", 0).edit().putBoolean("scheduled", true).commit();
                String next = result.getString("store"); if (!next.equals(before)) LibraryPlugin.writeDocument(this.context, "library", document.getLong("version"), next);
                if (!result.getBoolean("scheduled")) this.context.getSharedPreferences("source-feeds-background", 0).edit().putBoolean("scheduled", false).commit();
                result.remove("store"); this.cached = result; this.cachedVersion = LibraryPlugin.documentVersion(this.context, "library");
                return new JSONObject(result.toString());
            }
        }
        throw new LibraryChanged("The library changed. Retry the feed action / Библиотека изменилась. Повторите действие");
    }
    synchronized JSONObject state() throws Exception { if (this.cached != null && LibraryPlugin.documentVersion(this.context, "library") == this.cachedVersion) return new JSONObject(this.cached.toString()); return this.apply(new JSONObject().put("type", "state")); }
    JSONObject command(JSONObject command) throws Exception { if (command != null && command.length() == 1 && "state".equals(command.optString("type"))) return this.state(); return this.apply(new JSONObject().put("type", "public").put("command", command)); }
    void cancelOperation(long id) throws Exception { JSONObject current = this.state().optJSONObject("operation"); if (current != null && current.optLong("id") == id && ("queued".equals(current.optString("status")) || "running".equals(current.optString("status")))) this.command(new JSONObject().put("type", "cancel")); }
    void retryOperation(long id) throws Exception { JSONObject current = this.state().optJSONObject("operation"); if (current == null || current.optLong("id") != id) throw new IllegalArgumentException("The source changed. Refresh it from Subscriptions / Источник изменился. Обновите его в подписках"); if ("failed".equals(current.optString("status")) || "cancelled".equals(current.optString("status"))) this.apply(new JSONObject().put("type", "retry").put("id", id)); else if (!"queued".equals(current.optString("status"))) throw new IllegalArgumentException("Refresh this source from Subscriptions / Обновите источник в подписках"); }
    void cancel() {
        this.cancelled = true; if (this.cancelStarted.getAndSet(true)) return; String process = this.process; Thread owner = this.extraction;
        if (owner == null) return;
        new Thread(() -> { try { if (process != null) YoutubeDL.INSTANCE.destroyProcessById(process); } catch (Exception | LinkageError failure) { PlaybackDiagnostics.record("feed.cancel.failed", "The extractor owner will be interrupted", failure); } finally { if (process != null && process.equals(this.process) && this.extraction == owner) owner.interrupt(); } }, "shravanam-feed-cancel").start();
    }
    private void check(long deadline) throws InterruptedException { if (this.limited) throw new IllegalArgumentException("Feed metadata exceeds its output limit"); if (this.cancelled || Thread.currentThread().isInterrupted() || SystemClock.elapsedRealtime() >= deadline) throw new InterruptedException("Feed extraction stopped"); }
    long execute(long operationId, LongConsumer progress) throws Exception {
        this.cancelled = false; this.timedOut = false; this.limited = false; this.cancelStarted.set(false); this.extraction = Thread.currentThread(); this.process = "shravanam-feed-" + processes.incrementAndGet();
        final String process = this.process; final long deadline = SystemClock.elapsedRealtime() + 60000; Timer timeout = new Timer(true);
        timeout.schedule(new TimerTask() { @Override public void run() { if (process.equals(SourceFeedBackend.this.process)) { SourceFeedBackend.this.timedOut = true; SourceFeedBackend.this.cancel(); } } }, 60000);
        try {
            JSONObject claimed = this.apply(new JSONObject().put("type", "claim").put("id", operationId)); this.check(deadline);
            JSONObject siteRequest = claimed.optJSONObject("request");
            if (siteRequest != null && "http".equals(siteRequest.optString("type"))) {
                // Configured sites: one bounded page read. Packaged TS owns redirects, cookie eligibility and parsing.
                org.json.JSONArray configs = SiteConfigs.load(this.context);
                String text = SiteHttp.read(siteRequest.getString("url"), siteRequest.getString("auth"), input -> this.rules().sitePolicy(input.put("siteConfigs", configs)), address -> SiteCookies.header(address), () -> this.cancelled || Thread.currentThread().isInterrupted() || SystemClock.elapsedRealtime() >= deadline);
                this.check(deadline); long bytes = text.getBytes(StandardCharsets.UTF_8).length; progress.accept(bytes);
                this.apply(new JSONObject().put("type", "complete").put("id", operationId).put("raw", text)); return bytes;
            }
            ArrayList<String> arguments = new ArrayList<>(); org.json.JSONArray supplied = claimed.getJSONArray("arguments"); for (int index = 0; index < supplied.length(); index++) arguments.add(supplied.getString(index));
            if (arguments.isEmpty() || arguments.size() > 64) throw new IllegalArgumentException("Invalid feed extraction arguments");
            YouTubeRuntime.initialize(this.context); this.check(deadline); YoutubeDLRequest request = new YoutubeDLRequest(arguments);
            long[] observed = {0};
            YoutubeDLResponse response = YoutubeDL.INSTANCE.execute(request, process, true, (percent, eta, line) -> {
                if (line != null) { observed[0] += line.getBytes(StandardCharsets.UTF_8).length + 1; progress.accept(observed[0]); if (observed[0] > 3 * 1024 * 1024) this.limited = true; if (this.limited || this.cancelled || SystemClock.elapsedRealtime() >= deadline) this.cancel(); }
                return Unit.INSTANCE;
            });
            this.check(deadline); String text = response.getOut(); long bytes = text.getBytes(StandardCharsets.UTF_8).length;
            if (bytes > 2 * 1024 * 1024) throw new IllegalArgumentException("Feed metadata exceeds 2 MB"); progress.accept(Math.max(observed[0], bytes)); this.check(deadline);
            this.apply(new JSONObject().put("type", "complete").put("id", operationId).put("raw", text)); return Math.max(observed[0], bytes);
        } catch (Exception failure) {
            boolean interrupted = Thread.interrupted();
            try { this.apply(new JSONObject().put("type", "fail").put("id", operationId).put("code", this.limited || failure instanceof IllegalArgumentException ? "format" : "network").put("interrupted", interrupted && !this.timedOut && !this.limited)); }
            catch (Exception recordFailure) { PlaybackDiagnostics.record("feed.state.failed", "Cannot retain feed failure; existing records are kept", recordFailure); }
            finally { if (interrupted && !this.timedOut && !this.limited) Thread.currentThread().interrupt(); }
            if (this.limited) throw new IllegalArgumentException("Feed metadata exceeds its output limit", failure);
            throw failure;
        } finally { timeout.cancel(); this.extraction = null; this.process = null; }
    }
}

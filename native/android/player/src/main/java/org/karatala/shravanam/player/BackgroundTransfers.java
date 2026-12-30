package org.karatala.shravanam.player;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.SystemClock;
import android.util.AtomicFile;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

// OS execution, private durable bytes, and I/O only. The APK's shared TS reducer selects work.
final class BackgroundTransfers {
    @FunctionalInterface interface FeedWork { void run() throws Exception; }
    static void isolateFeedWork(FeedWork work, java.util.function.Consumer<Exception> report) throws InterruptedException {
        try { work.run(); }
        catch (Exception failure) { if (failure instanceof InterruptedException || Thread.currentThread().isInterrupted()) throw new InterruptedException("Feed work stopped"); report.accept(failure); }
    }
    @FunctionalInterface interface TransferStart { void run() throws Exception; }
    static void startTransferWork(TransferStart foreground, TransferStart scheduled, java.util.function.BiConsumer<String, Exception> report) throws Exception {
        Exception foregroundFailure = null;
        try { foreground.run(); }
        catch (Exception failure) {
            if (failure instanceof InterruptedException || Thread.currentThread().isInterrupted()) throw new InterruptedException("Transfer start cancelled");
            foregroundFailure = failure;
            report.accept("foreground", failure);
        }
        try { scheduled.run(); }
        catch (Exception failure) {
            if (failure instanceof InterruptedException || Thread.currentThread().isInterrupted()) throw new InterruptedException("Transfer scheduling cancelled");
            report.accept("scheduled", failure);
            if (foregroundFailure != null) { failure.addSuppressed(foregroundFailure); throw failure; }
        }
    }
    static final int PERIODIC = 3004, ONCE = 3005;
    private static BackgroundTransfers instance;
    static boolean currentBusy() { return instance != null && instance.busy(); }
    private static volatile boolean visible;
    static boolean interfaceVisible() { return visible; }
    static void interfaceVisible(Context context, boolean value) { visible = value; if (!value) { scheduleAsync(context); LibraryExchange.soon(context); } }
    /** Runs when the person leaves the interface or changes the folder. The wake of the subscriptions is brought up to date first, also for those that came with an imported library. */
    static void scheduleAsync(Context context) { new Thread(() -> { try { BackgroundTransfers transfers = get(context); transfers.feeds.recover(); transfers.schedule(); } catch (Exception failure) { TransferLog.failure("background.schedule", "Cannot schedule background work", failure); } }, "shravanam-background-schedule").start(); }
    static synchronized BackgroundTransfers get(Context context) throws Exception { if (instance == null) instance = new BackgroundTransfers(context.getApplicationContext()); return instance; }
    private final Context context;
    private final BackgroundRuntime runtime;
    private final AtomicFile file;
    private final SourceFeedBackend feeds;
    private final Object lock = new Object();
    private final Object workerLifecycle = new Object();
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private JSONObject state;
    private String persisted;
    private volatile Thread worker;
    private volatile DownloadTransfer download;
    private volatile boolean stopping;
    private long measuredAt, storedBytes;
    private volatile JSONObject active;
    private volatile long runId;
    private long progressPersistedAt;

    private BackgroundTransfers(Context context) throws Exception {
        this.context = context; this.runtime = BackgroundRuntime.transfers(context); this.file = new AtomicFile(new File(context.getNoBackupFilesDir(), "background-transfers.json"));
        try { byte[] bytes = this.file.readFully(); if (bytes.length > 2 * 1024 * 1024) throw new IllegalStateException("Background settings are too large"); this.state = new JSONObject(new String(bytes, StandardCharsets.UTF_8)); }
        catch (FileNotFoundException missing) { this.state = new JSONObject().put("intervalMinutes", 15).put("lastRun", JSONObject.NULL).put("lastSuccess", JSONObject.NULL).put("lastError", JSONObject.NULL).put("queue", JSONObject.NULL); }
        if (this.state.optInt("intervalMinutes", 0) < 15 || this.state.optInt("intervalMinutes", 0) > 1440) throw new IllegalStateException("Cannot read background settings. Existing data was kept");
        this.dispatch(new JSONObject().put("type", "recover"));
        this.feeds = new SourceFeedBackend(context);
    }
    private void persist() throws Exception {
        String text = this.state.toString(); if (text.equals(this.persisted)) return; byte[] bytes = text.getBytes(StandardCharsets.UTF_8); if (bytes.length > 2 * 1024 * 1024) throw new IllegalStateException("Transfer queue is full"); FileOutputStream output = this.file.startWrite();
        try { output.write(bytes); this.file.finishWrite(output); this.persisted = text; } catch (Exception failure) { this.file.failWrite(output); throw failure; }
    }
    static long storedBytes(File directory) throws Exception { return storage(directory.getCanonicalFile(), 0, new int[] { 0 }); }
    private static long storage(File directory, int depth, int[] visited) throws Exception {
        if (depth > 8 || ++visited[0] > 10000) throw new IllegalStateException("Offline storage listing is too large");
        if (!directory.getCanonicalFile().equals(directory.getAbsoluteFile())) throw new SecurityException("Unsafe offline storage location");
        if (!directory.exists()) return 0; if (directory.isFile()) return directory.length(); File[] children = directory.listFiles(); if (children == null) throw new IllegalStateException("Cannot inspect offline storage"); long bytes = 0;
        for (File child : children) bytes += storage(child, depth + 1, visited); return bytes;
    }
    private JSONObject facts() throws Exception {
        ConnectivityManager manager = this.context.getSystemService(ConnectivityManager.class); NetworkCapabilities network = manager == null ? null : manager.getNetworkCapabilities(manager.getActiveNetwork());
        boolean connected = network != null && network.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && network.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        if (SystemClock.elapsedRealtime() - this.measuredAt > 10000 || this.measuredAt == 0) { this.storedBytes = storedBytes(new File(this.context.getNoBackupFilesDir(), "youtube-downloads")); this.measuredAt = SystemClock.elapsedRealtime(); }
        return new JSONObject().put("now", System.currentTimeMillis()).put("connected", connected).put("wifi", connected && network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)).put("metered", connected && manager.isActiveNetworkMetered()).put("storedBytes", this.storedBytes).put("freeBytes", Math.max(0, this.context.getNoBackupFilesDir().getUsableSpace()));
    }
    JSONObject storage(JSONObject files) throws Exception { return this.runtime.storage(files); }
    private JSONObject dispatch(JSONObject command) throws Exception { return this.dispatch(command, true); }
    private JSONObject dispatch(JSONObject command, boolean durable) throws Exception {
        JSONObject result; synchronized (this.lock) { result = this.runtime.queue(new JSONObject().put("state", this.state.opt("queue")).put("command", command).put("context", this.facts())); this.state.put("queue", result.getJSONObject("state")); if (durable || !result.isNull("stop")) this.persist(); }
        if (!result.isNull("stop")) this.cancelWorker(); return result;
    }
    JSObject snapshot() throws Exception { this.dispatch(new JSONObject().put("type", "tick")); synchronized (this.lock) { return new JSObject(this.state.toString()).put("supported", true).put("running", this.worker != null); } }
    private boolean networkFolder() { String tree = this.context.getSharedPreferences("shravanam.folder", Context.MODE_PRIVATE).getString("tree", ""); if (tree.isEmpty()) return false; String authority = android.net.Uri.parse(tree).getAuthority(); return !("com.android.externalstorage.documents".equals(authority) || "com.android.providers.downloads.documents".equals(authority) || "com.android.providers.media.documents".equals(authority)); }
    private JSONObject enqueue(JSONObject request, String origin) throws Exception { return this.dispatch(new JSONObject().put("type", "enqueue").put("request", request).put("origin", origin).put("resumePolicy", "automatic").put("requiresNetwork", "download".equals(request.optString("type")) || "feed".equals(request.optString("type")) || this.networkFolder())); }
    JSONObject feedCommand(JSONObject command) throws Exception {
        synchronized (this.feeds) {
            JSONObject result = this.feeds.command(command);
            if (!"state".equals(command.optString("type"))) { this.reconcileFeedOperation(result); this.schedule(); BackgroundTransferService.start(this.context); }
            return result.getJSONObject("state");
        }
    }
    private void reconcileFeedOperation(JSONObject result) throws Exception {
        JSONObject operation = result.optJSONObject("operation"); long current = operation == null ? -1 : operation.optLong("id"); boolean pending = operation != null && ("queued".equals(operation.optString("status")) || "running".equals(operation.optString("status")));
        JSONArray obsolete = new JSONArray(); synchronized (this.lock) { JSONArray jobs = this.state.getJSONObject("queue").getJSONArray("jobs"); for (int index = 0; index < jobs.length(); index++) { JSONObject job = jobs.getJSONObject(index), request = job.getJSONObject("request"); if ("feed".equals(request.optString("type")) && (!pending || request.optLong("operationId") != current) && !"ready".equals(job.optString("status")) && !"cancelled".equals(job.optString("status"))) obsolete.put(job.getString("id")); } }
        for (int index = 0; index < obsolete.length(); index++) this.dispatch(new JSONObject().put("type", "cancel").put("id", obsolete.getString(index)));
        if (pending) this.enqueue(new JSONObject().put("type", "feed").put("operationId", current).put("title", operation.optString("url")), operation.optBoolean("automatic") ? "auto" : "manual");
    }
    private boolean hasFeedJob() throws Exception { synchronized (this.lock) { JSONArray jobs = this.state.getJSONObject("queue").getJSONArray("jobs"); for (int idx = 0; idx < jobs.length(); idx++) if ("feed".equals(jobs.getJSONObject(idx).getJSONObject("request").optString("type"))) return true; return false; } }
    private void feedMaintenance(boolean due) throws Exception {
        isolateFeedWork(() -> this.maintainFeeds(due), BackgroundTransfers::feedProblem);
    }
    static void feedProblem(Exception failure) { PlaybackDiagnostics.record("feed.maintenance.failed", "Subscriptions are unavailable; other transfers continue and existing data is kept", failure); }
    private void maintainFeeds(boolean due) throws Exception {
        if (this.stopping || Thread.currentThread().isInterrupted()) throw new InterruptedException("Feed work stopped");
        // Without subscriptions and their work there is nothing to read the complete library for.
        if (!due && !SourceFeedBackend.scheduled(this.context) && !this.hasFeedJob()) return;
        synchronized (this.feeds) {
        JSONObject result = due ? this.feeds.apply(new JSONObject().put("type", "due")) : this.feeds.state(); this.reconcileFeedOperation(result);
        JSONArray pending = result.getJSONArray("pending");
        for (int index = 0; index < Math.min(pending.length(), 32); index++) {
            if (this.stopping || Thread.currentThread().isInterrupted()) throw new InterruptedException("Feed work stopped");
            JSONObject item = pending.getJSONObject(index); boolean audio = item.getBoolean("audioOnly"); int quality = item.getInt("quality"); YouTubeSource source = YouTubeSource.parse(item.getString("url"));
            OfflineDownloads.get(this.context).keep(source.videoId + (audio ? "-audio" : "-video-" + quality));
            if (OfflineDownloads.get(this.context).ready(source.id, !audio, audio ? null : source.videoId + "-video-" + quality) == null) {
                synchronized (this.lock) { if (this.state.getJSONObject("queue").getJSONArray("jobs").length() >= 256) break; }
                this.enqueue(new JSONObject().put("type", "download").put("url", source.url).put("audioOnly", audio).put("quality", audio ? 0 : quality), "auto");
            }
            this.feeds.apply(new JSONObject().put("type", "ack-download").put("download", item));
        }
        }
    }
    void command(JSONObject command, boolean userAction) throws Exception {
        String type = command.getString("type");
        if ("configure".equals(type)) {
            if (command.has("intervalMinutes") && (!(command.opt("intervalMinutes") instanceof Number) || command.getDouble("intervalMinutes") != command.getInt("intervalMinutes") || command.getInt("intervalMinutes") < 15 || command.getInt("intervalMinutes") > 1440)) throw new IllegalArgumentException("Use a background interval from 15 to 1440 minutes");
            synchronized (this.lock) { if (command.has("intervalMinutes")) this.state.put("intervalMinutes", command.getInt("intervalMinutes")); this.persist(); }
        } else if ("queue".equals(type)) {
            JSONObject queue = command.getJSONObject("command");
            if (!this.runtime.userCommand(queue)) throw new IllegalArgumentException("Unknown queue action");
            if ("enqueue".equals(queue.optString("type"))) { JSONObject request = queue.getJSONObject("request"); if ("folder-sync".equals(request.optString("type"))) queue.put("requiresNetwork", this.networkFolder()); }
            JSONObject feedJob = java.util.Arrays.asList("cancel", "retry").contains(queue.optString("type")) ? this.job(queue.optString("id")) : null;
            if (feedJob != null && "feed".equals(feedJob.getJSONObject("request").optString("type"))) {
                synchronized (this.feeds) { long operationId = feedJob.getJSONObject("request").getLong("operationId"); if ("retry".equals(queue.optString("type"))) this.feeds.retryOperation(operationId); this.dispatch(queue); if ("cancel".equals(queue.optString("type"))) isolateFeedWork(() -> this.feeds.cancelOperation(operationId), BackgroundTransfers::feedProblem); }
            } else this.dispatch(queue);
        } else if ("run".equals(type)) this.enqueue(new JSONObject().put("type", "folder-sync"), "manual");
        else throw new IllegalArgumentException("Unknown background command");
        if (userAction && "queue".equals(type) && java.util.Arrays.asList("enqueue", "retry", "resume", "resume-all", "batch").contains(command.getJSONObject("command").optString("type"))) this.startQueuedWork();
        // A pause, a cancel or a removal with nothing left to run must not show the transfer notification.
        else { this.schedule(); if (userAction && !"configure".equals(type) && (this.worker != null || !this.dispatch(new JSONObject().put("type", "tick")).isNull("next"))) BackgroundTransferService.start(this.context); }
    }
    void enqueueDownload(String url, boolean audioOnly, int quality, String retryId, boolean automatic) throws Exception {
        OfflineDownloads store = OfflineDownloads.get(this.context);
        if (retryId != null && this.retryDownload(retryId)) { this.startQueuedWork(); return; }
        OfflineDownloads.Job previous = retryId == null ? null : store.job(retryId);
        if (retryId != null && previous == null) throw new IllegalArgumentException("Add this YouTube link again");
        if (previous != null) { url = previous.source.url; audioOnly = previous.audioOnly; quality = previous.quality; }
        // A site link is checked by the packaged parsers; only links they accept, in their canonical form, reach the queue.
        if (!SiteMedia.isYouTube(url)) { SiteMedia.Source site = SiteMedia.parse(this.context, url); if (site == null) throw new IllegalArgumentException("Cannot download this link. Paste a link to one YouTube video or one recording page, for example https://audioveda.ru/audios/1762."); url = site.url; audioOnly = true; }
        OfflineDownloads.Source source = OfflineDownloads.Source.of(url); if (automatic) store.cacheOnly(downloadId(source, audioOnly, quality)); else store.keep(downloadId(source, audioOnly, quality));
        if (store.ready(source.id, !audioOnly, audioOnly ? null : source.key + "-video-" + DownloadProtocol.quality(quality)) != null) return;
        JSONObject request = new JSONObject().put("type", "download").put("url", source.url).put("audioOnly", audioOnly).put("quality", audioOnly ? 0 : quality);
        if (source.site && !automatic) request.put("explicit", true);
        this.enqueue(request, automatic ? "auto" : "manual");
        if (!automatic) this.retryDownload(downloadId(source, audioOnly, quality));
        // An automatic download that must wait, for example for Wi-Fi, only gets a scheduled job: the foreground service would show its notification and end at once.
        if (automatic && this.worker == null && this.dispatch(new JSONObject().put("type", "tick")).isNull("next")) { this.schedule(); return; }
        this.startQueuedWork();
    }
    private boolean retryDownload(String id) throws Exception {
        String queueId = this.downloadQueueId(id);
        if (queueId == null) return false;
        this.dispatch(new JSONObject().put("type", "retry").put("id", queueId));
        return true;
    }
    private static String downloadId(OfflineDownloads.Source source, boolean audioOnly, int quality) { return source.downloadId(audioOnly, quality); }
    private void startQueuedWork() throws Exception { startTransferWork(() -> BackgroundTransferService.start(this.context), this::schedule, (route, failure) -> TransferLog.failure("transfer.start." + route, "Android could not start work through the " + route + " route", failure)); }
    String downloadQueueId(String id) throws Exception {
        synchronized (this.lock) { JSONArray jobs = this.state.getJSONObject("queue").getJSONArray("jobs"); for (int idx = 0; idx < jobs.length(); idx++) { JSONObject job = jobs.getJSONObject(idx), request = job.getJSONObject("request"); if ("download".equals(request.optString("type"))) { OfflineDownloads.Source source = OfflineDownloads.Source.of(request.getString("url")); if (downloadId(source, request.getBoolean("audioOnly"), request.getInt("quality")).equals(id)) return job.getString("id"); } } } return null;
    }
    /** Quality of a queued or running video download of this recording, or 0. Watch playback then reads the video stream that this download fills. */
    int pendingVideoQuality(String sourceId) throws Exception {
        synchronized (this.lock) {
            JSONArray jobs = this.state.getJSONObject("queue").getJSONArray("jobs");
            for (int idx = jobs.length() - 1; idx >= 0; idx--) {
                JSONObject job = jobs.getJSONObject(idx), request = job.getJSONObject("request");
                if (!"download".equals(request.optString("type")) || request.optBoolean("audioOnly", true) || java.util.Arrays.asList("ready", "cancelled", "failed").contains(job.optString("status"))) continue;
                try { if (OfflineDownloads.Source.of(request.getString("url")).id.equals(sourceId)) return request.getInt("quality"); }
                catch (IllegalArgumentException invalid) { /* Not a recording link. */ }
            }
        }
        return 0;
    }
    void downloadCommand(String id, String type) throws Exception { String queueId = this.downloadQueueId(id); if (queueId != null) this.dispatch(new JSONObject().put("type", type).put("id", queueId)); this.schedule(); }
    void forgetDownload(String id) throws Exception { String queueId = this.downloadQueueId(id); if (queueId != null) { this.dispatch(new JSONObject().put("type", "cancel").put("id", queueId)); this.dispatch(new JSONObject().put("type", "remove").put("id", queueId)); } }
    JSObject downloadsSnapshot(OfflineDownloads store) throws Exception {
        JSObject snapshot = store.snapshot(); JSONArray items = snapshot.getJSONArray("items");
        synchronized (this.lock) {
            JSONArray jobs = this.state.getJSONObject("queue").getJSONArray("jobs");
            for (int idx = 0; idx < jobs.length(); idx++) {
                JSONObject job = jobs.getJSONObject(idx), request = job.getJSONObject("request"); if (!"download".equals(request.optString("type"))) continue;
                OfflineDownloads.Source source = OfflineDownloads.Source.of(request.getString("url")); boolean audio = request.getBoolean("audioOnly"); String id = source.downloadId(audio, audio ? 0 : request.getInt("quality")); JSONObject item = null;
                for (int itemIdx = 0; itemIdx < items.length(); itemIdx++) if (id.equals(items.getJSONObject(itemIdx).optString("id"))) item = items.getJSONObject(itemIdx);
                if (item == null) { item = new JSONObject().put("id", id).put("sourceId", source.id).put("url", source.url).put("title", source.site ? android.net.Uri.parse(source.url).getHost() : source.key).put("audioOnly", audio).put("quality", audio ? 0 : request.getInt("quality")).put("favorite", false).put("percent", 0).put("downloaded", 0).put("bytes", 0).put("total", 0).put("speed", 0).put("eta", 0).put("part", 0).put("height", 0).put("audioBitrateKbps", 0).put("error", ""); items.put(item); }
                String status = job.getString("status"); if (!"ready".equals(status) && !"running".equals(status)) item.put("status", status).put("retryAt", job.getLong("retryAt")).put("waitReason", job.opt("reason"));
                if ("running".equals(status) && !"downloading".equals(item.optString("status")) && !"finishing".equals(item.optString("status"))) item.put("status", "downloading");
                item.put("queueId", job.getString("id"));
            }
        }
        return snapshot;
    }
    void folderChanged() throws Exception { synchronized (this.lock) { JSONArray jobs = this.state.getJSONObject("queue").getJSONArray("jobs"); JSONArray ids = new JSONArray(); for (int idx = 0; idx < jobs.length(); idx++) { JSONObject job = jobs.getJSONObject(idx); if (java.util.Arrays.asList("media", "folder-sync").contains(job.getJSONObject("request").optString("type"))) ids.put(job.getString("id")); } for (int idx = 0; idx < ids.length(); idx++) { this.dispatch(new JSONObject().put("type", "cancel").put("id", ids.getString(idx))); this.dispatch(new JSONObject().put("type", "remove").put("id", ids.getString(idx))); } } }
    /** The same rule as in src/transfer-queue.ts, so Android does not wake the app on mobile data for work that waits for Wi-Fi. */
    static boolean waitsForWifi(JSONObject job, JSONObject limits) { return limits.optBoolean("wifiOnly") || limits.optBoolean("autoWifiOnly", true) && "auto".equals(job.optString("origin")) && !job.optBoolean("urgent") && job.optJSONObject("request") != null && "download".equals(job.optJSONObject("request").optString("type")); }
    void schedule() throws Exception {
        JobScheduler scheduler = this.context.getSystemService(JobScheduler.class); if (scheduler == null) throw new IllegalStateException("Android background scheduling is unavailable"); JSONObject snapshot; synchronized (this.lock) { snapshot = new JSONObject(this.state.toString()); }
        ComponentName service = new ComponentName(this.context, BackgroundJobService.class);
        if (!BackgroundJobService.running(PERIODIC)) {
            int exchange = LibraryExchange.minutes(this.context); boolean subscriptions = SourceFeedBackend.scheduled(this.context);
            if (exchange > 0 || subscriptions) {
                // Android has no shorter period than 15 minutes.
                long interval = Math.max(15, Math.min(exchange > 0 ? exchange : Integer.MAX_VALUE, subscriptions ? snapshot.getInt("intervalMinutes") : Integer.MAX_VALUE)) * 60000L;
                JobInfo current = scheduler.getPendingJob(PERIODIC);
                if (current == null || current.getIntervalMillis() != interval) {
                    JobInfo periodic = new JobInfo.Builder(PERIODIC, service).setPersisted(true).setRequiresStorageNotLow(true).setPeriodic(interval).build();
                    if (scheduler.schedule(periodic) != JobScheduler.RESULT_SUCCESS) throw new IllegalStateException("Android did not accept periodic work");
                }
            } else scheduler.cancel(PERIODIC);
        }
        if (BackgroundJobService.running(ONCE)) return;
        JSONArray jobs = snapshot.getJSONObject("queue").getJSONArray("jobs"); boolean pending = false, onlyNetwork = true, onlyWifi = true; long delay = 30000; JSONObject limits = snapshot.getJSONObject("queue").getJSONObject("limits");
        for (int idx = 0; idx < jobs.length(); idx++) { JSONObject job = jobs.getJSONObject(idx); if (!"queued".equals(job.optString("status")) && !"waiting".equals(job.optString("status"))) continue; pending = true; onlyNetwork &= job.getBoolean("requiresNetwork"); onlyWifi &= waitsForWifi(job, limits); if (job.optLong("retryAt", 0) > System.currentTimeMillis()) delay = Math.min(delay, Math.max(1000, job.getLong("retryAt") - System.currentTimeMillis())); }
        if (!pending || snapshot.getJSONObject("queue").getBoolean("paused")) { scheduler.cancel(ONCE); return; }
        JobInfo.Builder once = new JobInfo.Builder(ONCE, service).setPersisted(true).setRequiresStorageNotLow(true).setMinimumLatency(delay).setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_EXPONENTIAL);
        if (onlyNetwork) once.setRequiredNetworkType(onlyWifi ? JobInfo.NETWORK_TYPE_UNMETERED : JobInfo.NETWORK_TYPE_ANY);
        JobInfo job = once.build(), current = scheduler.getPendingJob(ONCE);
        if (current != null && current.getNetworkType() == job.getNetworkType() && current.getMinLatencyMillis() <= delay) return;
        if (scheduler.schedule(job) != JobScheduler.RESULT_SUCCESS) throw new IllegalStateException("Android did not accept the transfer job");
    }
    long run(boolean foreground, boolean periodic, Runnable complete) throws Exception {
        final long run;
        synchronized (this.workerLifecycle) { if (this.worker != null) return 0; this.stopping = false; this.worker = new Thread(); run = ++this.runId; }
        this.executor.execute(() -> {
            synchronized (this.workerLifecycle) { this.worker = Thread.currentThread(); }
            long duration = foreground ? 355 * 60000L : 8 * 60000L; long deadline = SystemClock.elapsedRealtime() + duration; java.util.Timer timeout = new java.util.Timer(true);
            timeout.schedule(new java.util.TimerTask() { @Override public void run() { BackgroundTransfers.this.stop(run, "Transfer reached its execution time limit"); } }, duration);
            try {
                synchronized (this.lock) { this.state.put("lastRun", System.currentTimeMillis()).put("lastError", JSONObject.NULL); this.persist(); }
                if (periodic && LibraryExchange.minutes(this.context) > 0) this.enqueue(new JSONObject().put("type", "folder-sync"), "auto");
                // A check of the subscriptions reads the complete library, so downloads go first. Work of a list needs the check before it and after each of its pages.
                boolean checked = periodic; if (periodic) this.feedMaintenance(true);
                while (!this.stopping && SystemClock.elapsedRealtime() < deadline) {
                    JSONObject next = this.dispatch(new JSONObject().put("type", "tick")); if (next.isNull("next") && checked) break;
                    JSONObject selected = next.optJSONObject("next"); boolean feed = selected != null && "feed".equals(selected.getJSONObject("request").optString("type"));
                    if (selected == null || feed && !checked) { checked = true; this.feedMaintenance(false); continue; }
                    this.dispatch(new JSONObject().put("type", "start").put("id", selected.getString("id")));
                    synchronized (this.lock) { this.active = this.job(selected.getString("id")); } if (this.active == null || !"running".equals(this.active.optString("status"))) break;
                    this.execute(this.active);
                    synchronized (this.lock) { this.active = null; }
                    checked = feed; if (feed) this.feedMaintenance(false);
                }
            } catch (Exception failure) { if (!this.stopping && !(failure instanceof InterruptedException)) this.failure("queue", failure); }
            finally {
                timeout.cancel(); this.download = null;
                this.active = null;
                synchronized (this.workerLifecycle) { this.worker = null; }
                Thread.interrupted();
                if (foreground) try { this.schedule(); } catch (Exception failure) { this.failure("schedule", failure); }
                complete.run();
            }
        }); return run;
    }
    private JSONObject job(String id) throws Exception { synchronized (this.lock) { JSONArray jobs = this.state.getJSONObject("queue").getJSONArray("jobs"); for (int idx = 0; idx < jobs.length(); idx++) if (id.equals(jobs.getJSONObject(idx).optString("id"))) return new JSONObject(jobs.getJSONObject(idx).toString()); return null; } }
    private JSONObject event(JSONObject job, String type) throws Exception { return new JSONObject().put("type", type).put("id", job.getString("id")).put("generation", job.getLong("generation")); }
    private void progress(JSONObject job, long bytes, long total, long transferred) {
        try { long now = SystemClock.elapsedRealtime(); boolean durable = now - this.progressPersistedAt >= 500; this.dispatch(this.event(job, "progress").put("bytes", bytes).put("total", Math.max(bytes, total)).put("transferred", transferred), durable); if (durable) this.progressPersistedAt = now; } catch (Exception failure) { this.failure("progress", failure); this.cancelWorker(); }
    }
    private void execute(JSONObject job) throws Exception {
        JSONObject request = job.getJSONObject("request"); long size = 0;
        try {
            if ("folder-sync".equals(request.getString("type"))) { LibraryExchange exchange = LibraryExchange.get(this.context); if (!exchange.sync()) throw new IllegalStateException("The exchange with the library folder did not finish"); exchange.waitForCopies(); }
            else if ("feed".equals(request.getString("type"))) { size = this.feeds.execute(request.getLong("operationId"), bytes -> this.progress(job, bytes, bytes, bytes)); }
            else if ("download".equals(request.getString("type"))) {
                size = this.download(job, request);
                this.measuredAt = 0; StorageCleanup.soon(this.context, true); if (LibraryExchange.copiesMedia(this.context)) this.enqueue(new JSONObject().put("type", "folder-sync"), "auto");
            } else throw new IllegalArgumentException("Unknown background work");
            if (!this.stopping && !Thread.currentThread().isInterrupted()) { long transferred; synchronized (this.lock) { JSONObject current = this.job(job.getString("id")); transferred = current == null ? 0 : current.optLong("transferred"); } this.dispatch(this.event(job, "complete").put("bytes", size).put("total", size).put("transferred", transferred)); synchronized (this.lock) { this.state.put("lastSuccess", System.currentTimeMillis()).put("lastError", JSONObject.NULL); this.persist(); } }
            else { Thread.interrupted(); this.dispatch(this.event(job, "interrupted").put("recoverable", true)); }
        } catch (Exception failure) {
            if (this.stopping || failure instanceof InterruptedException || Thread.currentThread().isInterrupted()) {
                Thread.interrupted();
                this.dispatch(this.event(job, "interrupted").put("recoverable", true));
                return;
            }
            String reason = failure instanceof DownloadFailure ? ((DownloadFailure) failure).reason() : failure instanceof SecurityException ? "permission" : failure instanceof IllegalArgumentException ? "validation" : "transient";
            this.dispatch(this.event(job, "fail").put("reason", reason));
            if (failure instanceof DownloadFailure) {
                DownloadFailure issue = (DownloadFailure) failure;
                TransferLog.failure("download." + issue.stage, (request.optBoolean("audioOnly") ? "Audio " : "Video ") + job.getString("id") + " failed during " + issue.stage + " (" + issue.code + ")", issue);
            } else if ("feed".equals(request.optString("type"))) feedProblem(failure);
            else this.failure(request.optString("type"), failure);
        }
    }
    private long download(JSONObject job, JSONObject request) throws Exception {
        OfflineDownloads store = null;
        OfflineDownloads.Job copy = null;
        try {
            store = OfflineDownloads.get(this.context);
            boolean audio = request.getBoolean("audioOnly");
            if ("manual".equals(job.optString("origin"))) store.keep(downloadId(OfflineDownloads.Source.of(request.getString("url")), audio, audio ? 720 : request.getInt("quality")));
            copy = store.start(request.getString("url"), audio, audio ? 720 : request.getInt("quality"), null);
            if ("ready".equals(copy.status)) return copy.bytes;
            TransferBytes bytes = this.partBytes(store.directory(copy.id));
            DownloadTransfer transfer = new DownloadTransfer(this.context, copy.id, update -> {
                if (update.format.isEmpty()) return;
                bytes.update(update.format, update.bytes, update.total);
                this.progress(job, bytes.bytes(), bytes.total(), Math.max(0, bytes.transferred() - update.reused));
            });
            transfer.siteFallback(request.optBoolean("explicit", false));
            synchronized (this.lock) {
                JSONObject current = this.job(job.getString("id"));
                if (this.stopping || current == null || !"running".equals(current.optString("status")) || current.optLong("generation") != job.getLong("generation")) throw new InterruptedException("Download stopped");
                this.download = transfer;
            }
            transfer.run();
            OfflineDownloads.Job result = store.job(copy.id);
            if ("ready".equals(result.status)) return result.bytes;
            if ("interrupted".equals(result.status) || "cancelled".equals(result.status)) throw new InterruptedException("Download stopped");
            throw DownloadFailure.from("save-index", new IllegalStateException("Download did not reach the ready state"));
        } catch (Exception failure) {
            boolean interrupted = failure instanceof InterruptedException || this.stopping || Thread.currentThread().isInterrupted();
            DownloadFailure issue = DownloadFailure.from("prepare", failure);
            if (copy != null && store.running(copy.id)) {
                try { store.finish(copy.id, interrupted ? "interrupted" : "failed", interrupted ? "" : issue.code, null); }
                catch (Exception saveFailure) { PlaybackDiagnostics.record("download.save-index.failed", "Cannot release transfer index ownership", saveFailure); }
            }
            if (interrupted) throw new InterruptedException("Download stopped");
            throw issue;
        } finally { this.download = null; }
    }
    private void failure(String stage, Exception failure) {
        TransferLog.failure("background." + stage, "Background work failed during " + stage, failure);
        // A write conflict is not a folder access or free space problem: the library or playback changed while the work ran.
        String message = "folder-sync".equals(stage) && LibraryChanged.in(failure) ? "The library changed during the folder exchange, so nothing was written. Retry, or wait for the next exchange. / Библиотека изменилась во время обмена с папкой, поэтому ничего не записано. Повторите или дождитесь следующего обмена." : switch (stage) {
            case "schedule" -> "Android could not schedule the next background task. Open Shravanam to retry. / Android не запланировал следующую фоновую задачу. Откройте Shravanam, чтобы повторить.";
            case "progress" -> "Cannot save background progress. Check free space and retry. / Не удалось сохранить ход задачи. Проверьте свободное место и повторите.";
            case "folder-sync" -> "Cannot complete the folder transfer. Check folder access and free space, then retry. / Не удалось завершить передачу в папку. Проверьте доступ и свободное место, затем повторите.";
            default -> "Cannot process the background queue. Open the local log for details. / Не удалось обработать очередь. Подробности в локальном журнале.";
        };
        synchronized (this.lock) { try { this.state.put("lastError", message); this.persist(); } catch (Exception ignored) { } }
    }
    private TransferBytes partBytes(File directory) throws Exception { HashMap<String, Long> saved = new HashMap<>(); long unassigned = 0; File[] files = directory.listFiles(); if (files == null || files.length > 1000) throw new IllegalStateException("Cannot inspect partial downloads"); for (File file : files) { if (!file.getName().endsWith(".part")) continue; if (!directory.getCanonicalFile().equals(file.getCanonicalFile().getParentFile()) || !file.isFile()) throw new SecurityException("Invalid partial download"); java.util.regex.Matcher format = java.util.regex.Pattern.compile("\\.f([A-Za-z0-9_+-]{1,100})\\.").matcher(file.getName()); if (format.find()) saved.put(format.group(1), file.length()); else unassigned += file.length(); } return new TransferBytes(saved, unassigned); }
    private void cancelWorker() { DownloadTransfer download = this.download; if (download != null) download.cancel(true); JSONObject active = this.active; Thread worker = this.worker; if (active != null && "feed".equals(active.optJSONObject("request").optString("type")) && this.feeds != null) this.feeds.cancel(); if (active != null && "folder-sync".equals(active.optJSONObject("request").optString("type")) && worker != null) worker.interrupt(); }
    void stop(long owner, String reason) {
        synchronized (this.workerLifecycle) {
            if (owner == 0 || owner != this.runId || this.worker == null || this.stopping) return;
            this.stopping = true;
            final JSONObject job = this.active;
            TransferLog.warning("transfer.stop", job == null ? reason : reason + " (" + job.optString("id") + ", " + job.optString("status") + ")");
            this.worker.interrupt();
            this.cancelWorker();
        }
    }
    boolean busy() { return this.worker != null; }
}

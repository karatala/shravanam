package org.karatala.shravanam.player;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONArray;
import org.json.JSONObject;

// Started only by an explicit app/notification action, never by JobScheduler or a boot receiver.
public final class BackgroundTransferService extends Service {
    private static final String CHANNEL = "shravanam.transfers";
    private static final int NOTIFICATION = 3006;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock wake;
    private volatile long owner;
    private volatile boolean starting, finishing, refreshing;
    /** The last start request that Android delivered, and the number of ended runs of this instance. */
    private int lastStart;
    private volatile int session;
    private BackgroundTransfers transfers;
    static void start(Context context) { ContextCompat.startForegroundService(context, new Intent(context, BackgroundTransferService.class)); }
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onCreate() {
        super.onCreate(); if (Build.VERSION.SDK_INT >= 26) { NotificationChannel channel = new NotificationChannel(CHANNEL, this.getString(R.string.shravanam_transfers_channel), NotificationManager.IMPORTANCE_LOW); channel.setSound(null, null); this.getSystemService(NotificationManager.class).createNotificationChannel(channel); }
    }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (startId != 0) this.lastStart = startId;
        try { ServiceCompat.startForeground(this, NOTIFICATION, this.notification(null), Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0); }
        catch (RuntimeException failure) {
            TransferLog.failure("background.foreground.notification", "Android refused the foreground transfer notification", failure);
            this.finish();
            return START_NOT_STICKY;
        }
        String action = intent == null ? null : intent.getAction();
        if (this.starting && action == null || this.owner != 0 && action == null) return START_NOT_STICKY;
        boolean begin = !this.starting && this.owner == 0; if (begin) this.starting = true;
        final int session = this.session;
        new Thread(() -> {
            try {
                BackgroundTransfers transfers = BackgroundTransfers.get(this); this.transfers = transfers;
                if ("pause".equals(action)) transfers.command(new JSONObject().put("type", "queue").put("command", new JSONObject().put("type", "pause-all")), false);
                if ("resume".equals(action)) transfers.command(new JSONObject().put("type", "queue").put("command", new JSONObject().put("type", "resume-all")), false);
                if ("cancel".equals(action)) { JSONObject state = transfers.snapshot(); JSONArray jobs = state.getJSONObject("queue").getJSONArray("jobs"); for (int idx = 0; idx < jobs.length(); idx++) if ("running".equals(jobs.getJSONObject(idx).optString("status"))) transfers.command(new JSONObject().put("type", "queue").put("command", new JSONObject().put("type", "cancel").put("id", jobs.getJSONObject(idx).getString("id"))), false); }
                if (begin) { long owner = transfers.run(true, false, () -> this.handler.post(() -> { if (session == this.session) this.finish(); })); this.handler.post(() -> { if (this.finishing || session != this.session) { if (owner != 0) transfers.stop(owner, "Foreground transfer service finished before startup"); return; } this.starting = false; this.owner = owner; if (this.wake != null && this.wake.isHeld()) this.wake.release(); this.wake = ((PowerManager) this.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Shravanam:transfers"); this.wake.acquire(355 * 60000L); this.handler.removeCallbacks(this.refresh); this.handler.post(this.refresh); }); }
            } catch (Exception failure) { TransferLog.failure("background.foreground.start", "Android could not start the transfer", failure); this.handler.post(() -> { if (session == this.session) this.finish(); }); }
        }, "shravanam-transfer-start").start();
        return START_NOT_STICKY;
    }
    private final Runnable refresh = new Runnable() { @Override public void run() { if (BackgroundTransferService.this.finishing || BackgroundTransferService.this.refreshing) return; BackgroundTransferService.this.refreshing = true; new Thread(() -> { try { BackgroundTransfers transfers = BackgroundTransfers.get(BackgroundTransferService.this); JSONObject state = transfers.snapshot(); boolean idle = !transfers.busy();
                // The notification changes only on the main thread, where finish also runs: a late update after finish would leave a notification that nothing removes.
                BackgroundTransferService.this.handler.post(() -> { if (BackgroundTransferService.this.finishing) return; BackgroundTransferService.this.getSystemService(NotificationManager.class).notify(NOTIFICATION, BackgroundTransferService.this.notification(state)); if (BackgroundTransferService.this.owner == 0 && idle) BackgroundTransferService.this.onStartCommand(null, 0, 0); }); } catch (Exception failure) { PlaybackDiagnostics.record("background.notification.failed", "Cannot refresh transfer notification", failure); } finally { BackgroundTransferService.this.refreshing = false; if (!BackgroundTransferService.this.finishing) BackgroundTransferService.this.handler.postDelayed(this, 1000); } }, "shravanam-transfer-state").start(); } };
    private android.app.Notification notification(JSONObject state) {
        Intent launch = this.getPackageManager().getLaunchIntentForPackage(this.getPackageName()); PendingIntent open = launch == null ? null : PendingIntent.getActivity(this, NOTIFICATION, launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        boolean paused = state != null && state.optJSONObject("queue") != null && state.optJSONObject("queue").optBoolean("paused"); JSONObject active = null;
        JSONArray jobs = state == null || state.optJSONObject("queue") == null ? new JSONArray() : state.optJSONObject("queue").optJSONArray("jobs");
        if (jobs != null) for (int idx = 0; idx < jobs.length(); idx++) if ("running".equals(jobs.optJSONObject(idx).optString("status"))) active = jobs.optJSONObject(idx);
        String phase = phase(state);
        // An urgent job runs while the queue is paused: the button then is Pause, which stops this job too.
        paused = paused && !"running".equals(phase);
        String detail = "paused".equals(phase) ? this.getString(R.string.shravanam_transfers_paused) : "waiting".equals(phase) ? this.getString(R.string.shravanam_transfers_waiting) : active == null ? this.getString(R.string.shravanam_transfers_starting) : active.optLong("total", 0) > 0 ? Math.min(100, active.optLong("bytes") * 100 / active.optLong("total")) + "%" : this.getString(R.string.shravanam_download_starting);
        PendingIntent toggle = PendingIntent.getService(this, NOTIFICATION, new Intent(this, BackgroundTransferService.class).setAction(paused ? "resume" : "pause"), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent cancel = PendingIntent.getService(this, NOTIFICATION + 1, new Intent(this, BackgroundTransferService.class).setAction("cancel"), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        // Before the first read of the queue the service does not know if the queue is paused. A Pause button then would pause a queue that the person wants to continue, so the first notification has only Cancel.
        if (state == null) return new NotificationCompat.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download).setContentTitle(this.getString(R.string.shravanam_transfers_channel)).setContentText(detail).setContentIntent(open).setOnlyAlertOnce(true).setSilent(true).setOngoing(true).setCategory(NotificationCompat.CATEGORY_PROGRESS).setProgress(100, 0, true).addAction(android.R.drawable.ic_menu_close_clear_cancel, this.getString(android.R.string.cancel), cancel).build();
        return new NotificationCompat.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download).setContentTitle(this.getString(R.string.shravanam_transfers_channel)).setContentText(detail).setContentIntent(open).setOnlyAlertOnce(true).setSilent(true).setOngoing(true).setCategory(NotificationCompat.CATEGORY_PROGRESS).setProgress("paused".equals(phase) || "waiting".equals(phase) ? 0 : 100, active == null || active.optLong("total") <= 0 ? 0 : (int) Math.min(100, active.optLong("bytes") * 100 / active.optLong("total")), !"paused".equals(phase) && !"waiting".equals(phase) && (active == null || active.optLong("total") <= 0)).addAction(paused ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause, this.getString(paused ? R.string.shravanam_resume_play : R.string.shravanam_resume_pause), toggle).addAction(android.R.drawable.ic_menu_close_clear_cancel, this.getString(android.R.string.cancel), cancel).build();
    }
    /** What the notification says: a job runs, the person paused the queue, jobs wait for the network, free space or a retry time, or work starts. */
    static String phase(JSONObject state) {
        JSONObject queue = state == null ? null : state.optJSONObject("queue"); JSONArray jobs = queue == null ? null : queue.optJSONArray("jobs"); boolean waiting = false;
        if (jobs != null) for (int idx = 0; idx < jobs.length(); idx++) { String status = jobs.optJSONObject(idx).optString("status"); if ("running".equals(status)) return "running"; waiting |= "waiting".equals(status); }
        return queue != null && queue.optBoolean("paused") ? "paused" : waiting ? "waiting" : "starting";
    }
    /** Ends the run of this instance. Call it on the main thread. */
    private void release() { this.handler.removeCallbacksAndMessages(null); if (this.wake != null && this.wake.isHeld()) this.wake.release(); this.owner = 0; this.starting = false; this.session++; }
    private void finish() {
        if (this.finishing) return; this.release();
        // Android refuses the stop when it has a newer start request for this instance. The instance then stays, and that request begins the next run. A plain stopSelf would drop that request and the work of the person.
        if (this.lastStart != 0 && !this.stopSelfResult(this.lastStart)) return;
        this.finishing = true; this.stopForeground(STOP_FOREGROUND_REMOVE);
    }
    @Override public void onTimeout(int startId, int type) { if (this.transfers != null) this.transfers.stop(this.owner, "Android foreground transfer time limit reached"); this.finish(); }
    @Override public void onDestroy() { if (this.transfers != null) this.transfers.stop(this.owner, "Android closed the foreground transfer service"); this.release(); this.finishing = true; super.onDestroy(); }
}

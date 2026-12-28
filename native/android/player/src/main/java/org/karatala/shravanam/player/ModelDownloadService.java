package org.karatala.shravanam.player;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * Keeps the download of a speech model alive while the screen is off: a foreground notification with progress and Cancel, a partial wake lock and a
 * Wi-Fi lock. Without it Android cuts the network of the app a few seconds after the screen locks. `ModelDownloader` starts it on the press of the
 * person (the app is in front then); it stops itself when the download is no longer running. It owns no download state.
 */
public final class ModelDownloadService extends Service {
    private static final String CHANNEL = "shravanam.transfers";
    private static final int NOTIFICATION = 3008;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock wake;
    private WifiManager.WifiLock wifi;
    private boolean finishing;

    static void start(Context context) {
        try { ContextCompat.startForegroundService(context, new Intent(context, ModelDownloadService.class)); }
        catch (RuntimeException failure) { PlaybackDiagnostics.record("transcription.model.foreground", "Android refused the model download notification; the download continues while the app is open", failure); }
    }
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) { NotificationChannel channel = new NotificationChannel(CHANNEL, this.getString(R.string.shravanam_transfers_channel), NotificationManager.IMPORTANCE_LOW); channel.setSound(null, null); this.getSystemService(NotificationManager.class).createNotificationChannel(channel); }
    }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        ModelDownloader downloads = Transcriber.get(this).downloads();
        try { ServiceCompat.startForeground(this, NOTIFICATION, this.notification(downloads), Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0); }
        catch (RuntimeException failure) { PlaybackDiagnostics.record("transcription.model.foreground", "Android refused the model download notification", failure); this.finish(); return START_NOT_STICKY; }
        if (intent != null && "cancel".equals(intent.getAction())) downloads.cancel();
        if (this.wake == null) { this.wake = ((PowerManager) this.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Shravanam:model"); this.wake.acquire(3 * 60 * 60000L); }
        if (this.wifi == null) {
            WifiManager manager = (WifiManager) this.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (manager != null) { this.wifi = manager.createWifiLock(Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Shravanam:model"); this.wifi.setReferenceCounted(false); this.wifi.acquire(); }
        }
        this.handler.removeCallbacks(this.refresh);
        this.handler.postDelayed(this.refresh, 1000);
        return START_NOT_STICKY;
    }
    private final Runnable refresh = new Runnable() { @Override public void run() {
        if (ModelDownloadService.this.finishing) return;
        ModelDownloader downloads = Transcriber.get(ModelDownloadService.this).downloads();
        if (!downloads.running()) { ModelDownloadService.this.finish(); return; }
        ModelDownloadService.this.getSystemService(NotificationManager.class).notify(NOTIFICATION, ModelDownloadService.this.notification(downloads));
        ModelDownloadService.this.handler.postDelayed(this, 1000);
    } };
    private android.app.Notification notification(ModelDownloader downloads) {
        Intent launch = this.getPackageManager().getLaunchIntentForPackage(this.getPackageName());
        PendingIntent open = launch == null ? null : PendingIntent.getActivity(this, NOTIFICATION, launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent cancel = PendingIntent.getService(this, NOTIFICATION + 1, new Intent(this, ModelDownloadService.class).setAction("cancel"), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int percent = downloads.percent();
        String detail = percent >= 0 ? percent + "%" : this.getString(R.string.shravanam_model_download_waiting);
        return new NotificationCompat.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download).setContentTitle(this.getString(R.string.shravanam_model_download)).setContentText(detail).setContentIntent(open)
            .setOnlyAlertOnce(true).setSilent(true).setOngoing(true).setCategory(NotificationCompat.CATEGORY_PROGRESS).setProgress(100, Math.max(0, percent), percent < 0)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, this.getString(android.R.string.cancel), cancel).build();
    }
    private void finish() {
        if (this.finishing) return;
        this.finishing = true;
        this.handler.removeCallbacksAndMessages(null);
        if (this.wake != null && this.wake.isHeld()) this.wake.release();
        if (this.wifi != null && this.wifi.isHeld()) this.wifi.release();
        this.stopForeground(STOP_FOREGROUND_REMOVE);
        this.stopSelf();
    }
    /** Android 15 ends a data-sync service after its time limit: the download goes on while the app is open, and a broken connection is tried again. */
    @Override public void onTimeout(int startId, int type) { this.finish(); }
    @Override public void onDestroy() { this.finish(); super.onDestroy(); }
}

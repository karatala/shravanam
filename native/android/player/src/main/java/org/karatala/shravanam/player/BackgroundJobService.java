package org.karatala.shravanam.player;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

// Ordinary scheduled jobs execute directly. They never start a foreground service from the background.
public final class BackgroundJobService extends JobService {
    private static final class Run { final JobParameters parameters; volatile String stopReason; volatile long owner; Run(JobParameters parameters) { this.parameters = parameters; } }
    private static volatile Run current;
    static boolean running(int jobId) { Run run = current; return run != null && run.parameters.getJobId() == jobId; }
    @Override public boolean onStartJob(JobParameters parameters) {
        if (current != null) return false;
        Run run = new Run(parameters); current = run;
        new Thread(() -> {
            try {
                BackgroundTransfers transfers = BackgroundTransfers.get(this);
                if (run.stopReason == null) run.owner = transfers.run(false, parameters.getJobId() == BackgroundTransfers.PERIODIC, () -> this.finish(run, false));
                if (run.stopReason != null && run.owner != 0) transfers.stop(run.owner, run.stopReason);
                if (run.owner == 0) this.finish(run, false);
            } catch (Exception failure) { TransferLog.failure("background.job.start", "Cannot start scheduled work", failure); this.finish(run, true); }
        }, "shravanam-job-start").start();
        return true;
    }
    private void finish(Run run, boolean retry) {
        new Handler(Looper.getMainLooper()).post(() -> {
            if (current == run) {
                if (run.stopReason == null) this.jobFinished(run.parameters, retry);
                current = null;
            }
            if (!retry) BackgroundTransfers.scheduleAsync(this.getApplicationContext());
        });
    }
    @Override public boolean onStopJob(JobParameters parameters) {
        Run run = current;
        if (run != null && run.parameters.getJobId() == parameters.getJobId()) {
            run.stopReason = Build.VERSION.SDK_INT >= 31 ? "Android stopped scheduled work (reason " + parameters.getStopReason() + ")" : "Android stopped scheduled work";
            current = null;
            new Thread(() -> {
                try { BackgroundTransfers.get(this).stop(run.owner, run.stopReason); }
                catch (Exception failure) { TransferLog.failure("background.job.stop", "Cannot stop scheduled work", failure); }
            }, "shravanam-job-stop").start();
        }
        return false;
    }
}

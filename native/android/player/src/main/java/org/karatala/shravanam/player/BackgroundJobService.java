package org.karatala.shravanam.player;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.Handler;
import android.os.Looper;

// Ordinary scheduled jobs execute directly. They never start a foreground service from the background.
public final class BackgroundJobService extends JobService {
    private static final class Run { final JobParameters parameters; volatile boolean stopped; volatile long owner; Run(JobParameters parameters) { this.parameters = parameters; } }
    private Run current;
    @Override public boolean onStartJob(JobParameters parameters) {
        if (this.current != null) return false;
        Run run = new Run(parameters); this.current = run;
        new Thread(() -> {
            try {
                BackgroundTransfers transfers = BackgroundTransfers.get(this);
                if (!run.stopped) run.owner = transfers.run(false, parameters.getJobId() == BackgroundTransfers.PERIODIC, () -> this.finish(run, false));
                if (run.stopped && run.owner != 0) transfers.stop(run.owner);
                if (run.owner == 0) this.finish(run, false);
            } catch (Exception failure) { PlaybackDiagnostics.record("background.job.failed", "Cannot start scheduled work", failure); this.finish(run, true); }
        }, "shravanam-job-start").start();
        return true;
    }
    private void finish(Run run, boolean retry) { new Handler(Looper.getMainLooper()).post(() -> { if (this.current == run) { this.current = null; if (!run.stopped) this.jobFinished(run.parameters, retry); } }); }
    @Override public boolean onStopJob(JobParameters parameters) {
        Run run = this.current;
        if (run != null && run.parameters.getJobId() == parameters.getJobId()) { run.stopped = true; this.current = null; new Thread(() -> { try { BackgroundTransfers.get(this).stop(run.owner); } catch (Exception failure) { PlaybackDiagnostics.record("background.job.stop.failed", "Cannot stop scheduled work", failure); } }, "shravanam-job-stop").start(); }
        return false;
    }
}

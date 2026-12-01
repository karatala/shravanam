package org.karatala.shravanam.player;

import android.content.Context;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLException;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;
import java.io.IOException;
import java.util.Timer;
import java.util.TimerTask;
import java.util.concurrent.atomic.AtomicLong;
import org.json.JSONArray;
import org.json.JSONObject;

// Metadata I/O only. The packaged TypeScript selects the safe primitive fields and sums known sizes.
final class DownloadPreview {
    private static final AtomicLong processes = new AtomicLong();
    private final Context context;
    private final String processId = "shravanam-download-preview-" + processes.incrementAndGet();
    private volatile boolean cancelled;
    private volatile Thread task;
    DownloadPreview(Context context) { this.context = context.getApplicationContext(); }
    JSONObject read(String url, boolean audioOnly, int quality) throws Exception {
        YouTubeSource source = YouTubeSource.parse(url); DownloadProtocol.quality(quality); this.task = Thread.currentThread();
        Timer deadline = new Timer(true); deadline.schedule(new TimerTask() { @Override public void run() { DownloadPreview.this.cancel(); } }, 40000);
        try {
            this.check(); YouTubeRuntime.initialize(this.context); BackgroundRuntime runtime = new BackgroundRuntime(this.context);
            JSONArray prints = runtime.downloadPreview(new JSONObject().put("type", "templates")).getJSONArray("prints");
            YoutubeDLResponse response;
            try { response = this.execute(this.request(source.url, audioOnly, quality, prints, YouTubeRuntime.PRIMARY_CLIENT)); }
            catch (YoutubeDLException failure) { this.check(); response = this.execute(this.request(source.url, audioOnly, quality, prints, YouTubeRuntime.FALLBACK_CLIENT)); }
            this.check(); String output = response.getOut();
            if (response.getExitCode() != 0 || output.length() > 65536) throw new IOException("Download size is unavailable");
            return runtime.downloadPreview(new JSONObject().put("raw", output).put("url", source.url).put("audioOnly", audioOnly).put("quality", quality));
        } finally { deadline.cancel(); this.task = null; }
    }
    private YoutubeDLRequest request(String url, boolean audioOnly, int quality, JSONArray prints, String client) throws Exception {
        YoutubeDLRequest request = new YoutubeDLRequest(url); YouTubeRuntime.configure(request, client);
        for (String option : new String[] { "--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-playlist", "--no-check-formats", "--simulate", "--skip-download", "--no-color" }) request.addOption(option);
        request.addOption("--socket-timeout", "15").addOption("--retries", "0").addOption("--extractor-retries", "0").addOption("-f", DownloadProtocol.format(audioOnly, quality));
        if (!audioOnly) request.addOption("-S", "res:" + quality + ",vcodec:h264,acodec:aac");
        for (int index = 0; index < prints.length(); index++) request.addOption("--print", prints.getString(index));
        return request;
    }
    private YoutubeDLResponse execute(YoutubeDLRequest request) throws Exception { this.check(); return YoutubeDL.INSTANCE.execute(request, this.processId); }
    private void check() throws InterruptedException { if (this.cancelled || Thread.currentThread().isInterrupted()) throw new InterruptedException("Download preview cancelled"); }
    void cancel() {
        this.cancelled = true; Thread worker = this.task; if (worker == null) return;
        worker.interrupt(); new Thread(() -> { try { YoutubeDL.INSTANCE.destroyProcessById(this.processId); } catch (Exception | LinkageError ignored) { /* Only this metadata process is owned here. */ } }, "shravanam-preview-cancel").start();
    }
}

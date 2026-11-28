package org.karatala.shravanam.player;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.json.JSONObject;

@CapacitorPlugin(name = "ShravanamMediaTools")
public final class MediaToolsPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ExecutorService preferences = Executors.newSingleThreadExecutor();
    private LocalChapterReader reader;
    private Future<?> task;
    private String requestId = "";
    private PluginCall activeCall;
    private java.util.concurrent.atomic.AtomicBoolean delivered;
    private final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
    private Runnable timeout;
    @PluginMethod public void captionPreferences(PluginCall call) { this.preferences.execute(() -> { try { JSONObject result = new MediaRuntime(this.getContext()).call(new JSONObject().put("type", "languages").put("languages", call.getArray("languages"))); this.getContext().getSharedPreferences("video-captions", 0).edit().putString("languages", result.getJSONArray("languages").toString()).apply(); call.resolve(JSObject.fromJSONObject(result)); } catch (Exception failure) { call.reject("Choose up to six subtitle languages / Выберите до шести языков субтитров", failure); } }); }
    private void cancel() { if (this.timeout != null) this.handler.removeCallbacks(this.timeout); this.timeout = null; if (this.reader != null) this.reader.close(); this.reader = null; if (this.task != null) this.task.cancel(true); this.task = null; if (this.activeCall != null && this.delivered != null && this.delivered.compareAndSet(false, true)) this.activeCall.reject("Chapter reading cancelled or timed out / Чтение глав отменено или истекло время ожидания"); this.activeCall = null; this.requestId = ""; }
    @PluginMethod public void chapterMetadata(PluginCall call) {
        String key = call.getString("key", ""), request = call.getString("requestId", "");
        if (!key.matches("[a-f0-9]{64}") || !request.matches("chapters-[1-9][0-9]{0,15}")) { call.reject("Invalid chapter request"); return; }
        this.handler.post(() -> {
            this.cancel(); PlaybackService service = PlaybackService.instance; MediaFile file = service == null ? null : service.localMetadataFile(key);
            if (file == null) { call.reject("Open this local file first / Сначала откройте этот локальный файл"); return; }
            LocalChapterReader active = new LocalChapterReader(); this.reader = active; this.requestId = request;
            this.activeCall = call; java.util.concurrent.atomic.AtomicBoolean sent = new java.util.concurrent.atomic.AtomicBoolean(); this.delivered = sent;
            JSONObject types = service.metadataTypes();
            this.task = this.worker.submit(() -> { try { JSONObject result = active.read(this.getContext(), file, types); if (Thread.currentThread().isInterrupted() || active.cancellation.isCanceled()) throw new java.io.IOException("Chapter reading cancelled / Чтение глав отменено"); if (sent.compareAndSet(false, true)) call.resolve(JSObject.fromJSONObject(result)); }
                catch (Exception failure) { PlaybackDiagnostics.record("chapters.read.failed", "Local file metadata", failure); if (sent.compareAndSet(false, true)) call.reject(failure.getMessage() == null ? "Cannot read file chapters / Не удалось прочитать главы файла" : failure.getMessage()); }
                finally { active.close(); this.handler.post(() -> { if (this.reader == active) this.cancel(); }); }
            });
            this.timeout = () -> { if (this.reader == active) this.cancel(); }; this.handler.postDelayed(this.timeout, 15000);
        });
    }
    @PluginMethod public void cancelChapterMetadata(PluginCall call) { String request = call.getString("requestId", ""); this.handler.post(() -> { if (request.equals(this.requestId)) this.cancel(); call.resolve(); }); }
    @Override protected void handleOnDestroy() { this.handler.post(this::cancel); this.worker.shutdownNow(); this.preferences.shutdownNow(); super.handleOnDestroy(); }
}

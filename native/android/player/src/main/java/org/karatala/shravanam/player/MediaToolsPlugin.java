package org.karatala.shravanam.player;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import androidx.activity.result.ActivityResult;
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
    @PluginMethod public void captionPreferences(PluginCall call) { this.preferences.execute(() -> { try { JSONObject result = new MediaRuntime(this.getContext()).call(new JSONObject().put("type", "languages").put("languages", call.getArray("languages"))); ProfilePreferences.get(this.getContext(), "video-captions").edit().putString("languages", result.getJSONArray("languages").toString()).apply(); call.resolve(JSObject.fromJSONObject(result)); } catch (Exception failure) { call.reject("Choose up to six subtitle languages / Выберите до шести языков субтитров", failure); } }); }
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
    @PluginMethod public void storageUsage(PluginCall call) { this.preferences.execute(() -> { try { call.resolve(StorageUsage.read(this.getContext())); } catch (Exception failure) { call.reject("Cannot measure the used space. Retry. / Не удалось измерить занятое место. Повторите.", failure); } }); }
    private boolean choosingModel;
    @PluginMethod public void transcriptionState(PluginCall call) { call.resolve(Transcriber.get(this.getContext()).state()); }
    @PluginMethod public void transcriptionConfigure(PluginCall call) { try { Transcriber transcriber = Transcriber.get(this.getContext()); transcriber.configure(call.getString("language", "")); call.resolve(transcriber.state()); } catch (java.io.IOException failure) { call.reject(failure.getMessage()); } }
    @PluginMethod public void transcriptionCancel(PluginCall call) { Transcriber transcriber = Transcriber.get(this.getContext()); transcriber.cancel(); call.resolve(transcriber.state()); }
    @PluginMethod public void transcriptionFinish(PluginCall call) {
        Transcriber transcriber = Transcriber.get(this.getContext());
        String recordId = call.getString("recordId", ""), error = call.getString("error", "");
        if (!recordId.isEmpty() && recordId.matches("[a-z][a-z0-9_-]{0,95}")) transcriber.finish(call.getInt("id", -1), recordId);
        else transcriber.fail(call.getInt("id", -1), error.isEmpty() ? "Cannot save the transcript. Check free space and retry. / Не удалось сохранить расшифровку. Проверьте свободное место и повторите." : error.substring(0, Math.min(1000, error.length())));
        call.resolve(transcriber.state());
    }
    @PluginMethod public void transcriptionStart(PluginCall call) {
        String mediaId = call.getString("mediaId", ""), key = call.getString("key", ""), url = call.getString("url", "");
        if (!mediaId.matches("[a-z][a-z0-9_-]{0,95}")) { call.reject("Invalid transcription request"); return; }
        this.handler.post(() -> {
            android.net.Uri source = null;
            if (key.matches("[a-f0-9]{64}") && PlaybackService.instance != null) { MediaFile file = PlaybackService.instance.localMetadataFile(key); if (file != null) source = file.uri; }
            if (source == null && url.startsWith("https://")) {
                try { for (OfflineDownloads.Copy copy : OfflineDownloads.get(this.getContext()).readyCopies()) if (copy.url.equals(url) && copy.file.isFile()) { source = android.net.Uri.fromFile(copy.file); if (!copy.video) break; } }
                catch (java.io.IOException failure) { PlaybackDiagnostics.record("transcription.source.failed", "Downloaded copies", failure); }
            }
            if (source == null && url.matches("https://www\\.youtube\\.com/watch\\?v=[A-Za-z0-9_-]{11}")) { this.worker.execute(() -> this.startFromCache(call, mediaId, url.substring(url.length() - 11))); return; }
            if (source == null) { call.reject("Transcription needs a local file. Download this recording first or open its file on this device. / Для расшифровки нужен локальный файл. Сначала скачайте запись или откройте её файл на этом устройстве.", "local-file"); return; }
            android.net.Uri selected = source;
            this.worker.execute(() -> { try { Transcriber transcriber = Transcriber.get(this.getContext()); transcriber.start(mediaId, selected); call.resolve(transcriber.state()); } catch (java.io.IOException failure) { call.reject(failure.getMessage()); } });
        });
    }
    /**
     * A recording that played completely from the stream cache: its audio goes to a private file and is transcribed from there. Without a complete stream
     * the interface offers Download and transcribe (code local-file). The file is replaced at the next start and is never ready for other code.
     */
    private void startFromCache(PluginCall call, String mediaId, String videoId) {
        Transcriber transcriber = Transcriber.get(this.getContext());
        try {
            if (transcriber.busy()) { call.reject("Another transcription is active. Wait or cancel it first. / Другая расшифровка ещё выполняется. Дождитесь её завершения или отмените."); return; }
            if (!transcriber.model().isFile()) { call.reject("Choose a whisper.cpp model file first, for example ggml-base.bin. / Сначала выберите файл модели whisper.cpp, например ggml-base.bin."); return; }
            String key = MediaCache.completeYouTube(this.getContext(), videoId);
            if (key == null) { call.reject("Transcription needs a local file. Download this recording first or open its file on this device. / Для расшифровки нужен локальный файл. Сначала скачайте запись или откройте её файл на этом устройстве.", "local-file"); return; }
            java.io.File target = new java.io.File(this.getContext().getNoBackupFilesDir(), "whisper/cached-audio");
            MediaCache.export(this.getContext(), key, Long.parseLong(key.substring(key.lastIndexOf(':') + 1)), target);
            transcriber.start(mediaId, android.net.Uri.fromFile(target));
            call.resolve(transcriber.state());
        } catch (java.io.IOException failure) {
            String message = failure.getMessage();
            if (message != null && message.contains(" / ")) { call.reject(message); return; }
            PlaybackDiagnostics.record("transcription.source.failed", "Cached audio", failure);
            call.reject("Transcription needs a local file. Download this recording first or open its file on this device. / Для расшифровки нужен локальный файл. Сначала скачайте запись или откройте её файл на этом устройстве.", "local-file");
        }
    }
    @PluginMethod public void transcriptionDownloadModel(PluginCall call) {
        String file = call.getString("file", ""), sha256 = call.getString("sha256", "");
        Double bytes = call.getDouble("bytes");
        try { Transcriber transcriber = Transcriber.get(this.getContext()); transcriber.downloads().start(file, bytes == null ? -1 : bytes.longValue(), sha256); call.resolve(transcriber.state()); }
        catch (java.io.IOException failure) { call.reject(failure.getMessage()); }
    }
    /** Reads a pasted link without downloading the model: `list` gives the text of a public file list, else the size and SHA-256 of one file after its first-bytes check. */
    @PluginMethod public void transcriptionProbeModelUrl(PluginCall call) {
        String url = call.getString("url", "");
        boolean list = Boolean.TRUE.equals(call.getBoolean("list", false));
        this.worker.execute(() -> {
            try {
                if (list) { call.resolve(new JSObject().put("text", ModelLink.list(url))); return; }
                ModelLink.Facts facts = ModelLink.probe(url);
                JSObject result = new JSObject().put("sha256", facts.sha256);
                result.put("bytes", facts.bytes > 0 ? facts.bytes : org.json.JSONObject.NULL);
                call.resolve(result);
            } catch (java.io.IOException failure) { String message = failure.getMessage(); call.reject(message != null && message.contains(" / ") ? message : ModelDownloader.NETWORK); }
        });
    }
    @PluginMethod public void transcriptionDownloadModelUrl(PluginCall call) {
        try { Transcriber transcriber = Transcriber.get(this.getContext()); transcriber.downloads().startUrl(call.getString("url", ""), call.getString("file", "")); call.resolve(transcriber.state()); }
        catch (java.io.IOException failure) { call.reject(failure.getMessage()); }
    }
    @PluginMethod public void transcriptionCancelModelDownload(PluginCall call) { Transcriber transcriber = Transcriber.get(this.getContext()); transcriber.downloads().cancel(); call.resolve(transcriber.state()); }
    @PluginMethod public void transcriptionDeleteModel(PluginCall call) {
        String file = call.getString("file", "");
        this.worker.execute(() -> { try { Transcriber transcriber = Transcriber.get(this.getContext()); transcriber.removeModel(file); call.resolve(transcriber.state()); } catch (java.io.IOException failure) { call.reject(failure.getMessage()); } });
    }
    @PluginMethod public void transcriptionChooseModel(PluginCall call) {
        if (this.choosingModel) { call.reject("Finish the open file selection first / Сначала завершите выбор файла"); return; }
        this.choosingModel = true;
        android.content.Intent picker = new android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT).addCategory(android.content.Intent.CATEGORY_OPENABLE).setType("*/*");
        try { this.startActivityForResult(call, picker, "modelSelected"); }
        catch (Exception failure) { this.choosingModel = false; call.reject("Cannot open the file picker / Не удалось открыть выбор файла"); }
    }
    @ActivityCallback private void modelSelected(PluginCall call, ActivityResult result) {
        this.choosingModel = false;
        if (call == null) return;
        android.net.Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != android.app.Activity.RESULT_OK || uri == null) { call.resolve(Transcriber.get(this.getContext()).state().put("cancelled", true)); return; }
        this.worker.execute(() -> {
            String name = "";
            try (android.database.Cursor cursor = this.getContext().getContentResolver().query(uri, new String[]{ android.provider.OpenableColumns.DISPLAY_NAME }, null, null, null)) { if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0); }
            catch (RuntimeException failure) { name = ""; }
            try { Transcriber transcriber = Transcriber.get(this.getContext()); transcriber.installModel(uri, name); call.resolve(transcriber.state()); }
            catch (java.io.IOException failure) { call.reject(failure.getMessage()); }
        });
    }    @PluginMethod public void cancelChapterMetadata(PluginCall call) { String request = call.getString("requestId", ""); this.handler.post(() -> { if (request.equals(this.requestId)) this.cancel(); call.resolve(); }); }
    @Override protected void handleOnDestroy() { this.handler.post(this::cancel); this.worker.shutdownNow(); this.preferences.shutdownNow(); super.handleOnDestroy(); }
}

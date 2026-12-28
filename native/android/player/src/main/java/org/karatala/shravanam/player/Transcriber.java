package org.karatala.shravanam.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.PowerManager;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Local transcription with whisper.cpp. The person chooses a ggml model file once; the app keeps a private copy. One job runs at a time in
 * this process; the interface saves the finished WebVTT text as a transcript of the recording and then calls finish.
 */
final class Transcriber {
    static final long MAX_MODEL_BYTES = 4L * 1024 * 1024 * 1024;
    private static final String STORE = "shravanam-transcription";
    private static final String INTERRUPTED = "Transcription was interrupted. Start it again when ready. / Расшифровка была прервана. Запустите её снова, когда будете готовы.";
    private static Transcriber instance;
    private final Context context;
    private final SharedPreferences preferences;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Job job;

    private static final class Job {
        final int id;
        final String mediaId;
        final String language;
        String phase;
        int percent;
        String error = "";
        String recordId = "";
        String transcript = "";
        volatile boolean cancelled;
        volatile long handle;
        Job(int id, String mediaId, String language, String phase) { this.id = id; this.mediaId = mediaId; this.language = language; this.phase = phase; }
        boolean active() { return this.phase.equals("preparing") || this.phase.equals("transcribing"); }
    }

    static synchronized Transcriber get(Context context) {
        if (instance == null) instance = new Transcriber(context.getApplicationContext() == null ? context : context.getApplicationContext());
        return instance;
    }
    private Transcriber(Context context) {
        this.context = context;
        this.preferences = context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
        try {
            JSONObject saved = new JSONObject(this.preferences.getString("job", "{}"));
            if (saved.has("id") && saved.getString("mediaId").matches("[a-z][a-z0-9_-]{0,95}")) {
                Job restored = new Job(saved.getInt("id"), saved.getString("mediaId"), this.language(), saved.getString("phase"));
                restored.recordId = saved.optString("recordId", "");
                // The process stopped during the job, or before the interface saved its text.
                if (!restored.phase.equals("complete") && !restored.phase.equals("cancelled") && !restored.phase.equals("failed")) { restored.phase = "interrupted"; restored.error = INTERRUPTED; }
                else restored.error = saved.optString("error", "");
                this.job = restored;
            }
        } catch (Exception failure) { this.job = null; }
    }

    File model() { return new File(this.context.getNoBackupFilesDir(), "whisper/model.bin"); }
    String language() { String value = this.preferences.getString("language", "auto"); return value.matches("auto|[a-z]{2,3}") ? value : "auto"; }

    synchronized JSObject state() {
        JSObject config = new JSObject().put("executable", "").put("model", "").put("ffmpeg", "").put("language", this.language());
        JSObject result = new JSObject().put("config", config);
        File model = this.model();
        result.put("model", model.isFile() ? new JSObject().put("name", this.preferences.getString("modelName", "model.bin")).put("bytes", model.length()) : JSONObject.NULL);
        JSObject download = this.downloads().state();
        result.put("download", download == null ? JSONObject.NULL : download);
        if (this.job == null) return result.put("job", JSONObject.NULL);
        JSObject job = new JSObject().put("id", this.job.id).put("mediaId", this.job.mediaId).put("phase", this.job.phase).put("percent", this.job.percent).put("error", this.job.error);
        if (!this.job.recordId.isEmpty()) job.put("recordId", this.job.recordId);
        if (this.job.phase.equals("saving")) job.put("transcript", this.job.transcript).put("language", this.job.language);
        return result.put("job", job);
    }
    private void persist() {
        try {
            JSONObject saved = this.job == null ? new JSONObject() : new JSONObject().put("id", this.job.id).put("mediaId", this.job.mediaId).put("phase", this.job.phase).put("error", this.job.error).put("recordId", this.job.recordId);
            this.preferences.edit().putString("job", saved.toString()).apply();
        } catch (Exception failure) { PlaybackDiagnostics.record("transcription.state.failed", "Cannot save the transcription state", failure); }
    }
    synchronized boolean busy() { return this.job != null && (this.job.active() || this.job.phase.equals("saving")); }

    synchronized void configure(String language) throws IOException {
        if (language == null || !language.matches("auto|[a-z]{2,3}")) throw new IOException("Use a language code such as ru, en or auto. / Укажите код языка, например ru, en или auto.");
        if (this.busy()) throw new IOException("Wait for transcription to finish or cancel it before changing settings. / Дождитесь завершения распознавания либо отмените его перед изменением настроек.");
        this.preferences.edit().putString("language", language).apply();
    }

    /** Copies a model that the person chose into private storage. Runs on a worker thread of the caller. */
    void installModel(Uri uri, String name) throws IOException {
        synchronized (this) { if (this.busy()) throw new IOException("Wait for transcription to finish or cancel it before changing the model. / Дождитесь завершения распознавания либо отмените его перед сменой модели."); }
        File target = this.model(), partial = new File(target.getPath() + ".part");
        File folder = target.getParentFile();
        if (folder == null || (!folder.isDirectory() && !folder.mkdirs())) throw new IOException("Cannot save the model. Check free space and retry. / Не удалось сохранить модель. Проверьте свободное место и повторите.");
        long bytes = 0;
        try (InputStream input = this.context.getContentResolver().openInputStream(uri); FileOutputStream output = new FileOutputStream(partial)) {
            if (input == null) throw new IOException("Cannot read the selected file. Choose it again. / Не удалось прочитать выбранный файл. Выберите его снова.");
            byte[] buffer = new byte[1 << 16];
            int count;
            boolean first = true;
            while ((count = input.read(buffer)) != -1) {
                if (first) {
                    // whisper.cpp models start with the number 0x67676d6c ("ggml") in little-endian byte order.
                    if (count < 4 || buffer[0] != 0x6c || buffer[1] != 0x6d || buffer[2] != 0x67 || buffer[3] != 0x67) throw new IOException("This is not a whisper.cpp model. Choose a ggml model file such as ggml-base.bin. / Это не модель whisper.cpp. Выберите файл модели ggml, например ggml-base.bin.");
                    first = false;
                }
                bytes += count;
                if (bytes > MAX_MODEL_BYTES) throw new IOException("Choose a model below 4 GB, for example ggml-base.bin. / Выберите модель меньше 4 ГБ, например ggml-base.bin.");
                if (folder.getUsableSpace() < count + 64L * 1024 * 1024) throw new IOException("Not enough free space for the model. Free some space and retry. / Недостаточно места для модели. Освободите место и повторите.");
                output.write(buffer, 0, count);
            }
            if (first) throw new IOException("The selected file is empty. Choose a ggml model file such as ggml-base.bin. / Выбранный файл пуст. Выберите файл модели ggml, например ggml-base.bin.");
            output.getFD().sync();
        } catch (IOException failure) { if (!partial.delete()) partial.deleteOnExit(); throw failure; }
        synchronized (this) {
            if (this.busy()) { if (!partial.delete()) partial.deleteOnExit(); throw new IOException("Wait for transcription to finish or cancel it before changing the model. / Дождитесь завершения распознавания либо отмените его перед сменой модели."); }
            if (!partial.renameTo(target)) { if (!partial.delete()) partial.deleteOnExit(); throw new IOException("Cannot save the model. Check free space and retry. / Не удалось сохранить модель. Проверьте свободное место и повторите."); }
            String label = name == null ? "" : name.replaceAll("[\\p{Cntrl}/\\\\]", "").trim();
            this.preferences.edit().putString("modelName", label.isEmpty() ? "model.bin" : label.substring(0, Math.min(120, label.length()))).apply();
        }
    }

    ModelDownloader downloads() { return ModelDownloader.get(this, this.model().getParentFile()); }
    Context context() { return this.context; }

    /** A downloaded model with a checked SHA-256 replaces the current model. */
    synchronized void adoptModel(File verified, String name) throws IOException {
        if (this.busy()) throw new IOException("Wait for transcription to finish or cancel it before changing the model. / Дождитесь завершения распознавания либо отмените его перед сменой модели.");
        File target = this.model();
        if (target.exists() && !target.delete()) throw new IOException("Cannot save the model. Check free space and retry. / Не удалось сохранить модель. Проверьте свободное место и повторите.");
        if (!verified.renameTo(target)) throw new IOException("Cannot save the model. Check free space and retry. / Не удалось сохранить модель. Проверьте свободное место и повторите.");
        this.preferences.edit().putString("modelName", name).apply();
    }
    /** Removes the model when it has this name, and the unfinished download of this name. */
    synchronized void removeModel(String name) throws IOException {
        if (this.busy()) throw new IOException("Wait for transcription to finish or cancel it before changing the model. / Дождитесь завершения распознавания либо отмените его перед сменой модели.");
        this.downloads().removePart(name);
        this.downloads().removeUrlPart(name);
        File target = this.model();
        if (target.isFile() && name.equals(this.preferences.getString("modelName", "")) && !target.delete()) throw new IOException("Cannot delete the model. Retry. / Не удалось удалить модель. Повторите.");
    }

    synchronized void start(String mediaId, Uri source) throws IOException {
        if (this.busy()) throw new IOException("Another transcription is active. Wait or cancel it first. / Другая расшифровка ещё выполняется. Дождитесь её завершения или отмените.");
        if (!this.model().isFile()) throw new IOException("Choose a whisper.cpp model file first, for example ggml-base.bin. / Сначала выберите файл модели whisper.cpp, например ggml-base.bin.");
        Job current = new Job(this.job == null ? 1 : this.job.id + 1, mediaId, this.language(), "preparing");
        this.job = current;
        this.persist();
        this.worker.execute(() -> this.run(current, source));
    }

    synchronized void cancel() {
        if (this.job == null || !this.job.active()) return;
        this.job.cancelled = true;
        if (this.job.handle != 0) WhisperNative.cancel(this.job.handle);
    }

    /** The interface saved the transcript as the record recordId. */
    synchronized void finish(int id, String recordId) {
        if (this.job == null || this.job.id != id || !this.job.phase.equals("saving")) return;
        this.job.phase = "complete"; this.job.percent = 100; this.job.recordId = recordId; this.job.transcript = "";
        this.persist();
    }
    synchronized void fail(int id, String error) {
        if (this.job == null || this.job.id != id || !this.job.phase.equals("saving")) return;
        this.job.phase = "failed"; this.job.error = error; this.job.transcript = "";
        this.persist();
    }

    private synchronized void phase(Job current, String phase) { if (this.job == current) { current.phase = phase; this.persist(); } }
    private synchronized void progress(Job current, int percent) { if (this.job == current) current.percent = Math.max(current.percent, Math.min(99, percent)); }

    private void run(Job current, Uri source) {
        PowerManager power = (PowerManager) this.context.getSystemService(Context.POWER_SERVICE);
        PowerManager.WakeLock lock = power == null ? null : power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "shravanam:transcription");
        long handle = 0;
        try {
            if (lock != null) lock.acquire(TranscriptionAudio.MAX_SECONDS * 2000);
            if (!WhisperNative.available()) throw new IOException("Transcription is not available on this processor type. / Расшифровка недоступна на этом типе процессора.");
            handle = WhisperNative.open(this.model().getPath());
            if (handle == 0) throw new IOException("Cannot load the model. Choose a whisper.cpp ggml model file such as ggml-base.bin again. / Не удалось загрузить модель. Выберите файл модели whisper.cpp, например ggml-base.bin, снова.");
            synchronized (this) { current.handle = handle; if (current.cancelled) WhisperNative.cancel(handle); }
            this.phase(current, "transcribing");
            TranscriptionCues cues = new TranscriptionCues();
            long[] duration = { 0 };
            long opened = handle;
            TranscriptionAudio.decode(this.context, source, () -> current.cancelled, (samples, count, offsetMs) -> {
                long partMs = count * 1000L / TranscriptionAudio.RATE;
                byte[] lines = WhisperNative.transcribe(opened, samples, count, current.language, percent -> {
                    long total = duration[0] / 1000;
                    this.progress(current, total > 0 ? (int) ((offsetMs + partMs * percent / 100) * 100 / total) : percent);
                });
                if (current.cancelled) throw new CancellationException();
                if (lines == null) throw new IOException("whisper.cpp could not recognize this part. Check the model and the language, then retry. / whisper.cpp не смог распознать эту часть. Проверьте модель и язык, затем повторите.");
                cues.add(lines, offsetMs);
            }, (timeUs, durationUs) -> duration[0] = durationUs);
            if (current.cancelled) throw new CancellationException();
            if (cues.empty()) throw new IOException("No speech text was produced. Check the language and model, then retry. / Текст речи не получен. Проверьте язык и модель, затем повторите.");
            synchronized (this) { if (this.job == current) { current.transcript = cues.text(); current.phase = "saving"; this.persist(); } }
        } catch (CancellationException failure) {
            synchronized (this) { if (this.job == current) { current.phase = "cancelled"; current.error = ""; this.persist(); } }
        } catch (Exception | OutOfMemoryError failure) {
            PlaybackDiagnostics.record("transcription.failed", "Local transcription", failure);
            String message = failure instanceof OutOfMemoryError ? "Not enough memory for this model. Choose a smaller model such as ggml-tiny.bin or ggml-base.bin. / Недостаточно памяти для этой модели. Выберите модель меньше, например ggml-tiny.bin или ggml-base.bin." : failure.getMessage() != null && failure.getMessage().contains(" / ") ? failure.getMessage() : "Cannot transcribe this file. Check that it plays on this device and that the model is whisper.cpp ggml. / Не удалось расшифровать файл. Проверьте, что он воспроизводится на этом устройстве и что модель - ggml для whisper.cpp.";
            synchronized (this) { if (this.job == current) { current.phase = current.cancelled ? "cancelled" : "failed"; current.error = current.cancelled ? "" : message; this.persist(); } }
        } finally {
            synchronized (this) { current.handle = 0; }
            if (handle != 0) WhisperNative.close(handle);
            if (lock != null && lock.isHeld()) lock.release();
        }
    }
}

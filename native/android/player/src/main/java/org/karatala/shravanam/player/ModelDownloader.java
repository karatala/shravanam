package org.karatala.shravanam.player;

import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import okhttp3.Response;
import org.json.JSONObject;

/**
 * Downloads one whisper.cpp model of the shared catalog (src/model-catalog.ts) only on an explicit press. The interface gives the file name, size and
 * SHA-256; the address is fixed here. `whisper/<file>.part` keeps the received bytes, so the next Download continues it with a range request. The file
 * becomes the model of `Transcriber` only after its size and SHA-256 match. Audio never leaves the device.
 * A model of a link of the person (startUrl, rules in `ModelLink`) uses the same state with `custom`: `<file>.part.json` keeps the address and facts, so
 * only the same file continues; the SHA-256 is checked when the server gave it, and a trial load of whisper.cpp follows. It replaces the one model of the
 * phone only after all checks; until then the earlier model stays.
 * The download runs under `ModelDownloadService` (a foreground notification with progress and Cancel), because Android cuts the network of an app in the
 * background a few seconds after the screen locks. A broken connection is tried again after 5, 10 and 20 seconds from the kept part (`retryDelay`, the
 * same steps as queued downloads); only then the state is failed and the person continues with a press.
 */
final class ModelDownloader {
    private static final String SOURCE = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";
    private static final long RESERVE = 256L * 1024 * 1024;
    static final String SPACE = "Not enough free space for this model. Free some space or choose a smaller model. / Недостаточно места для этой модели. Освободите место или выберите модель меньше.";
    static final String NETWORK = "The connection broke while the model downloaded. Press Continue: the downloaded part is kept. / Связь оборвалась во время загрузки модели. Нажмите «Продолжить»: скачанная часть сохранится.";
    /** Waits before the automatic attempts after a broken connection (milliseconds). */
    static final long[] RETRY_DELAYS = { 5000, 10000, 20000 };
    static final String CHECKSUM = "The downloaded model is damaged. Press Download to get it again. / Скачанная модель повреждена. Нажмите «Скачать», чтобы получить её заново.";
    private static ModelDownloader instance;
    private final Transcriber transcriber;
    private final File folder;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private String file = "", phase = "", error = "";
    private boolean custom;
    /** Errors of a file that is not a usable model: its part is removed, because the next Download would fail the same way. */
    private static final Set<String> FILE_ERRORS = new HashSet<>(Arrays.asList(ModelLink.FORMAT, ModelLink.GGUF, ModelLink.ARCHIVE, ModelLink.HTML, ModelLink.LARGE, ModelLink.CHANGED, ModelLink.TRIAL, CHECKSUM));
    private long received, total, retryAt;
    private volatile boolean cancelled;

    static synchronized ModelDownloader get(Transcriber transcriber, File folder) {
        if (instance == null) instance = new ModelDownloader(transcriber, folder);
        return instance;
    }
    private ModelDownloader(Transcriber transcriber, File folder) { this.transcriber = transcriber; this.folder = folder; }

    synchronized JSObject state() {
        if (this.file.isEmpty()) return null;
        return new JSObject().put("file", this.file).put("received", this.received).put("total", this.total).put("phase", this.phase).put("error", this.error).put("custom", this.custom).put("retryAt", this.retryAt);
    }
    synchronized boolean running() { return this.phase.equals("downloading") || this.phase.equals("verifying") || this.phase.equals("retrying"); }
    /** The part of the file that arrived, 0 to 100, or -1 when the size is not known. */
    synchronized int percent() { return this.total > 0 ? (int) Math.min(100, this.received * 100 / this.total) : -1; }
    /** The wait before the next automatic attempt, or -1: only a broken connection is tried again, and only RETRY_DELAYS.length times. */
    static long retryDelay(int attempt, String message) { return NETWORK.equals(message) && attempt >= 0 && attempt < RETRY_DELAYS.length ? RETRY_DELAYS[attempt] : -1; }
    /** Waits for the next attempt; false when the person cancelled meanwhile. */
    private boolean pause(long delay, String message) throws InterruptedException {
        synchronized (this) { this.phase = "retrying"; this.error = message; this.retryAt = System.currentTimeMillis() + delay; }
        while (System.currentTimeMillis() < this.retryAt) { if (this.cancelled) return false; Thread.sleep(250); }
        synchronized (this) { this.phase = "downloading"; this.error = ""; this.retryAt = 0; }
        return !this.cancelled;
    }

    void start(String name, long bytes, String sha256) throws IOException {
        if (name == null || !name.matches("ggml-[a-z0-9.-]+(-q[0-9]_[0-9])?\\.bin") || bytes <= 0 || bytes > Transcriber.MAX_MODEL_BYTES || sha256 == null || !sha256.matches("[a-f0-9]{64}")) throw new IOException("Choose a model from the list. / Выберите модель из списка.");
        synchronized (this) {
            if (this.running()) throw new IOException("Wait for the model download or cancel it first. / Дождитесь загрузки модели или сначала отмените её.");
            this.file = name; this.total = bytes; this.received = 0; this.phase = "downloading"; this.error = ""; this.cancelled = false; this.custom = false; this.retryAt = 0;
        }
        this.worker.execute(() -> { for (int attempt = 0; this.run(name, bytes, sha256, attempt); attempt++) { /* run waits before each new attempt */ } });
        ModelDownloadService.start(this.transcriber.context());
    }
    void cancel() { this.cancelled = true; }

    /** Starts the download of a model of a link: the interface gives the direct https address and the file name that `src/model-url.ts` made. */
    void startUrl(String address, String name) throws IOException {
        if (name == null || name.isEmpty() || !name.equals(ModelLink.safeFile(name))) throw new IOException(ModelLink.ADDRESS);
        ModelLink.check(address, false);
        synchronized (this) {
            if (this.running()) throw new IOException("Wait for the model download or cancel it first. / Дождитесь загрузки модели или сначала отмените её.");
            this.file = name; this.total = 0; this.received = 0; this.phase = "downloading"; this.error = ""; this.cancelled = false; this.custom = true; this.retryAt = 0;
        }
        this.worker.execute(() -> { for (int attempt = 0; this.runUrl(address, name, attempt); attempt++) { /* runUrl waits before each new attempt */ } });
        ModelDownloadService.start(this.transcriber.context());
    }
    /** Removes the unfinished part of a model of a link. */
    synchronized void removeUrlPart(String name) {
        if (name == null || !name.equals(ModelLink.safeFile(name))) return;
        if (name.equals(this.file) && this.running()) this.cancelled = true;
        for (File item : new File[] { new File(this.folder, name + ".part"), new File(this.folder, name + ".part.json") }) if (item.exists() && !item.delete()) item.deleteOnExit();
        if (name.equals(this.file) && !this.running()) this.file = "";
    }

    /** One attempt; true when a broken connection waits for the next attempt. */
    private boolean runUrl(String address, String name, int attempt) {
        File part = new File(this.folder, name + ".part"), facts = new File(this.folder, name + ".part.json");
        try {
            if (!this.folder.isDirectory() && !this.folder.mkdirs()) throw new IOException(NETWORK);
            ModelLink.Facts probe = ModelLink.probe(address);
            synchronized (this) { this.total = Math.max(0, probe.bytes); }
            long have = 0;
            try {
                JSONObject saved = new JSONObject(new String(java.nio.file.Files.readAllBytes(facts.toPath()), java.nio.charset.StandardCharsets.UTF_8));
                if (saved.optString("url").equals(address) && saved.optLong("bytes", -2) == probe.bytes && saved.optString("sha256").equals(probe.sha256) && part.isFile()) have = part.length();
            } catch (Exception failure) { have = 0; }
            if (have == 0 && part.exists() && !part.delete()) throw new IOException(NETWORK);
            if (probe.bytes > 0 && have > probe.bytes) { if (!part.delete()) throw new IOException(NETWORK); have = 0; }
            if (this.folder.getUsableSpace() < (probe.bytes > 0 ? probe.bytes - have : 0) + RESERVE) throw new IOException(SPACE);
            java.nio.file.Files.write(facts.toPath(), new JSONObject().put("url", address).put("bytes", probe.bytes).put("sha256", probe.sha256).toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[1 << 16];
            if (have > 0) try (InputStream input = new FileInputStream(part)) { long left = have; int count; while (left > 0 && (count = input.read(buffer, 0, (int) Math.min(buffer.length, left))) != -1) { digest.update(buffer, 0, count); left -= count; } }
            this.progress(have);
            if (probe.bytes < 0 || have < probe.bytes) {
                try (Response response = ModelLink.open(address, have > 0 ? "bytes=" + have + "-" : null, new ModelLink.Facts())) {
                    String range = response.header("Content-Range");
                    boolean continues = response.code() == 206 && range != null && range.startsWith("bytes " + have + "-");
                    if (!continues && response.code() != 200) throw new IOException(NETWORK);
                    String total = range == null ? "" : range.replaceAll("^.*/", "");
                    if (probe.bytes > 0 && total.matches("[0-9]+") && Long.parseLong(total) != probe.bytes) throw new IOException(ModelLink.CHANGED);
                    if (!continues && have > 0) { have = 0; digest.reset(); this.progress(0); }
                    byte[] head = new byte[64];
                    try (InputStream input = response.body().byteStream(); FileOutputStream output = new FileOutputStream(part, continues)) {
                        int count;
                        while ((count = input.read(buffer)) != -1) {
                            if (this.cancelled) throw new InterruptedException();
                            if (have < head.length) {
                                int copy = (int) Math.min(count, head.length - have);
                                System.arraycopy(buffer, 0, head, (int) have, copy);
                                if (have + copy >= 4) { String problem = ModelLink.signature(head, (int) (have + copy)); if (problem != null) throw new IOException(problem); }
                            }
                            have += count;
                            if (have > Transcriber.MAX_MODEL_BYTES) throw new IOException(ModelLink.LARGE);
                            if (probe.bytes > 0 && have > probe.bytes) throw new IOException(ModelLink.CHANGED);
                            digest.update(buffer, 0, count);
                            output.write(buffer, 0, count);
                            this.progress(have);
                        }
                        output.getFD().sync();
                    }
                }
                if (probe.bytes > 0 && have != probe.bytes) throw new IOException(NETWORK);
                if (have < 4) throw new IOException(ModelLink.FORMAT);
            }
            this.finish("verifying", "");
            synchronized (this) { this.total = have; }
            StringBuilder hex = new StringBuilder();
            for (byte value : digest.digest()) hex.append(String.format("%02x", value));
            if (!probe.sha256.isEmpty() && !hex.toString().equals(probe.sha256)) throw new IOException(CHECKSUM);
            if (WhisperNative.available()) {
                long handle;
                try { handle = WhisperNative.open(part.getPath()); } catch (OutOfMemoryError failure) { throw new IOException("Not enough memory for this model. Choose a smaller model such as ggml-base.bin. / Недостаточно памяти для этой модели. Выберите модель меньше, например ggml-base.bin."); }
                if (handle == 0) throw new IOException(ModelLink.TRIAL);
                WhisperNative.close(handle);
            }
            this.transcriber.adoptModel(part, name);
            if (facts.exists() && !facts.delete()) facts.deleteOnExit();
            this.finish("complete", "");
        } catch (InterruptedException failure) {
            this.finish("cancelled", "");
        } catch (Exception failure) {
            if (this.cancelled) { this.finish("cancelled", ""); return false; }
            PlaybackDiagnostics.record("transcription.model.failed", "Model download by link", failure);
            String message = failure.getMessage();
            boolean known = message != null && message.contains(" / ");
            if (known && (FILE_ERRORS.contains(message) || message.startsWith("Not enough memory"))) for (File item : new File[] { part, facts }) if (item.exists() && !item.delete()) item.deleteOnExit();
            return this.failed(attempt, known ? message : NETWORK);
        }
        return false;
    }
    /** After a failed attempt: waits and asks for the next one, or shows the failure. */
    private boolean failed(int attempt, String message) {
        long delay = retryDelay(attempt, message);
        try { if (delay >= 0) { if (this.pause(delay, message)) return true; this.finish("cancelled", ""); return false; } }
        catch (InterruptedException stop) { this.finish("cancelled", ""); Thread.currentThread().interrupt(); return false; }
        this.finish("failed", message);
        return false;
    }
    /** Removes the unfinished part of a model; the installed model is removed by Transcriber. */
    synchronized void removePart(String name) {
        if (name == null || !name.matches("ggml-[a-z0-9.-]+(-q[0-9]_[0-9])?\\.bin")) return;
        if (name.equals(this.file) && this.running()) this.cancelled = true;
        File part = new File(this.folder, name + ".part");
        if (part.exists() && !part.delete()) part.deleteOnExit();
        if (name.equals(this.file) && !this.running()) this.file = "";
    }

    private synchronized void progress(long bytes) { this.received = bytes; }
    private synchronized void finish(String nextPhase, String message) { this.phase = nextPhase; this.error = message; this.retryAt = 0; }

    /** One attempt; true when a broken connection waits for the next attempt. */
    private boolean run(String name, long bytes, String sha256, int attempt) {
        File part = new File(this.folder, name + ".part");
        try {
            if (!this.folder.isDirectory() && !this.folder.mkdirs()) throw new IOException(NETWORK);
            long have = part.isFile() ? part.length() : 0;
            if (have > bytes) { if (!part.delete()) throw new IOException(NETWORK); have = 0; }
            if (this.folder.getUsableSpace() < bytes - have + RESERVE) throw new IOException(SPACE);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[1 << 16];
            if (have > 0) try (InputStream input = new FileInputStream(part)) { long left = have; int count; while (left > 0 && (count = input.read(buffer, 0, (int) Math.min(buffer.length, left))) != -1) { digest.update(buffer, 0, count); left -= count; } }
            this.progress(have);
            if (have < bytes) {
                HttpURLConnection connection = (HttpURLConnection) new URL(SOURCE + name).openConnection();
                connection.setConnectTimeout(20000); connection.setReadTimeout(30000); connection.setInstanceFollowRedirects(true);
                if (have > 0) connection.setRequestProperty("Range", "bytes=" + have + "-");
                try {
                    int status = connection.getResponseCode();
                    if (!connection.getURL().getProtocol().equals("https")) throw new IOException(NETWORK);
                    String range = connection.getHeaderField("Content-Range");
                    boolean continues = status == 206 && range != null && range.startsWith("bytes " + have + "-");
                    if (!continues && status != 200) throw new IOException(NETWORK);
                    // A server that ignores the range sends the whole file again: start the part from zero.
                    if (!continues && have > 0) { have = 0; digest.reset(); this.progress(0); }
                    try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(part, continues)) {
                        int count;
                        while ((count = input.read(buffer)) != -1) {
                            if (this.cancelled) throw new InterruptedException();
                            have += count;
                            if (have > bytes) throw new IOException(CHECKSUM);
                            digest.update(buffer, 0, count);
                            output.write(buffer, 0, count);
                            this.progress(have);
                        }
                        output.getFD().sync();
                    }
                } finally { connection.disconnect(); }
                if (have != bytes) throw new IOException(NETWORK);
            }
            this.finish("verifying", "");
            StringBuilder hex = new StringBuilder();
            for (byte value : digest.digest()) hex.append(String.format("%02x", value));
            if (!hex.toString().equals(sha256)) { if (!part.delete()) part.deleteOnExit(); throw new IOException(CHECKSUM); }
            this.transcriber.adoptModel(part, name);
            this.finish("complete", "");
        } catch (InterruptedException failure) {
            this.finish("cancelled", "");
        } catch (Exception failure) {
            if (this.cancelled) { this.finish("cancelled", ""); return false; }
            PlaybackDiagnostics.record("transcription.model.failed", "Model download", failure);
            String message = failure.getMessage();
            return this.failed(attempt, message != null && message.contains(" / ") ? message : NETWORK);
        }
        return false;
    }
}

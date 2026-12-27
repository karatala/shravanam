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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Downloads one whisper.cpp model of the shared catalog (src/model-catalog.ts) only on an explicit press. The interface gives the file name, size and
 * SHA-256; the address is fixed here. `whisper/<file>.part` keeps the received bytes, so the next Download continues it with a range request. The file
 * becomes the model of `Transcriber` only after its size and SHA-256 match. Audio never leaves the device.
 */
final class ModelDownloader {
    private static final String SOURCE = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";
    private static final long RESERVE = 256L * 1024 * 1024;
    static final String SPACE = "Not enough free space for this model. Free some space or choose a smaller model. / Недостаточно места для этой модели. Освободите место или выберите модель меньше.";
    static final String NETWORK = "Cannot download the model. Check the connection and press Download again; the downloaded part is kept. / Не удалось скачать модель. Проверьте соединение и снова нажмите «Скачать»: скачанная часть сохранится.";
    static final String CHECKSUM = "The downloaded model is damaged. Press Download to get it again. / Скачанная модель повреждена. Нажмите «Скачать», чтобы получить её заново.";
    private static ModelDownloader instance;
    private final Transcriber transcriber;
    private final File folder;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private String file = "", phase = "", error = "";
    private long received, total;
    private volatile boolean cancelled;

    static synchronized ModelDownloader get(Transcriber transcriber, File folder) {
        if (instance == null) instance = new ModelDownloader(transcriber, folder);
        return instance;
    }
    private ModelDownloader(Transcriber transcriber, File folder) { this.transcriber = transcriber; this.folder = folder; }

    synchronized JSObject state() {
        if (this.file.isEmpty()) return null;
        return new JSObject().put("file", this.file).put("received", this.received).put("total", this.total).put("phase", this.phase).put("error", this.error);
    }
    private synchronized boolean running() { return this.phase.equals("downloading") || this.phase.equals("verifying"); }

    void start(String name, long bytes, String sha256) throws IOException {
        if (name == null || !name.matches("ggml-[a-z0-9.-]+(-q[0-9]_[0-9])?\\.bin") || bytes <= 0 || bytes > Transcriber.MAX_MODEL_BYTES || sha256 == null || !sha256.matches("[a-f0-9]{64}")) throw new IOException("Choose a model from the list. / Выберите модель из списка.");
        synchronized (this) {
            if (this.running()) throw new IOException("Wait for the model download or cancel it first. / Дождитесь загрузки модели или сначала отмените её.");
            this.file = name; this.total = bytes; this.received = 0; this.phase = "downloading"; this.error = ""; this.cancelled = false;
        }
        this.worker.execute(() -> this.run(name, bytes, sha256));
    }
    void cancel() { this.cancelled = true; }
    /** Removes the unfinished part of a model; the installed model is removed by Transcriber. */
    synchronized void removePart(String name) {
        if (name == null || !name.matches("ggml-[a-z0-9.-]+(-q[0-9]_[0-9])?\\.bin")) return;
        if (name.equals(this.file) && this.running()) this.cancelled = true;
        File part = new File(this.folder, name + ".part");
        if (part.exists() && !part.delete()) part.deleteOnExit();
        if (name.equals(this.file) && !this.running()) this.file = "";
    }

    private synchronized void progress(long bytes) { this.received = bytes; }
    private synchronized void finish(String nextPhase, String message) { this.phase = nextPhase; this.error = message; }

    private void run(String name, long bytes, String sha256) {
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
            if (this.cancelled) { this.finish("cancelled", ""); return; }
            PlaybackDiagnostics.record("transcription.model.failed", "Model download", failure);
            String message = failure.getMessage();
            this.finish("failed", message != null && message.contains(" / ") ? message : NETWORK);
        }
    }
}

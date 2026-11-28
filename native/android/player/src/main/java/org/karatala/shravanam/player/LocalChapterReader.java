package org.karatala.shravanam.player;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.os.CancellationSignal;
import android.util.Base64;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import org.json.JSONObject;

/** Sparse provider I/O only; parsing and all chapter policy are shared TypeScript. */
final class LocalChapterReader implements AutoCloseable {
    final CancellationSignal cancellation = new CancellationSignal();
    private volatile AssetFileDescriptor descriptor;
    private final long deadline = android.os.SystemClock.elapsedRealtime() + 15000;
    private int bytes;
    private void check() throws IOException { if (this.cancellation.isCanceled() || Thread.currentThread().isInterrupted() || android.os.SystemClock.elapsedRealtime() > this.deadline) throw new IOException("Chapter reading cancelled or timed out"); }
    JSONObject read(Context context, MediaFile file, JSONObject types) throws Exception {
        this.check();
        if (file.youtube() || !"content".equals(file.uri.getScheme())) throw new IOException("Open the local file on this device first / Сначала откройте локальный файл на устройстве");
        MediaFile before = MediaFile.read(context.getContentResolver(), file.uri, types, this.cancellation);
        if (!before.id.equals(file.id) || !before.stored().toString().equals(file.stored().toString())) throw new IOException("The file changed; reopen it / Файл изменился: откройте его снова");
        try (AssetFileDescriptor asset = context.getContentResolver().openAssetFileDescriptor(file.uri, "r", this.cancellation)) {
            if (asset == null) throw new IOException("Cannot read this provider / Не удалось прочитать файл"); this.descriptor = asset; this.check();
            try (FileInputStream input = asset.createInputStream(); FileChannel channel = input.getChannel()) {
                long start = asset.getStartOffset(), size = asset.getLength();
                try { if (size < 0) size = channel.size() - start; channel.position(start); }
                catch (IOException failure) { throw new IOException("This provider does not support seeking. Copy the file to device storage and reopen it / Провайдер не поддерживает перемотку. Скопируйте файл на устройство и откройте снова", failure); }
                if (size < 0 || size > 9007199254740991L) throw new IOException("This provider does not support seeking. Copy the file to device storage and reopen it / Провайдер не поддерживает перемотку. Скопируйте файл на устройство и откройте снова");
                channel.position(start); final long length = size;
                JSONObject result = new MediaRuntime(context).call(new JSONObject().put("type", "chapters").put("size", size), (offset, count) -> {
                    this.check(); if (offset < 0 || count < 0 || offset > length - count || (this.bytes += count) > 4 * 1024 * 1024) throw new IOException("Chapter metadata exceeds 4 MB / Метаданные глав больше 4 МБ");
                    byte[] value = new byte[count]; ByteBuffer buffer = ByteBuffer.wrap(value); channel.position(start + offset);
                    while (buffer.hasRemaining()) { this.check(); if (channel.read(buffer) < 0) throw new IOException("Incomplete chapter metadata"); }
                    return Base64.encodeToString(value, Base64.NO_WRAP);
                });
                this.check(); MediaFile after = MediaFile.read(context.getContentResolver(), file.uri, types, this.cancellation);
                if (!before.stored().toString().equals(after.stored().toString())) throw new IOException("The file changed during reading / Файл изменился во время чтения");
                return result.put("key", file.id).put("file", before.portable().opt("file"));
            }
        } finally { this.descriptor = null; }
    }
    @Override public void close() { this.cancellation.cancel(); AssetFileDescriptor current = this.descriptor; if (current != null) try { current.close(); } catch (IOException failure) { PlaybackDiagnostics.record("chapters.close.failed", "Provider cancellation", failure); } }
}

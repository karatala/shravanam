package org.karatala.shravanam.player;

import android.content.Context;
import java.io.IOException;

// Compatibility facade for trusted playback/browser actions. One durable queue owns every transfer.
final class DownloadService {
    static final class StartFailure extends IllegalStateException { StartFailure(Exception failure) { super("Android could not start the transfer", failure); } }
    static void enqueue(Context context, String url, boolean audioOnly, int quality, String retryId) throws IOException { enqueue(context, url, audioOnly, quality, retryId, false); }
    static void enqueue(Context context, String url, boolean audioOnly, int quality, String retryId, boolean automatic) throws IOException {
        try { BackgroundTransfers.get(context).enqueueDownload(url, audioOnly, quality, retryId, automatic); }
        catch (IOException failure) { throw failure; }
        catch (Exception failure) { throw new StartFailure(failure); }
    }
    static boolean busy() { return BackgroundTransfers.currentBusy(); }
    static void cancel(Context context, String id) throws IOException {
        try { BackgroundTransfers.get(context).downloadCommand(id, "cancel"); }
        catch (Exception failure) { throw new IOException("Cannot cancel the queued download", failure); }
    }
    static void pause(Context context, String id, boolean paused) throws IOException {
        try { BackgroundTransfers.get(context).downloadCommand(id, paused ? "pause" : "resume"); }
        catch (Exception failure) { throw new IOException("Cannot change the queued download", failure); }
    }
}
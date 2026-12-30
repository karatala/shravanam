package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import java.io.File;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** The interface reads the transfer queue often. This read must not wait for the library or for a subscription check. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public final class TransferQueueWaitTest {
    private static final int answerSeconds = 30;
    private Context context;
    private final ExecutorService threads = Executors.newCachedThreadPool();

    private static void remove(File file) { File[] children = file.listFiles(); if (children != null) for (File child : children) remove(child); file.delete(); }
    private static void forgetTransfers() throws Exception { Field instance = BackgroundTransfers.class.getDeclaredField("instance"); instance.setAccessible(true); instance.set(null, null); }
    private void clear() throws Exception { ProfileData.forget(); forgetTransfers(); File[] files = this.context.getNoBackupFilesDir().listFiles(); if (files != null) for (File file : files) remove(file); }
    private void openLibrary() throws Exception { byte[] library = LibraryDatabaseTest.library(2).toString().getBytes(StandardCharsets.UTF_8); ProfileData.open(this.context, path -> path.equals("library.json") ? library : null, "profile-1"); }

    @Before public void prepare() throws Exception { this.context = RuntimeEnvironment.getApplication(); this.clear(); }
    @After public void finish() throws Exception { this.clear(); this.threads.shutdownNow(); }

    @Test public void onlyAutomaticAudioWaitsForWifi() throws Exception {
        org.json.JSONObject limits = new org.json.JSONObject(), download = new org.json.JSONObject().put("type", "download"), automatic = new org.json.JSONObject().put("origin", "auto").put("request", download), manual = new org.json.JSONObject().put("origin", "manual").put("request", download);
        assertTrue(BackgroundTransfers.waitsForWifi(automatic, limits));
        assertEquals(false, BackgroundTransfers.waitsForWifi(manual, limits));
        assertEquals(false, BackgroundTransfers.waitsForWifi(automatic, limits.put("autoWifiOnly", false)));
        assertTrue(BackgroundTransfers.waitsForWifi(manual, limits.put("wifiOnly", true)));
    }

    @Test public void theQueueAnswersWhileTheLibraryIsStillOpening() throws Exception {
        CountDownLatch opened = new CountDownLatch(1);
        ProfileData.afterWrite("library", () -> { try { opened.await(); } catch (InterruptedException stopped) { Thread.currentThread().interrupt(); } });
        try {
            this.openLibrary();
            Future<Boolean> answer = this.threads.submit(() -> BackgroundTransfers.get(this.context).snapshot().getBoolean("supported"));
            assertTrue(answer.get(answerSeconds, TimeUnit.SECONDS));
        } finally { opened.countDown(); }
    }

    @Test public void theQueueAnswersDuringASubscriptionCheck() throws Exception {
        this.openLibrary();
        BackgroundTransfers transfers = BackgroundTransfers.get(this.context);
        assertEquals(0, transfers.feedCommand(new org.json.JSONObject().put("type", "state")).getJSONArray("feeds").length());
        Field owner = BackgroundTransfers.class.getDeclaredField("feeds"), rules = SourceFeedBackend.class.getDeclaredField("runtime"); owner.setAccessible(true); rules.setAccessible(true);
        Object runtime = rules.get(owner.get(transfers)); CountDownLatch busy = new CountDownLatch(1), done = new CountDownLatch(1);
        // The rules of the subscriptions hold this lock while they read the complete library.
        this.threads.submit(() -> { synchronized (runtime) { busy.countDown(); done.await(); } return null; });
        assertTrue(busy.await(answerSeconds, TimeUnit.SECONDS));
        try { assertTrue(this.threads.submit(() -> transfers.snapshot().getBoolean("supported")).get(answerSeconds, TimeUnit.SECONDS)); }
        finally { done.countDown(); }
    }
}

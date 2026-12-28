package org.karatala.shravanam.player;

import static org.junit.Assert.*;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import org.junit.Assume;
import org.junit.Test;

public final class BackgroundTransferStartTest {
    @Test public void foregroundStartsEvenWhenTheFallbackSchedulerRefuses() throws Exception {
        ArrayList<String> calls = new ArrayList<>(), reports = new ArrayList<>();
        BackgroundTransfers.startTransferWork(() -> calls.add("foreground"), () -> { calls.add("scheduled"); throw new IllegalStateException("Android job quota"); }, (route, failure) -> reports.add(route));
        assertEquals(Arrays.asList("foreground", "scheduled"), calls); assertEquals(Arrays.asList("scheduled"), reports);
    }
    @Test public void notificationNamesAPausedQueueAndWaitingJobs() throws Exception {
        org.json.JSONObject queue = new org.json.JSONObject().put("paused", true).put("jobs", new org.json.JSONArray().put(new org.json.JSONObject().put("status", "queued")));
        assertEquals("paused", BackgroundTransferService.phase(new org.json.JSONObject().put("queue", queue)));
        queue.put("paused", false);
        assertEquals("starting", BackgroundTransferService.phase(new org.json.JSONObject().put("queue", queue)));
        queue.getJSONArray("jobs").put(new org.json.JSONObject().put("status", "waiting"));
        assertEquals("waiting", BackgroundTransferService.phase(new org.json.JSONObject().put("queue", queue)));
        queue.getJSONArray("jobs").put(new org.json.JSONObject().put("status", "running"));
        assertEquals("running", BackgroundTransferService.phase(new org.json.JSONObject().put("queue", queue)));
        assertEquals("starting", BackgroundTransferService.phase(null));
    }
    @Test public void scheduledWorkRetainsAnAcceptedJobWhenForegroundStartIsBlocked() throws Exception {
        ArrayList<String> calls = new ArrayList<>(), reports = new ArrayList<>();
        BackgroundTransfers.startTransferWork(() -> { calls.add("foreground"); throw new IllegalStateException("Foreground restricted"); }, () -> calls.add("scheduled"), (route, failure) -> reports.add(route));
        assertEquals(Arrays.asList("foreground", "scheduled"), calls); assertEquals(Arrays.asList("foreground"), reports);
        reports.clear();
        try { BackgroundTransfers.startTransferWork(() -> { throw new IllegalStateException("Foreground restricted"); }, () -> { throw new IllegalStateException("Android job quota"); }, (route, failure) -> reports.add(route)); fail("Both refused start routes must report failure"); }
        catch (IllegalStateException expected) { assertEquals("Android job quota", expected.getMessage()); assertEquals(1, expected.getSuppressed().length); }
        assertEquals(Arrays.asList("foreground", "scheduled"), reports);
    }
    @Test public void privateRootAliasesAreNormalizedButChildSymlinksAreRejected() throws Exception {
        Path temporary = Files.createDirectories(Paths.get("tmp")), directory = Files.createTempDirectory(temporary, "transfer-storage-"), root = Files.createDirectory(directory.resolve("actual")); Files.write(root.resolve("media.m4a"), new byte[] {1, 2, 3});
        Path alias = directory.resolve("android-app-alias");
        try { Files.createSymbolicLink(alias, root.toAbsolutePath()); } catch (Exception unavailable) { Assume.assumeNoException(unavailable); }
        assertEquals(3, BackgroundTransfers.storedBytes(alias.toFile()));
        Path external = Files.createDirectory(directory.resolve("outside")); Files.write(external.resolve("keep"), new byte[] {4}); Files.createSymbolicLink(root.resolve("escape"), external.toAbsolutePath());
        try { BackgroundTransfers.storedBytes(alias.toFile()); fail("A child cannot escape the canonical private root"); } catch (SecurityException expected) { assertTrue(Files.exists(external.resolve("keep"))); }
    }
    @Test public void cancelledStartDoesNotScheduleAnotherRoute() throws Exception {
        int[] calls = {0};
        try { BackgroundTransfers.startTransferWork(() -> { throw new InterruptedException("Stopped"); }, () -> calls[0]++, (route, failure) -> calls[0]++); fail("Cancellation must remain authoritative"); } catch (InterruptedException expected) { assertEquals(0, calls[0]); }
    }
}

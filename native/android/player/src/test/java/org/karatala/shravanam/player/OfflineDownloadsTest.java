package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.json.JSONObject;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 28)
public final class OfflineDownloadsTest {
    private static final String URL = "https://youtu.be/dQw4w9WgXcQ";
    @Rule public final TemporaryFolder files = new TemporaryFolder();

    private File complete(OfflineDownloads store, OfflineDownloads.Job job) throws Exception {
        File media = new File(store.directory(job.id), job.audioOnly ? "media.m4a" : "media.mkv");
        Files.write(media.toPath(), new byte[] { 1, 2, 3 });
        store.finish(job.id, "ready", "", media);
        return media;
    }

    @Test public void siteRecordingsDownloadAsOneAudioCopyWithTheDesktopSourceId() throws Exception {
        File root = this.files.newFolder();
        OfflineDownloads store = new OfflineDownloads(root);
        String page = "https://audioveda.ru/audios/1762";
        assertThrows(IllegalArgumentException.class, () -> store.start(page, false, 720, null));
        OfflineDownloads.Job audio = store.start(page, true, 720, null);
        assertTrue(audio.id.matches("site-[a-f0-9]{24}-audio"));
        assertEquals(SiteMedia.id(page), audio.source.id);
        File media = new File(store.directory(audio.id), "media.mp3");
        Files.write(media.toPath(), new byte[] { 1, 2, 3 });
        store.finish(audio.id, "ready", "", media);
        OfflineDownloads.Copy copy = new OfflineDownloads(root).ready(SiteMedia.id(page), false, null);
        assertTrue(copy.site);
        assertEquals(page, copy.url);
        assertTrue(MediaFile.download(copy).site);
    }

    @Test public void sharesSourceIdentityAcrossAudioAndVideoAndRestoresReadyCopies() throws Exception {
        File root = this.files.newFolder();
        OfflineDownloads store = new OfflineDownloads(root);
        OfflineDownloads.Job audio = store.start(URL, true, 720, null);
        store.title(audio.id, "Saved title");
        store.mediaFacts(audio.id, 0, 128, 0);
        this.complete(store, audio);
        OfflineDownloads.Job video = store.start(URL, false, 1080, null);
        store.mediaFacts(video.id, 720, 128, 0);
        this.complete(store, video);
        OfflineDownloads restarted = new OfflineDownloads(root);
        String sourceId = YouTubeSource.parse(URL).id;
        assertEquals(sourceId, restarted.exact(audio.id).sourceId);
        assertEquals(sourceId, restarted.exact(video.id).sourceId);
        assertEquals(audio.id, restarted.ready(sourceId, false, null).id);
        assertEquals(video.id, restarted.ready(sourceId, true, null).id);
        assertEquals(video.id, restarted.ready(sourceId, false, video.id).id);
        assertEquals("Saved title", restarted.exact(audio.id).title);
        assertEquals(720, restarted.job(video.id).height);
        assertEquals(128, restarted.job(audio.id).audioBitrateKbps, 0.01);
        assertNull(restarted.ready("different source", false, video.id));
        assertNull(restarted.ready(sourceId, true, audio.id));
        assertEquals("ready", restarted.start(URL, true, 720, null).status);
        assertFalse(restarted.running(audio.id));
        assertFalse(restarted.snapshot().toString().contains(root.getPath()));
        String index = new String(Files.readAllBytes(new File(root, "index.json").toPath()), StandardCharsets.UTF_8);
        assertFalse(index.contains(root.getPath()));
        JSONObject visible = restarted.snapshot().getJSONArray("items").getJSONObject(0);
        assertFalse(visible.has("filename"));
        assertFalse(visible.has("uri"));
        assertEquals(YouTubeSource.parse(URL).url, visible.getString("url"));
        assertEquals(128, visible.getDouble("audioBitrateKbps"), 0.01);
        assertEquals(3, visible.getLong("bytes"));
        assertEquals("media.m4a", new JSONObject(index).getJSONArray("items").getJSONObject(0).getString("filename"));
    }

    @Test public void aNewSourceNamedAudioFileRemainsReadyAfterIndexReload() throws Exception {
        File root = this.files.newFolder("source-name");
        OfflineDownloads store = new OfflineDownloads(root);
        OfflineDownloads.Job job = store.start(URL, true, 720, null);
        File audio = new File(store.directory(job.id), "yt_" + job.source.key + ".m4a");
        Files.write(audio.toPath(), new byte[] { 1, 2, 3 });
        store.finish(job.id, "ready", "", audio);
        assertEquals(audio.getCanonicalFile(), store.exact(job.id).file);
        assertEquals(audio.getCanonicalFile(), new OfflineDownloads(root).exact(job.id).file);
    }

    @Test public void cancellationWinsAgainstLateCompletionAndRetryKeepsPartialBytes() throws Exception {
        OfflineDownloads store = new OfflineDownloads(this.files.newFolder());
        OfflineDownloads.Job job = store.start(URL, false, 720, null);
        File partial = new File(store.directory(job.id), "media.f137.mp4.part");
        Files.write(partial.toPath(), "partial".getBytes(StandardCharsets.UTF_8));
        store.requestCancel(job.id);
        this.complete(store, job);
        assertEquals("cancelled", store.job(job.id).status);
        assertNull(store.exact(job.id));
        assertFalse(store.running(job.id));
        OfflineDownloads.Job retry = store.start("", true, 720, job.id);
        assertEquals(job.id, retry.id);
        assertEquals("partial", new String(Files.readAllBytes(partial.toPath()), StandardCharsets.UTF_8));
        this.complete(store, retry);
        assertNotNull(store.exact(job.id));
    }

    @Test public void interruptedTransfersNeedExplicitRetryAndNeverBecomeOfflineReady() throws Exception {
        File root = this.files.newFolder();
        OfflineDownloads store = new OfflineDownloads(root);
        OfflineDownloads.Job job = store.start(URL, true, 720, null);
        File partial = new File(store.directory(job.id), "media.m4a.part");
        Files.write(partial.toPath(), new byte[] { 1 });
        assertThrows(IllegalStateException.class, () -> store.start(URL, false, 480, null));
        OfflineDownloads restarted = new OfflineDownloads(root);
        assertEquals("interrupted", restarted.job(job.id).status);
        assertFalse(restarted.running(job.id));
        assertNull(restarted.exact(job.id));
        assertTrue(partial.isFile());
    }

    @Test public void rejectsChangedFilesBadPathsAndDamagedIndexWithoutDiscardingMedia() throws Exception {
        File root = this.files.newFolder();
        OfflineDownloads store = new OfflineDownloads(root);
        OfflineDownloads.Job job = store.start(URL, true, 720, null);
        File media = this.complete(store, job);
        Files.write(media.toPath(), new byte[] { 1 });
        assertNull(store.exact(job.id));
        assertEquals("failed", store.snapshot().getJSONArray("items").getJSONObject(0).getString("status"));
        assertThrows(IOException.class, () -> store.directory("../outside"));
        Files.write(new File(root, "index.json").toPath(), "broken".getBytes(StandardCharsets.UTF_8));
        assertThrows(IOException.class, () -> new OfflineDownloads(root));
        assertTrue(media.isFile());
    }

    @Test public void retryKeepsDamagedCompletedBytesAsideAndUsesANewOutput() throws Exception {
        OfflineDownloads store = new OfflineDownloads(this.files.newFolder());
        OfflineDownloads.Job job = store.start(URL, true, 720, null);
        File original = this.complete(store, job);
        Files.write(original.toPath(), new byte[] { 9 });
        store.snapshot();
        OfflineDownloads.Job retry = store.start("", true, 720, job.id);
        File retained = new File(store.directory(job.id), ".rejected/media.m4a.1");
        assertTrue(retained.isFile());
        assertEquals(9, Files.readAllBytes(retained.toPath())[0]);
        assertFalse(original.exists());
        this.complete(store, retry);
        assertNotNull(store.exact(job.id));
        assertTrue(retained.isFile());
    }

    @Test public void favoritesAndAudioCacheChoiceSurviveRestart() throws Exception {
        File root = this.files.newFolder();
        OfflineDownloads store = new OfflineDownloads(root, true);
        OfflineDownloads.Job job = store.start(URL, true, 720, null);
        this.complete(store, job);
        store.favorite(job.id, true);
        store.autoAudio(false);
        OfflineDownloads restarted = new OfflineDownloads(root, true);
        assertTrue(restarted.job(job.id).favorite);
        assertTrue(restarted.snapshot().getJSONArray("items").getJSONObject(0).getBoolean("favorite"));
        assertFalse(restarted.autoAudio());
        assertEquals(0, restarted.remove(java.util.Collections.singletonList(job.id), ""));
        assertNotNull(restarted.exact(job.id));
    }

    @Test public void trashKeepsTheFileUntilItIsRestoredOrDeletedForEver() throws Exception {
        File root = this.files.newFolder(); OfflineDownloads store = new OfflineDownloads(root);
        OfflineDownloads.Job job = store.start(URL, true, 720, null); File file = this.complete(store, job); java.util.List<String> ids = java.util.Collections.singletonList(job.id);
        store.files("purge", ids, "", ""); assertTrue(file.isFile());
        store.files("trash", ids, job.id, ""); assertEquals(0, store.trashedFiles().length());
        store.files("trash", ids, "", ""); assertTrue(file.isFile()); assertNull(store.exact(job.id)); assertNull(store.ready(job.source.id, false, null)); assertEquals(0, store.readyCopies().size());
        OfflineDownloads restarted = new OfflineDownloads(root); JSONObject trashed = restarted.trashedFiles().getJSONObject(0);
        assertEquals(job.id, trashed.getString("id")); assertTrue(trashed.getLong("trashedAt") > 0); assertEquals(0, restarted.snapshot().getJSONArray("items").length()); assertEquals(1, restarted.snapshot().getJSONArray("trash").length());
        JSONObject place = restarted.deviceFiles().getJSONObject(0); assertTrue(place.getBoolean("trashed")); assertEquals("downloaded", place.getString("kind"));
        restarted.files("restore", ids, "", ""); assertNotNull(restarted.exact(job.id));
        restarted.files("trash", ids, "", ""); assertEquals("ready", restarted.start(URL, true, 720, null).status); assertNotNull(restarted.exact(job.id));
        restarted.files("trash", ids, "", ""); restarted.files("purge", ids, "", ""); assertFalse(file.exists()); assertNull(restarted.job(job.id));
        assertThrows(IllegalArgumentException.class, () -> restarted.files("delete", ids, "", ""));
    }

    @Test public void automaticAudioIsACacheUntilThePersonAsksForIt() throws Exception {
        File root = this.files.newFolder(); OfflineDownloads store = new OfflineDownloads(root); String id = "dQw4w9WgXcQ-audio"; java.util.List<String> ids = java.util.Collections.singletonList(id);
        store.cacheOnly(id); OfflineDownloads.Job job = store.start(URL, true, 720, null); File file = this.complete(store, job);
        OfflineDownloads restarted = new OfflineDownloads(root);
        assertEquals(3, restarted.cachedBytes()); assertTrue(restarted.snapshot().getJSONArray("items").getJSONObject(0).getBoolean("cached")); assertEquals("cache", restarted.deviceFiles().getJSONObject(0).getString("kind")); assertNotNull(restarted.exact(id));
        restarted.keep(id); assertEquals(0, restarted.cachedBytes()); assertEquals("downloaded", new OfflineDownloads(root).deviceFiles().getJSONObject(0).getString("kind"));
        restarted.cacheOnly(id); assertEquals(0, restarted.cachedBytes()); restarted.files("purge", ids, "", ""); assertTrue(file.isFile());
        store.files("purge", ids, id, ""); assertTrue(file.isFile()); store.files("purge", ids, "", ""); assertFalse(file.exists()); assertEquals(0, store.cachedBytes());
    }

    @Test public void removalFreesOnlySelectedOwnedFilesAndProtectsOpenedAndActiveCopies() throws Exception {
        File root = this.files.newFolder();
        OfflineDownloads store = new OfflineDownloads(root);
        OfflineDownloads.Job audio = store.start(URL, true, 720, null);
        File audioFile = this.complete(store, audio);
        OfflineDownloads.Job video = store.start(URL, false, 720, null);
        File videoFile = this.complete(store, video);
        OfflineDownloads.Job running = store.start(URL, false, 1080, null);
        File partial = new File(store.directory(running.id), "media.mp4.part");
        Files.write(partial.toPath(), new byte[] { 1, 2 });
        assertEquals(0, store.remove(java.util.Arrays.asList(audio.id, running.id), audio.id));
        assertTrue(audioFile.isFile());
        assertTrue(partial.isFile());
        assertThrows(IllegalArgumentException.class, () -> store.remove(java.util.Arrays.asList(video.id, "../outside"), ""));
        assertTrue(videoFile.isFile());
        assertEquals(0, store.remove(java.util.Collections.singletonList(video.id), audio.id, YouTubeSource.parse(URL).id));
        assertEquals(1, store.remove(java.util.Collections.singletonList(video.id), audio.id));
        assertFalse(videoFile.exists());
        assertFalse(new File(root, video.id).exists());
        assertNull(store.job(video.id));
        assertNotNull(store.exact(audio.id));
        assertNull(new OfflineDownloads(root).job(video.id));
    }
}

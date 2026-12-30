package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.app.KeyguardManager;
import android.hardware.display.DisplayManager;
import android.media.AudioManager;
import android.os.CancellationSignal;
import android.os.Looper;
import android.os.PowerManager;
import android.view.KeyEvent;
import android.view.Display;
import java.time.Duration;
import java.io.File;
import java.nio.file.Files;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.robolectric.Shadows;
import androidx.annotation.OptIn;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.common.SimpleBasePlayer;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.MediaSession;
import androidx.media3.test.utils.FakePlayer;
import com.getcapacitor.JSObject;
import com.google.common.collect.ImmutableList;
import java.lang.reflect.Constructor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.FutureTask;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.LooperMode;
import org.robolectric.util.ReflectionHelpers;
import org.robolectric.shadows.ShadowSystemClock;

@OptIn(markerClass = UnstableApi.class)
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
@LooperMode(LooperMode.Mode.PAUSED)
public final class SystemControlsTest {
    private PlaybackService service;
    private FakePlayer audio;
    private Player controls;

    @Before public void setup() throws Exception {
        this.service = new PlaybackService();
        ReflectionHelpers.callInstanceMethod(this.service, "attachBaseContext", ReflectionHelpers.ClassParameter.from(Context.class, RuntimeEnvironment.getApplication()));
        String id = "a".repeat(64);
        MediaItem item = new MediaItem.Builder().setMediaId(id).setUri("content://test/book").build();
        SimpleBasePlayer.MediaItemData data = new SimpleBasePlayer.MediaItemData.Builder(id).setMediaItem(item).setDurationUs(120000000).setIsSeekable(true).build();
        this.audio = new FakePlayer(Player.STATE_READY, false, ImmutableList.of(data), 1, 0);
        // Keep real Media3 command/state behavior without an audio device, decoder, or network.
        ReflectionHelpers.setField(this.service, "player", this.audio);
        ReflectionHelpers.setField(this.service, "settings", RuntimeEnvironment.getApplication().getSharedPreferences("test.playback", Context.MODE_PRIVATE));
        ReflectionHelpers.setField(this.service, "listeningLog", RuntimeEnvironment.getApplication().getSharedPreferences("test.listening", Context.MODE_PRIVATE));
        String runtime = System.getProperty("shravanam.effectsRuntime", "src/main/res/raw/shravanam_sleep.js");
        ReflectionHelpers.setField(this.service, "recordingEffects", new RecordingEffectsProcessor(new String(Files.readAllBytes(new File(runtime).toPath()), java.nio.charset.StandardCharsets.UTF_8)));
        ReflectionHelpers.setField(this.service, "backward", 17);
        ReflectionHelpers.setField(this.service, "forward", 42);
        ReflectionHelpers.setField(this.service, "current", MediaFile.fromStored(new JSONObject().put("id", id).put("uri", "content://test/book").put("name", "Book").put("kind", "audio").put("temporary", false)));
        Constructor<?> constructor = Class.forName(PlaybackService.class.getName() + "$SessionPlayer").getDeclaredConstructor(PlaybackService.class);
        constructor.setAccessible(true);
        this.controls = (Player) constructor.newInstance(this.service);
        ReflectionHelpers.setField(this.service, "controls", this.controls);
    }

    @After public void cleanup() {
        if (this.controls != null) this.controls.release();
        if (this.service != null) {
            ((ExecutorService) ReflectionHelpers.getField(this.service, "fileWorker")).shutdownNow();
            ((ExecutorService) ReflectionHelpers.getField(this.service, "youtubeWorker")).shutdownNow();
        }
    }

    @Test public void eachWayToPlaySavesAudioExceptAHeadsetStart() throws Exception {
        // The worker stays busy, so no stream is opened.
        ((ExecutorService) ReflectionHelpers.getField(this.service, "youtubeWorker")).submit(() -> { new java.util.concurrent.CountDownLatch(1).await(); return null; });
        ReflectionHelpers.setField(this.service.queue, "savedQueue", RuntimeEnvironment.getApplication().getSharedPreferences("test.queue", Context.MODE_PRIVATE));
        String[] ids = { "dQw4w9WgXcQ", "vejUfsSFYaM", "jNQXAC9IVRw" }; org.json.JSONArray items = new org.json.JSONArray();
        for (String id : ids) items.put(new JSONObject().put("mediaId", "media-" + id.toLowerCase(java.util.Locale.ROOT)).put("url", "https://www.youtube.com/watch?v=" + id));
        this.service.command(new JSObject().put("type", "open-youtube").put("url", "https://youtu.be/" + ids[2]));
        assertEquals(ids[2], ReflectionHelpers.getField(this.service.caching, "audioSaveVideoId"));
        this.service.queue.playLibrary(new JSObject().put("mediaId", "media-1").put("url", "https://www.youtube.com/watch?v=" + ids[0]).put("playlist", new JSONObject().put("id", "list-1").put("items", items).put("idx", 0)));
        assertEquals(ids[0], ReflectionHelpers.getField(this.service.caching, "audioSaveVideoId"));
        ReflectionHelpers.callInstanceMethod(this.service.queue, "playQueuedItem", ReflectionHelpers.ClassParameter.from(int.class, 1), ReflectionHelpers.ClassParameter.from(boolean.class, false));
        assertEquals(ids[1], ReflectionHelpers.getField(this.service.caching, "audioSaveVideoId"));
        this.service.queue.playLibrary(new JSObject().put("mediaId", "media-site").put("url", "https://audioveda.ru/audio/1"));
        assertEquals("", ReflectionHelpers.getField(this.service.caching, "audioSaveVideoId"));
        assertEquals((long) ReflectionHelpers.getField(this.service, "selectionVersion"), (long) ReflectionHelpers.getField(this.service.caching, "audioSaveSiteVersion"));
        MediaFile saved = MediaFile.youtube(YouTubeSource.parse("https://youtu.be/" + ids[0]), "Saved video");
        ((java.util.Map<String, MediaFile>) ReflectionHelpers.getField(this.service, "files")).put(saved.id, saved);
        ReflectionHelpers.setField(this.service, "resuming", saved);
        ReflectionHelpers.callInstanceMethod(this.service, "openYouTube", ReflectionHelpers.ClassParameter.from(String.class, saved.uri.toString()), ReflectionHelpers.ClassParameter.from(boolean.class, false), ReflectionHelpers.ClassParameter.from(Long.class, 0L));
        assertEquals("", ReflectionHelpers.getField(this.service.caching, "audioSaveVideoId"));
        assertEquals(-1L, (long) ReflectionHelpers.getField(this.service.caching, "audioSaveSiteVersion"));
    }

    @Test public void volumeKeysWithAnActionWorkInTheApplicationAndWithTheScreenOff() throws Exception {
        android.view.KeyEvent down = new android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.KEYCODE_VOLUME_UP), up = new android.view.KeyEvent(android.view.KeyEvent.ACTION_UP, android.view.KeyEvent.KEYCODE_VOLUME_UP);
        android.view.KeyEvent repeat = new android.view.KeyEvent(0, 0, android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.KEYCODE_VOLUME_UP, 1);
        this.audio.seekTo(20000);
        ReflectionHelpers.setField(this.service, "systemInteractive", false);
        assertFalse(this.service.volumeKeys.key(down));
        assertFalse(this.service.volumeKeys.remote());
        this.service.command(new JSObject().put("type", "volume-keys").put("value", new JSONObject().put("up", "seek-forward").put("down", "volume").put("screenOff", true)));
        assertEquals("seek-forward", this.service.snapshot().getJSONObject("volumeKeys").getString("up"));
        // A short press runs the action one time; a held key goes back to the usual volume.
        assertTrue(this.service.volumeKeys.key(down));
        assertEquals(20000, this.audio.getCurrentPosition());
        assertTrue(this.service.volumeKeys.key(up));
        assertEquals(62000, this.audio.getCurrentPosition());
        assertTrue(this.service.volumeKeys.key(down));
        assertFalse(this.service.volumeKeys.key(repeat));
        assertFalse(this.service.volumeKeys.key(up));
        assertEquals(62000, this.audio.getCurrentPosition());
        // With the screen off the session takes the steps, and a held key is one press.
        assertEquals(androidx.media3.common.DeviceInfo.PLAYBACK_TYPE_REMOTE, this.controls.getDeviceInfo().playbackType);
        this.audio.seekTo(0);
        this.controls.increaseDeviceVolume(0);
        this.controls.increaseDeviceVolume(0);
        assertEquals(42000, this.audio.getCurrentPosition());
        ReflectionHelpers.setField(this.service, "systemInteractive", true);
        ((PlaybackService.SessionPlayer) this.controls).refresh();
        assertEquals(androidx.media3.common.DeviceInfo.PLAYBACK_TYPE_LOCAL, this.controls.getDeviceInfo().playbackType);
        assertThrows(IllegalArgumentException.class, () -> this.service.command(new JSObject().put("type", "volume-keys").put("value", new JSONObject().put("up", "erase"))));
    }

    @Test public void interfaceStartupPublishesLastYouTubePausedWithoutOpeningAStream() throws Exception {
        android.content.SharedPreferences settings = ReflectionHelpers.getField(this.service, "settings");
        settings.edit().clear().commit();
        MediaFile saved = MediaFile.youtube(YouTubeSource.parse("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "Last YouTube recording");
        settings.edit().putString("last-media", saved.id).putString("recent-youtube", new org.json.JSONArray().put(saved.stored()).toString()).putLong("position." + saved.id, 18250).putLong("duration." + saved.id, 120000).commit();
        ReflectionHelpers.setField(this.service, "current", null);
        this.audio.setMediaItems(ImmutableList.of());
        ReflectionHelpers.callInstanceMethod(this.service, "restoreForInterface");
        assertEquals(saved.id, this.service.snapshot().getString("currentId"));
        assertEquals(18.25, this.service.snapshot().getDouble("time"), 0.0001);
        assertEquals(120, this.service.snapshot().getDouble("duration"), 0.0001);
        assertTrue(this.service.snapshot().getBool("paused"));
        assertFalse(this.service.snapshot().getBool("loading"));
        assertFalse(this.service.snapshot().getBool("audioAuditionReady"));
        assertEquals(0, this.audio.getMediaItemCount());
        assertEquals(null, ReflectionHelpers.getField(this.service, "youtubeTask"));
        this.service.command(new JSObject().put("type", "seek").put("time", 11.5));
        assertEquals(11.5, this.service.snapshot().getDouble("time"), 0.0001);
        assertEquals(11500, SavedPlayback.position(settings, saved));
        assertEquals(null, ReflectionHelpers.getField(this.service, "youtubeTask"));
        assertTrue(this.service.library.canApplyLibraryValues());
        this.service.library.applyLibraryValues(new JSObject().put("positions", new JSONObject().put(saved.id, new JSONObject().put("position", 7.25).put("duration", 120).put("completed", false))));
        assertEquals(7.25, this.service.snapshot().getDouble("time"), 0.0001);
        assertEquals(saved.id, this.service.library.libraryFacts().getString("currentId"));
    }

    @Test public void interfaceStartupDoesNotSubstituteAnotherFileForAMissingLastSource() throws Exception {
        android.content.SharedPreferences settings = ReflectionHelpers.getField(this.service, "settings");
        settings.edit().clear().putString("last-media", "missing").commit();
        ReflectionHelpers.setField(this.service, "current", null);
        java.util.ArrayList<MediaFile> recents = ReflectionHelpers.getField(this.service, "recent");
        recents.add(MediaFile.fromStored(new JSONObject().put("id", "a".repeat(64)).put("uri", "content://test/another").put("name", "Another book").put("kind", "audio").put("temporary", false)));
        ReflectionHelpers.callInstanceMethod(this.service, "restoreForInterface");
        assertEquals(null, ReflectionHelpers.getField(this.service, "pendingRead"));
        assertEquals(null, ReflectionHelpers.getField(this.service, "resuming"));
        assertEquals(null, ReflectionHelpers.getField(this.service, "youtubeTask"));
    }

    @Test public void cassetteCorrectionChangesPitchAndKeepsListeningSpeedIndependent() throws Exception {
        String id = this.audio.getCurrentMediaItem().mediaId;
        this.service.command(new JSObject().put("type", "speed").put("value", 1.25));
        this.audio.seekTo(42000);
        this.service.command(new JSObject().put("type", "tape-rate").put("id", id).put("value", 95));
        assertEquals(0.95f, this.audio.getPlaybackParameters().pitch, 0.0001f);
        assertEquals(1.1875f, this.audio.getPlaybackParameters().speed, 0.0001f);
        assertEquals(1.25, this.service.snapshot().getDouble("speed"), 0.0001);
        assertEquals(42000, this.audio.getCurrentPosition());
        this.service.command(new JSObject().put("type", "tape-rate").put("id", "stale-selection").put("value", 100));
        assertEquals(95, this.service.snapshot().getInt("tapeRate"));
        this.service.command(new JSObject().put("type", "tape-rate").put("id", id).put("value", 100));
        assertEquals(1f, this.audio.getPlaybackParameters().pitch, 0f);
        assertEquals(1.25f, this.audio.getPlaybackParameters().speed, 0f);
    }

    @Test public void offlineYouTubeUsesTheSamePositionAndColdPlayPathWithoutResolvingStreams() throws Exception {
        Context context = RuntimeEnvironment.getApplication();
        OfflineDownloads downloads = OfflineDownloads.get(context);
        String url = "https://youtu.be/dQw4w9WgXcQ";
        OfflineDownloads.Job job = downloads.start(url, true, 720, null);
        File file = new File(downloads.directory(job.id), "media.m4a");
        Files.write(file.toPath(), new byte[] { 1, 2, 3 });
        downloads.finish(job.id, "ready", "", file);
        String sourceId = YouTubeSource.parse(url).id;
        context.getSharedPreferences("test.playback", Context.MODE_PRIVATE).edit().putLong("position." + sourceId, 38000).commit();
        this.service.openDownload(downloads.exact(job.id), false);
        ((Future<?>) ReflectionHelpers.getField(this.service, "youtubeTask")).get(5, TimeUnit.SECONDS);
        Shadows.shadowOf(Looper.getMainLooper()).idle();
        assertEquals(sourceId, this.service.currentMedia().id);
        assertEquals("file", this.audio.getCurrentMediaItem().localConfiguration.uri.getScheme());
        assertEquals(38000, this.audio.getCurrentPosition());
        assertTrue(this.service.snapshot().getBool("offline"));
        assertFalse(this.service.snapshot().toString().contains(file.getPath()));
        this.audio.setPosition(57000);
        this.controls.stop();
        assertEquals(57000, context.getSharedPreferences("test.playback", Context.MODE_PRIVATE).getLong("position." + sourceId, 0));
        this.controls.play();
        ((Future<?>) ReflectionHelpers.getField(this.service, "youtubeTask")).get(5, TimeUnit.SECONDS);
        Shadows.shadowOf(Looper.getMainLooper()).idle();
        assertEquals(sourceId, this.audio.getCurrentMediaItem().mediaId);
        assertEquals("file", this.audio.getCurrentMediaItem().localConfiguration.uri.getScheme());
        assertEquals(57000, this.audio.getCurrentPosition());
    }

    @Test public void sessionSeekKeepsTheLatestPositionAndPlayIntentWhenSwitchingToItsReadyCopy() throws Exception {
        Context context = RuntimeEnvironment.getApplication();
        OfflineDownloads downloads = OfflineDownloads.get(context);
        String url = "https://youtu.be/dQw4w9WgXcQ";
        OfflineDownloads.Job job = downloads.start(url, true, 720, null);
        File file = new File(downloads.directory(job.id), "media.m4a");
        Files.write(file.toPath(), new byte[] { 1, 2, 3 });
        downloads.finish(job.id, "ready", "", file);
        MediaFile source = MediaFile.youtube(YouTubeSource.parse(url), "Online recording");
        ReflectionHelpers.setField(this.service, "current", source);
        this.controls.release();
        MediaItem item = new MediaItem.Builder().setMediaId(source.id).setUri("https://media.invalid/audio").build();
        SimpleBasePlayer.MediaItemData data = new SimpleBasePlayer.MediaItemData.Builder(source.id).setMediaItem(item).setDurationUs(120000000).setIsSeekable(true).build();
        this.audio = new FakePlayer(Player.STATE_READY, false, ImmutableList.of(data), 1, 0);
        ReflectionHelpers.setField(this.service, "player", this.audio);
        Constructor<?> constructor = Class.forName(PlaybackService.class.getName() + "$SessionPlayer").getDeclaredConstructor(PlaybackService.class);
        constructor.setAccessible(true);
        this.controls = (Player) constructor.newInstance(this.service);
        ReflectionHelpers.setField(this.service, "controls", this.controls);
        this.audio.play();
        this.audio.setPosition(60000);
        this.service.saveProgress();
        ReflectionHelpers.callInstanceMethod(this.controls, "refresh");
        this.controls.seekTo(43000);
        assertEquals(43, this.service.snapshot().getDouble("time"), 0.0001);
        this.service.command(new JSObject().put("type", "seek").put("time", 19.5));
        this.controls.seekForward();
        assertEquals(61.5, this.service.snapshot().getDouble("time"), 0.0001);
        assertEquals(60000, SavedPlayback.position(context.getSharedPreferences("test.playback", Context.MODE_PRIVATE), source));
        assertEquals(60000, this.audio.getCurrentPosition());
        ((Future<?>) ReflectionHelpers.getField(this.service, "youtubeTask")).get(5, TimeUnit.SECONDS);
        Shadows.shadowOf(Looper.getMainLooper()).idle();
        assertTrue(this.service.snapshot().getBool("offline"));
        assertEquals(source.id, this.audio.getCurrentMediaItem().mediaId);
        assertEquals("file", this.audio.getCurrentMediaItem().localConfiguration.uri.getScheme());
        assertEquals(61500, this.audio.getCurrentPosition());
        assertTrue(this.audio.getPlayWhenReady());
    }

    @Test public void coldYouTubeResumeKeepsSeeksForTheShownSourceUntilItsAudioIsReady() throws Exception {
        Context context = RuntimeEnvironment.getApplication();
        OfflineDownloads downloads = OfflineDownloads.get(context);
        String url = "https://youtu.be/dQw4w9WgXcQ";
        OfflineDownloads.Job job = downloads.start(url, true, 720, null);
        File file = new File(downloads.directory(job.id), "media.m4a");
        Files.write(file.toPath(), new byte[] { 1, 2, 3 });
        downloads.finish(job.id, "ready", "", file);
        MediaFile saved = MediaFile.youtube(YouTubeSource.parse(url), "Last YouTube recording");
        android.content.SharedPreferences settings = ReflectionHelpers.getField(this.service, "settings");
        settings.edit().clear().putString("last-media", saved.id).putString("recent-youtube", new org.json.JSONArray().put(saved.stored()).toString()).putLong("position." + saved.id, 38000).putLong("duration." + saved.id, 120000).commit();
        ReflectionHelpers.setField(this.service, "current", null);
        this.audio.setMediaItems(ImmutableList.of());
        ReflectionHelpers.callInstanceMethod(this.service, "restoreForInterface");
        ReflectionHelpers.callInstanceMethod(this.service, "openRecent", ReflectionHelpers.ClassParameter.from(String.class, saved.id), ReflectionHelpers.ClassParameter.from(boolean.class, false), ReflectionHelpers.ClassParameter.from(Long.class, 38000L));
        assertTrue(this.service.snapshot().getBool("loading"));
        this.service.command(new JSObject().put("type", "seek").put("time", 200));
        assertEquals(120, this.service.snapshot().getDouble("time"), 0.0001);
        this.service.command(new JSObject().put("type", "seek").put("time", 61.5));
        assertEquals(61.5, this.service.snapshot().getDouble("time"), 0.0001);
        assertEquals(61500, this.controls.getCurrentPosition());
        assertEquals(38000, SavedPlayback.position(settings, saved));
        assertEquals(0, this.audio.getMediaItemCount());
        ((Future<?>) ReflectionHelpers.getField(this.service, "youtubeTask")).get(5, TimeUnit.SECONDS);
        Shadows.shadowOf(Looper.getMainLooper()).idle();
        assertEquals(saved.id, this.audio.getCurrentMediaItem().mediaId);
        assertEquals(61500, this.audio.getCurrentPosition());
        assertTrue(this.audio.getPlayWhenReady());
    }

    @Test public void systemSamplingRestartsForRingerVolumeAndLockChangesWithoutAnActivity() throws Exception {
        Context context = RuntimeEnvironment.getApplication();
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        KeyguardManager keyguard = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        Display display = ((DisplayManager) context.getSystemService(Context.DISPLAY_SERVICE)).getDisplay(Display.DEFAULT_DISPLAY);
        Shadows.shadowOf(power).setIsInteractive(false);
        Shadows.shadowOf(keyguard).setKeyguardLocked(true);
        Shadows.shadowOf(display).setState(Display.STATE_OFF);
        ReflectionHelpers.callInstanceMethod(this.service, "sampleSystemActivity", ReflectionHelpers.ClassParameter.from(boolean.class, false));
        this.audio.play();
        ServiceSleepTimer timer = new ServiceSleepTimer(context, this.audio, () -> ReflectionHelpers.callInstanceMethod(this.service, "sleepContext"));
        ReflectionHelpers.setField(this.service, "sleepTimer", timer);
        try {
            JSONObject settings = timer.snapshot().getJSONObject("settings").put("firstMinutes", 1);
            timer.command(new JSObject().put("type", "configure").put("settings", settings).put("speech", timer.snapshot().getJSONObject("speech")));
            timer.command(new JSObject().put("type", "start"));
            assertTrue(timer.snapshot().getBoolean("screenStateSupported"));
            ReflectionHelpers.callInstanceMethod(this.service, "sampleSystemActivity", ReflectionHelpers.ClassParameter.from(boolean.class, true));
            ShadowSystemClock.advanceBy(Duration.ofSeconds(1)); timer.tick();
            assertEquals(59, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            AudioManager manager = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            manager.setStreamVolume(AudioManager.STREAM_RING, manager.getStreamVolume(AudioManager.STREAM_RING) == 0 ? 1 : 0, 0);
            ReflectionHelpers.callInstanceMethod(this.service, "sampleSystemActivity", ReflectionHelpers.ClassParameter.from(boolean.class, true));
            assertEquals(60, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            ShadowSystemClock.advanceBy(Duration.ofSeconds(1)); timer.tick();
            assertEquals(59, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            Shadows.shadowOf(power).setIsInteractive(true);
            Shadows.shadowOf(display).setState(Display.STATE_ON);
            BroadcastReceiver receiver = ReflectionHelpers.getField(this.service, "screenActions");
            receiver.onReceive(context, new Intent(Intent.ACTION_SCREEN_ON));
            assertEquals(60, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            assertTrue(keyguard.isKeyguardLocked());
            for (int idx = 0; idx < 70; idx++) { ShadowSystemClock.advanceBy(Duration.ofSeconds(1)); timer.tick(); }
            assertEquals(60, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            assertEquals("lock", timer.snapshot().getString("waitingFor"));
            Shadows.shadowOf(power).setIsInteractive(false);
            Shadows.shadowOf(display).setState(Display.STATE_OFF);
            receiver.onReceive(context, new Intent(Intent.ACTION_SCREEN_OFF));
            ShadowSystemClock.advanceBy(Duration.ofSeconds(1)); timer.tick();
            assertEquals(59, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            DisplayManager.DisplayListener listener = ReflectionHelpers.getField(this.service, "displayActions");
            Shadows.shadowOf(display).setState(Display.STATE_DOZE);
            listener.onDisplayChanged(Display.DEFAULT_DISPLAY);
            assertEquals(60, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            assertTrue(this.audio.getPlayWhenReady());
        } finally { timer.close(); ReflectionHelpers.setField(this.service, "sleepTimer", null); }
    }

    @Test public void explicitPauseAndPlayRestartTheLockedDelayWithoutCountingThePause() throws Exception {
        Context context = RuntimeEnvironment.getApplication();
        Shadows.shadowOf((PowerManager) context.getSystemService(Context.POWER_SERVICE)).setIsInteractive(false);
        Shadows.shadowOf((KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE)).setKeyguardLocked(true);
        Shadows.shadowOf(((DisplayManager) context.getSystemService(Context.DISPLAY_SERVICE)).getDisplay(Display.DEFAULT_DISPLAY)).setState(Display.STATE_OFF);
        ReflectionHelpers.callInstanceMethod(this.service, "sampleSystemActivity", ReflectionHelpers.ClassParameter.from(boolean.class, false));
        this.audio.play();
        ServiceSleepTimer timer = new ServiceSleepTimer(context, this.audio, () -> ReflectionHelpers.callInstanceMethod(this.service, "sleepContext"));
        ReflectionHelpers.setField(this.service, "sleepTimer", timer);
        try {
            JSONObject settings = timer.snapshot().getJSONObject("settings").put("firstMinutes", 1);
            timer.command(new JSObject().put("type", "configure").put("settings", settings).put("speech", timer.snapshot().getJSONObject("speech")));
            timer.command(new JSObject().put("type", "start"));
            for (int idx = 0; idx < 10; idx++) { ShadowSystemClock.advanceBy(Duration.ofSeconds(1)); timer.tick(); }
            assertEquals(50, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            this.controls.pause();
            for (int idx = 0; idx < 70; idx++) { ShadowSystemClock.advanceBy(Duration.ofSeconds(1)); timer.tick(); }
            assertEquals(60, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            assertEquals("playback", timer.snapshot().getString("waitingFor"));
            this.controls.play();
            ShadowSystemClock.advanceBy(Duration.ofSeconds(1)); timer.tick();
            assertEquals(60, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            ShadowSystemClock.advanceBy(Duration.ofSeconds(1)); timer.tick();
            assertEquals(59, timer.snapshot().getDouble("remainingSeconds"), 0.01);
        } finally { timer.close(); ReflectionHelpers.setField(this.service, "sleepTimer", null); }
    }

    @Test public void headsetPreviousAndNextRewindWhileExplicitForwardUsesItsInterval() {
        this.audio.setPosition(30000);
        assertTrue(this.controls.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM));
        assertTrue(this.controls.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM));
        this.controls.seekToPrevious();
        assertEquals(13000, this.audio.getCurrentPosition());
        this.controls.seekToNextMediaItem();
        assertEquals(0, this.audio.getCurrentPosition());
        this.controls.seekBack();
        assertEquals(0, this.audio.getCurrentPosition());
        this.controls.seekForward();
        assertEquals(42000, this.audio.getCurrentPosition());
        this.controls.seekToPreviousMediaItem();
        assertEquals(25000, this.audio.getCurrentPosition());
        this.controls.seekToNext();
        assertEquals(8000, this.audio.getCurrentPosition());
        assertEquals(1, this.audio.getMediaItemCount());
        assertEquals("a".repeat(64), this.audio.getCurrentMediaItem().mediaId);
        assertEquals(17000, this.controls.getSeekBackIncrement());
        assertEquals(42000, this.controls.getSeekForwardIncrement());
    }

    @Test public void doubleHeadsetPressRewindsWithoutTogglingPlaybackAndSinglePressStillPauses() {
        this.audio.play();
        this.audio.setPosition(60000);
        this.service.mediaKey(new KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_HEADSETHOOK));
        this.service.mediaKey(new KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_HEADSETHOOK));
        Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100));
        long beforeDouble = this.audio.getCurrentPosition();
        this.service.mediaKey(new KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_HEADSETHOOK));
        assertEquals(beforeDouble - 17000, this.audio.getCurrentPosition());
        Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(400));
        assertTrue(this.audio.getPlayWhenReady());
        this.service.mediaKey(new KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_HEADSETHOOK));
        Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(350));
        assertFalse(this.audio.getPlayWhenReady());
        long beforeNext = this.audio.getCurrentPosition();
        this.service.mediaKey(new KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_NEXT));
        assertEquals(beforeNext - 17000, this.audio.getCurrentPosition());
    }

    @Test public void controllerPauseRewindScreenAndVolumeRestartTheTimerAndBookmarkSurvivesItsRestart() throws Exception {
        this.audio.play();
        this.audio.setPosition(45000);
        ServiceSleepTimer timer = new ServiceSleepTimer(RuntimeEnvironment.getApplication(), this.audio, () -> new JSObject().put("mediaId", this.audio.getCurrentMediaItem().mediaId)
            .put("time", this.audio.getCurrentPosition() / 1000.0).put("playing", this.audio.isPlaying()).put("volume", this.audio.getVolume() * 100).put("available", true).put("screenLocked", true));
        ReflectionHelpers.setField(this.service, "sleepTimer", timer);
        try {
            JSONObject settings = timer.snapshot().getJSONObject("settings").put("firstMinutes", 1);
            timer.command(new JSObject().put("type", "configure").put("settings", settings).put("speech", timer.snapshot().getJSONObject("speech")));
            timer.command(new JSObject().put("type", "start"));
            ShadowSystemClock.advanceBy(Duration.ofSeconds(1)); timer.tick();
            assertEquals(59, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            double markerTime = this.audio.getCurrentPosition() / 1000.0;
            this.controls.pause();
            assertEquals(60, timer.snapshot().getDouble("remainingSeconds"), 0.01);
            assertFalse(this.audio.getPlayWhenReady());
            this.controls.seekBack();
            org.json.JSONArray markers = timer.snapshot().getJSONArray("timeline");
            assertEquals("pause", markers.getJSONObject(markers.length() - 2).getString("kind"));
            assertEquals("rewind", markers.getJSONObject(markers.length() - 1).getString("kind"));
            assertEquals(markerTime, markers.getJSONObject(markers.length() - 1).getDouble("time"), 0);
            this.service.userActivity("bookmark");
            assertEquals(1, this.service.library.libraryFacts().getJSONArray("bookmarks").length());
            this.service.userActivity("screen");
            this.service.userActivity("volume");
            assertFalse(this.audio.getPlayWhenReady());
        } finally { timer.close(); ReflectionHelpers.setField(this.service, "sleepTimer", null); }
        ServiceSleepTimer restored = new ServiceSleepTimer(RuntimeEnvironment.getApplication(), this.audio, () -> new JSObject().put("mediaId", this.audio.getCurrentMediaItem().mediaId).put("time", 28).put("playing", false).put("volume", 100));
        try { assertEquals(1, restored.bookmarks(this.audio.getCurrentMediaItem().mediaId).length()); }
        finally { restored.close(); }
    }

    @Test public void stopCancelsPendingPlaybackWithoutLosingTheCurrentPosition() throws Exception {
        this.audio.setPosition(30000);
        this.audio.play();
        FutureTask<Void> extraction = new FutureTask<>(() -> null);
        ReflectionHelpers.setField(this.service, "youtubeTask", extraction);
        ReflectionHelpers.setField(this.service, "resolvingYouTube", true);
        ReflectionHelpers.setField(this.service, "selectionAutoplay", true);
        this.controls.stop();
        assertTrue(extraction.isCancelled());
        assertFalse(this.audio.getPlayWhenReady());
        assertTrue(this.service.snapshot().getBoolean("paused"));
        assertEquals(Player.STATE_IDLE, this.audio.getPlaybackState());
        assertEquals(30000, this.audio.getCurrentPosition());
        assertEquals(1, this.audio.getMediaItemCount());
        this.controls.play();
        assertTrue(this.audio.getPlayWhenReady());
        assertEquals(30000, this.audio.getCurrentPosition());
    }

    @Test public void oneHeadsetPlayPauseActionRestartsAnEndedItem() {
        this.audio.setPosition(120000);
        this.audio.play();
        this.audio.setPlaybackState(Player.STATE_ENDED);
        assertFalse(this.controls.getPlayWhenReady());
        // Media3 dispatches a headset toggle using the session player's playWhenReady value.
        if (this.controls.getPlayWhenReady()) this.controls.pause(); else this.controls.play();
        assertEquals(0, this.audio.getCurrentPosition());
        assertTrue(this.audio.getPlayWhenReady());
        assertFalse(this.service.paused());
    }

    @Test public void playWhileAnotherRecordingOpensDoesNotRestartThePreviousOne() throws Exception {
        this.audio.setPosition(120000);
        this.audio.play();
        this.audio.setPlaybackState(Player.STATE_ENDED);
        ReflectionHelpers.setField(this.service, "youtubeSelectionId", "b".repeat(64));
        ReflectionHelpers.setField(this.service, "resolvingYouTube", true);
        ReflectionHelpers.setField(this.service, "selectionAutoplay", true);
        ReflectionHelpers.callInstanceMethod(this.controls, "refresh");
        // The new recording opens and will play, so the button is Pause and nothing is audible.
        assertFalse(this.service.paused());
        assertEquals(Player.STATE_BUFFERING, this.controls.getPlaybackState());
        this.controls.pause();
        assertTrue(this.service.paused());
        this.controls.play();
        assertTrue((boolean) ReflectionHelpers.getField(this.service, "selectionAutoplay"));
        assertEquals(120000, this.audio.getCurrentPosition());
        assertFalse(this.audio.isPlaying());
        // The same with a paused previous recording.
        this.audio.setPlaybackState(Player.STATE_READY);
        this.audio.pause();
        this.controls.play();
        assertFalse(this.audio.getPlayWhenReady());
        assertFalse(this.service.paused());
    }

    @Test public void pauseAndHeadphoneRemovalCancelAutoplayBeforeTheFirstFileLoads() {
        this.audio.setMediaItems(ImmutableList.of());
        this.audio.stop();
        ReflectionHelpers.setField(this.service, "current", null);
        ReflectionHelpers.setField(this.service, "openingFile", true);
        ReflectionHelpers.setField(this.service, "selectionAutoplay", true);
        ReflectionHelpers.callInstanceMethod(this.controls, "refresh");
        assertTrue(this.controls.getPlayWhenReady());
        this.controls.pause();
        assertFalse((boolean) ReflectionHelpers.getField(this.service, "selectionAutoplay"));
        this.controls.play();
        assertTrue((boolean) ReflectionHelpers.getField(this.service, "selectionAutoplay"));
        BroadcastReceiver receiver = ReflectionHelpers.getField(this.service, "noisy");
        receiver.onReceive(RuntimeEnvironment.getApplication(), new Intent(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        assertFalse((boolean) ReflectionHelpers.getField(this.service, "selectionAutoplay"));
        assertTrue(this.service.paused());
        this.controls.stop();
        assertFalse((boolean) ReflectionHelpers.getField(this.service, "openingFile"));
        assertFalse(this.controls.getPlayWhenReady());
    }

    @Test public void metadataOnlyRequestsDoNotLoadOrReplaceTheActiveSource() {
        MediaFile saved = MediaFile.youtube(YouTubeSource.parse("https://youtu.be/dQw4w9WgXcQ"), "Saved video");
        android.content.SharedPreferences settings = ReflectionHelpers.getField(this.service, "settings");
        settings.edit().putString("last-media", saved.id).putString("recent-youtube", new org.json.JSONArray().put(saved.stored()).toString()).putLong("position." + saved.id, 72000).commit();
        PlaybackService preview = this.service;
        MediaSession.MediaItemsWithStartPosition result = preview.resumptionItems(false);
        assertEquals(72000, result.startPositionMs);
        assertEquals(saved.id, result.mediaItems.get(0).mediaId);
        assertTrue(result.mediaItems.get(0).localConfiguration == null);
        assertFalse((boolean) ReflectionHelpers.getField(preview, "openingFile"));
        assertFalse((boolean) ReflectionHelpers.getField(preview, "resolvingYouTube"));
        assertFalse((boolean) ReflectionHelpers.getField(preview, "resumeForeground"));
        assertTrue(ReflectionHelpers.getField(preview, "resuming") == null);
        assertEquals("a".repeat(64), this.audio.getCurrentMediaItem().mediaId);
        MediaSession.ControllerInfo controller = MediaSession.ControllerInfo.createTestOnlyControllerInfo("system.test", 1, android.os.Process.myUid() + 1, 0, 0, false, android.os.Bundle.EMPTY, true);
        preview.onGetSession(controller);
        assertFalse((boolean) ReflectionHelpers.getField(preview, "startupRestored"));
    }

    @Test public void resumptionPublishesSavedPositionWhileKeepingTheSignedStreamOutOfThePlaceholder() throws Exception {
        this.audio.setMediaItems(ImmutableList.of());
        this.audio.stop();
        ReflectionHelpers.setField(this.service, "current", null);
        MediaFile saved = MediaFile.youtube(YouTubeSource.parse("https://youtu.be/dQw4w9WgXcQ"), "Saved video");
        ReflectionHelpers.setField(this.service, "resuming", saved);
        ReflectionHelpers.setField(this.service, "resumeItem", new MediaItem.Builder().setMediaId(saved.id).setMediaMetadata(new MediaMetadata.Builder().setTitle(saved.name).build()).build());
        ReflectionHelpers.setField(this.service, "resumePosition", 45000L);
        ReflectionHelpers.setField(this.service, "resolvingYouTube", true);
        ReflectionHelpers.setField(this.service, "selectionAutoplay", true);
        ReflectionHelpers.callInstanceMethod(this.controls, "refresh");
        assertEquals(Player.STATE_BUFFERING, this.controls.getPlaybackState());
        assertEquals(45000, this.controls.getCurrentPosition());
        assertEquals(saved.id, this.controls.getCurrentMediaItem().mediaId);
        assertTrue(this.controls.getCurrentMediaItem().localConfiguration == null);
        assertFalse(this.controls.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM));
        assertEquals(0, this.audio.getMediaItemCount());
        this.controls.prepare();
        assertEquals(Player.STATE_IDLE, this.audio.getPlaybackState());
        this.controls.pause();
        assertTrue(this.service.snapshot().getBoolean("paused"));
        assertEquals(45, this.service.snapshot().getDouble("time"), 0);
        this.controls.play();
        assertTrue((boolean) ReflectionHelpers.getField(this.service, "selectionAutoplay"));
        CancellationSignal read = new CancellationSignal();
        ReflectionHelpers.setField(this.service, "pendingRead", read);
        this.controls.stop();
        assertTrue(read.isCanceled());
        assertTrue(ReflectionHelpers.getField(this.service, "resuming") == null);
        assertEquals(0, this.audio.getMediaItemCount());
        assertFalse(this.controls.getPlayWhenReady());
    }
}

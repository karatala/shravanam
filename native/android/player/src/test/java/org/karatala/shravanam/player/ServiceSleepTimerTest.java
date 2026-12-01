package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertArrayEquals;

import android.content.Context;
import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import com.getcapacitor.JSObject;
import java.time.Duration;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.LooperMode;
import org.robolectric.shadows.ShadowSystemClock;
import org.robolectric.util.ReflectionHelpers;
import org.robolectric.util.ReflectionHelpers.ClassParameter;
import org.json.JSONArray;

@OptIn(markerClass = UnstableApi.class)
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
@LooperMode(LooperMode.Mode.PAUSED)
public final class ServiceSleepTimerTest {
    @Test public void resumePositionUsesPersistedSharedSleepPolicyOnlyOnceAndKeepsExplicitSeeks() throws Exception {
        Context app = RuntimeEnvironment.getApplication();
        JSObject source = new JSObject().put("mediaId", "sleep-book").put("time", 60).put("volume", 100).put("playing", false).put("screenLocked", false);
        ServiceSleepTimer defaults = new ServiceSleepTimer(app, null, () -> source);
        JSONObject saved;
        try {
            saved = new JSONObject().put("defaultsVersion", 1).put("settings", defaults.snapshot().getJSONObject("settings").put("firstMinutes", 1)).put("speech", defaults.snapshot().getJSONObject("speech"));
        } finally { defaults.close(); }
        JSONObject marker = new JSONObject().put("mediaId", "sleep-book").put("time", 20).put("pausedAt", 60).put("resumePending", true);
        JSONObject stop = new JSONObject().put("id", "e-sleep-1").put("kind", "sleep").put("time", 60).put("from", 20).put("createdAt", System.currentTimeMillis() - 65000);
        saved.put("markers", new JSONObject().put("sleep-book", marker)).put("timelineMarkers", new JSONObject().put("sleep-book", new JSONArray().put(stop)));
        app.getSharedPreferences("shravanam.sleep", Context.MODE_PRIVATE).edit().putString("state", saved.toString()).commit();
        ServiceSleepTimer timer = new ServiceSleepTimer(app, null, () -> source);
        try {
            assertEquals(20, timer.resumePosition("sleep-book", 60), 0);
            assertEquals(60, timer.resumePosition("sleep-book", 60), 0);
            assertEquals(1, timer.snapshot().getJSONArray("timeline").length());
        } finally { timer.close(); }
        app.getSharedPreferences("shravanam.sleep", Context.MODE_PRIVATE).edit().putString("state", saved.toString()).commit();
        ServiceSleepTimer sought = new ServiceSleepTimer(app, null, () -> source);
        try {
            sought.command(new JSObject().put("type", "activity").put("kind", "seek").put("time", 60));
            assertEquals(60, sought.resumePosition("sleep-book", 60), 0);
        } finally { sought.close(); }
    }
    @Test public void customPatternRunsThroughThePackagedRhinoRendererWithoutStartingTheTimer() throws Exception {
        Context app = RuntimeEnvironment.getApplication();
        JSObject source = new JSObject().put("mediaId", "pattern-book").put("time", 12).put("volume", 100).put("playing", false).put("screenLocked", false);
        ServiceSleepTimer timer = new ServiceSleepTimer(app, null, () -> source);
        try {
            JSONObject pattern = new JSONObject().put("repeats", 3).put("steps", new org.json.JSONArray().put(new JSONObject().put("soundId", "tone").put("seconds", 0.1).put("frequency", 660).put("gapSeconds", 0.05)));
            JSONObject notifications = new JSONObject();
            for (String event : new String[]{"reset", "signal", "sleep", "countdown", "clock", "bookmark", "pause", "rewind"}) {
                JSONObject item = new JSONObject().put("sound", "reset".equals(event)).put("soundId", "brown").put("speech", false).put("text", "Test");
                if ("reset".equals(event)) item.put("pattern", pattern);
                notifications.put(event, item);
            }
            timer.command(new JSObject().put("type", "notifications").put("notifications", notifications));
            timer.command(new JSObject().put("type", "test-notification").put("event", "reset"));
            assertEquals("idle", timer.snapshot().getString("phase"));
            assertEquals("", timer.snapshot().getString("error"));
            assertEquals(true, timer.snapshot().getBoolean("notificationPatternSupported"));
            assertEquals(660, timer.snapshot().getJSONObject("settings").getJSONObject("notifications").getJSONObject("reset").getJSONObject("pattern").getJSONArray("steps").getJSONObject(0).getInt("frequency"));
        } finally { timer.close(); }
    }
    @Test public void resetNoiseHasTwoShortBurstsSeparatedBySilence() {
        assertArrayEquals(new byte[] { 1, 2, 3, 4, 0, 0, 1, 2, 3, 4 }, SleepAudio.resetSignalData(new byte[] { 1, 2, 3, 4 }, 2));
    }
    @Test public void defaultMigrationRetainsUnreadablePreferences() throws Exception {
        Context app = RuntimeEnvironment.getApplication();
        app.getSharedPreferences("shravanam.sleep", Context.MODE_PRIVATE).edit().putString("state", "damaged").commit();
        JSObject source = new JSObject().put("mediaId", JSONObject.NULL).put("time", 0).put("volume", 100).put("playing", false);
        ServiceSleepTimer timer = new ServiceSleepTimer(app, null, () -> source);
        try {
            assertEquals("damaged", app.getSharedPreferences("shravanam.sleep", Context.MODE_PRIVATE).getString("state", ""));
            assertEquals(true, timer.snapshot().getString("error").contains("Cannot read timer settings"));
        } finally { timer.close(); }
    }
    @Test public void countdownDefaultsMigrateOnceAndAutomaticVoiceUsesSharedLanguageSelection() throws Exception {
        Context app = RuntimeEnvironment.getApplication();
        JSObject source = new JSObject().put("mediaId", JSONObject.NULL).put("time", 0).put("volume", 100).put("playing", false);
        ServiceSleepTimer timer = new ServiceSleepTimer(app, null, () -> source);
        try {
            assertEquals(true, timer.snapshot().getJSONObject("settings").getBoolean("debugCountdown"));
            JSONArray voices = new JSONArray("[{\"id\":\"english\",\"name\":\"English\",\"language\":\"en-US\"},{\"id\":\"russian\",\"name\":\"Russian\",\"language\":\"ru-RU\"}]");
            assertEquals("russian", ReflectionHelpers.callInstanceMethod(timer, "chooseVoice", ClassParameter.from(JSONArray.class, voices), ClassParameter.from(String.class, "system-default"), ClassParameter.from(String.class, "ru")));
            assertEquals("english", ReflectionHelpers.callInstanceMethod(timer, "chooseVoice", ClassParameter.from(JSONArray.class, voices), ClassParameter.from(String.class, "system-default"), ClassParameter.from(String.class, "de")));
            JSONObject settings = timer.snapshot().getJSONObject("settings").put("debugCountdown", false);
            timer.command(new JSObject().put("type", "configure").put("settings", settings).put("speech", timer.snapshot().getJSONObject("speech")));
        } finally { timer.close(); }
        ServiceSleepTimer restored = new ServiceSleepTimer(app, null, () -> source);
        try { assertEquals(false, restored.snapshot().getJSONObject("settings").getBoolean("debugCountdown")); }
        finally { restored.close(); }
    }
    @Test public void serviceRunsPackagedTypeScriptWithoutAnInterfaceAndRestoresSettings() throws Exception {
        Context app = RuntimeEnvironment.getApplication();
        JSObject source = new JSObject().put("mediaId", "book").put("time", 60).put("volume", 100).put("playing", true).put("screenLocked", true);
        ServiceSleepTimer timer = new ServiceSleepTimer(app, null, () -> source);
        try {
            JSONObject settings = timer.snapshot().getJSONObject("settings").put("firstMinutes", 1);
            timer.command(new JSObject().put("type", "configure").put("settings", settings).put("speech", timer.snapshot().getJSONObject("speech")));
            timer.command(new JSObject().put("type", "start"));
            for (int idx = 0; idx < 59; idx++) {
                ShadowSystemClock.advanceBy(Duration.ofSeconds(1));
                timer.tick();
            }
            assertEquals("countdown", timer.snapshot().getString("phase"));
            assertEquals(1, timer.snapshot().getDouble("remainingSeconds"), 0.01);

            JSObject sample = new JSObject().put("mediaId", "book").put("position", 0).put("playing", true).put("now", 1000);
            assertNull(timer.history(sample));
            JSONObject record = timer.history(sample.put("position", 2).put("now", 3000));
            assertNotNull(record);
            assertEquals(2, record.getJSONObject("value").getDouble("to"), 0);
            assertNull(timer.history(null));
        } finally { timer.close(); }
        ServiceSleepTimer restored = new ServiceSleepTimer(app, null, () -> source.put("playing", false));
        try {
            assertEquals(1, restored.snapshot().getJSONObject("settings").getInt("firstMinutes"));
            assertEquals("idle", restored.snapshot().getString("phase"));
        } finally { restored.close(); }
    }
}

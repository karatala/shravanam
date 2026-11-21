package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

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

@OptIn(markerClass = UnstableApi.class)
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
@LooperMode(LooperMode.Mode.PAUSED)
public final class ServiceSleepTimerTest {
    @Test public void serviceRunsPackagedTypeScriptWithoutAnInterfaceAndRestoresSettings() throws Exception {
        Context app = RuntimeEnvironment.getApplication();
        JSObject source = new JSObject().put("mediaId", "book").put("time", 60).put("volume", 100).put("playing", true);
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

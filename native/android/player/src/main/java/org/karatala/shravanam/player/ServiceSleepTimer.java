package org.karatala.shravanam.player;

import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.media3.common.Player;
import com.getcapacitor.JSObject;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.function.Supplier;
import org.json.JSONArray;
import org.json.JSONObject;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.ScriptableObject;

final class ServiceSleepTimer {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final SharedPreferences preferences;
    private final SleepAudio audio;
    private final Supplier<JSObject> playback;
    private final Player player;
    private final ScriptableObject scope;
    private final Function dispatch;
    private final Function recordHistory;
    private final Function selectVoice;
    private final Function patternAudio;
    private JSONObject state = new JSONObject();
    private boolean updating;
    private final Runnable clock = this::tick;

    ServiceSleepTimer(android.content.Context service, Player player, Supplier<JSObject> playback) throws Exception {
        this.player = player;
        this.playback = playback;
        this.audio = new SleepAudio(service, this::chooseVoice);
        this.preferences = service.getSharedPreferences("shravanam.sleep", android.content.Context.MODE_PRIVATE);
        try (Context runtime = Context.enter(); InputStreamReader reader = new InputStreamReader(service.getResources().openRawResource(R.raw.shravanam_sleep), StandardCharsets.UTF_8)) {
            runtime.setOptimizationLevel(-1);
            runtime.setLanguageVersion(Context.VERSION_ES6);
            this.scope = runtime.initSafeStandardObjects();
            ScriptableObject.putProperty(this.scope, "globalThis", this.scope);
            runtime.evaluateReader(this.scope, reader, "sleep.js", 1, null);
            this.recordHistory = (Function) ScriptableObject.getProperty(this.scope, "shravanamHistory");
            this.selectVoice = (Function) ScriptableObject.getProperty(this.scope, "shravanamVoice");
            this.patternAudio = (Function) ScriptableObject.getProperty(this.scope, "shravanamPatternAudio");
            this.dispatch = (Function) ScriptableObject.getProperty(this.scope, "shravanamSleep");
        }
        JSONObject saved;
        boolean unreadable = false;
        try { saved = new JSONObject(this.preferences.getString("state", "{}")); }
        catch (org.json.JSONException failure) { saved = new JSONObject(); unreadable = true; }
        this.update(new JSObject().put("type", "init").put("saved", saved).put("keepSaved", unreadable));
        if (unreadable) this.audio.error = "Cannot read timer settings. Check the values and save them again. / Не удалось прочитать настройки таймера. Проверьте значения и сохраните их снова.";
    }

    boolean effectsActive() { return this.updating; }

    void tick() {
        if (this.updating) return;
        try { this.update(new JSObject().put("type", "tick")); }
        catch (Exception failure) {
            this.handler.removeCallbacks(this.clock);
            this.audio.stopSpeech();
            this.audio.stopSignal();
            this.audio.error = "Cannot run the sleep timer. Stop and start the timer again. / Не удалось запустить таймер сна. Выключите и снова включите таймер.";
            PlaybackDiagnostics.record("sleep.tick.failed", "Cannot run the timer", failure);
        }
    }

    void command(JSObject command) throws Exception {
        this.audio.error = "";
        this.update(new JSObject().put("type", "command").put("command", command));
        if ("voices".equals(command.optString("type"))) this.audio.loadVoices();
    }

    double resumePosition(String mediaId, double position) throws Exception {
        JSObject context = this.playback.get().put("mediaId", mediaId).put("time", position);
        return this.update(new JSObject().put("type", "resume").put("context", context)).optDouble("resumePosition", position);
    }

    private JSONObject update(JSObject input) throws Exception {
        boolean outer = this.updating;
        this.updating = true;
        try { return this.apply(input); } finally { this.updating = outer; }
    }

    private JSONObject apply(JSObject input) throws Exception {
        if (!input.has("context")) input.put("context", this.playback.get());
        input.put("elapsedMs", SystemClock.elapsedRealtime()).put("wallMs", System.currentTimeMillis());
        JSONObject result = new JSONObject(this.call(this.dispatch, input.toString()));
        this.state = result.getJSONObject("state");
        if (result.has("saved")) this.preferences.edit().putString("state", result.getJSONObject("saved").toString()).apply();
        this.handler.removeCallbacks(this.clock);
        if (result.getBoolean("clock")) this.handler.postDelayed(this.clock, 500);
        JSONArray effects = result.getJSONArray("effects");
        for (int idx = 0; idx < effects.length(); idx++) {
            JSONObject effect = effects.getJSONObject(idx);
            switch (effect.getString("type")) {
                case "pause": this.player.pause(); break;
                case "resume": this.player.play(); break;
                case "seek": this.player.seekTo(Math.max(0, Math.round(effect.getDouble("time") * 1000))); break;
                case "volume": this.player.setVolume((float) (effect.getDouble("value") / 100)); break;
                case "signal-start":
                    try { float volume = this.player.getVolume() * (float) effect.getDouble("gain"); if (!this.playPattern(effect, volume)) this.audio.startSignal(effect.getDouble("seconds"), volume, effect.optString("sound", "brown")); }
                    catch (Exception failure) {
                        this.update(new JSObject().put("type", "command").put("command", new JSObject().put("type", "stop")));
                        this.audio.error = "Cannot play the sleep signal. Check the audio output and start the timer again. / Не удалось проиграть сигнал таймера. Проверьте вывод звука и снова включите таймер.";
                        PlaybackDiagnostics.record("sleep.signal.failed", "Cannot mix the sleep signal", failure);
                        return result;
                    }
                    break;
                case "signal-stop":
                case "notification-stop": this.audio.stopSignal(); break;
                case "reset-signal":
                    try { if (!this.playPattern(effect, (float) effect.getDouble("gain"))) this.audio.startResetSignal(effect.getDouble("seconds"), effect.getDouble("gapSeconds"), (float) effect.getDouble("gain"), effect.optString("sound", "brown")); }
                    catch (Exception failure) { PlaybackDiagnostics.record("sleep.reset.signal.failed", "The timer reset, but its short sound could not play", failure); }
                    break;
                case "speech": this.audio.speak(effect.getString("voice"), effect.getString("text"), effect.optString("language", "")); break;
                case "notification-sound":
                    try { if (!this.playPattern(effect, (float) effect.getDouble("gain"))) this.audio.startSignal(effect.getDouble("seconds"), (float) effect.getDouble("gain"), effect.getString("sound")); }
                    catch (Exception failure) { PlaybackDiagnostics.record("notification.sound.failed", "Cannot play the notification sound", failure); }
                    break;
                case "speech-stop": this.audio.stopSpeech(); break;
            }
        }
        return result;
    }

    private String call(Function entry, String input) {
        try (Context runtime = Context.enter()) {
            runtime.setOptimizationLevel(-1);
            runtime.setLanguageVersion(Context.VERSION_ES6);
            return Context.toString(entry.call(runtime, this.scope, this.scope, new Object[]{input}));
        }
    }

    private boolean playPattern(JSONObject effect, float volume) throws Exception {
        if (!effect.has("pattern")) return false;
        this.audio.startPattern(android.util.Base64.decode(this.call(this.patternAudio, effect.toString()), android.util.Base64.DEFAULT), volume);
        return true;
    }

    private String chooseVoice(JSONArray voices, String requested, String language) {
        try {
            JSObject request = new JSObject().put("voices", voices).put("voice", requested).put("language", language).put("systemLanguage", java.util.Locale.getDefault().toLanguageTag());
            Object selected = new org.json.JSONTokener(this.call(this.selectVoice, request.toString())).nextValue();
            return selected instanceof String ? (String) selected : null;
        } catch (Exception failure) { PlaybackDiagnostics.record("speech.voice.failed", "Cannot select an installed voice", failure); return null; }
    }

    JSONObject history(JSObject sample) {
        try {
            String result = this.call(this.recordHistory, sample == null ? "null" : sample.toString());
            return result.equals("null") ? null : new JSONObject(result);
        } catch (Exception failure) {
            PlaybackDiagnostics.record("history.sample.failed", "Cannot update listening history", failure);
            return null;
        }
    }

    JSONArray bookmarks(String mediaId) {
        JSONArray result = new JSONArray();
        try {
            JSONObject saved = new JSONObject(this.preferences.getString("state", "{}"));
            JSONObject files = saved.optJSONObject("timelineMarkers");
            JSONArray timeline = files == null ? null : files.optJSONArray(mediaId);
            if (timeline != null) for (int idx = 0; idx < timeline.length(); idx++) {
                JSONObject marker = timeline.getJSONObject(idx);
                if ("bookmark".equals(marker.optString("kind"))) result.put(marker);
            }
        } catch (org.json.JSONException failure) { PlaybackDiagnostics.record("bookmark.read.failed", "Cannot read bookmarks", failure); }
        return result;
    }

    JSONObject snapshot() {
        try { this.state.put("voices", this.audio.voices).put("error", this.audio.error).put("screenStateSupported", true); }
        catch (org.json.JSONException failure) { throw new IllegalStateException(failure); }
        return this.state;
    }

    void close() { this.handler.removeCallbacks(this.clock); this.audio.close(); }
}

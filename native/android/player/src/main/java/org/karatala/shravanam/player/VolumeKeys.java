package org.karatala.shravanam.player;

import android.content.Context;
import android.media.AudioManager;
import android.os.SystemClock;
import android.view.KeyEvent;
import androidx.annotation.OptIn;
import androidx.media3.common.DeviceInfo;
import androidx.media3.common.util.UnstableApi;
import com.getcapacitor.JSObject;
import org.json.JSONObject;

/**
 * The volume keys with an action that the person chose (src/volume-keys.ts). PlaybackService creates it; use it on the main thread.
 * A visible screen of this application gets the keys itself. With the screen off no application gets them, but Android sends the volume steps of a playing session with "remote" volume to that session. So the session says that its volume is remote only while the screen is off and an action is chosen.
 */
@OptIn(markerClass = UnstableApi.class)
final class VolumeKeys {
    static final DeviceInfo REMOTE = new DeviceInfo.Builder(DeviceInfo.PLAYBACK_TYPE_REMOTE).setMinVolume(0).setMaxVolume(10).build();
    /** Steps closer than this in milliseconds come from a held key, not from a new press. */
    private static final long HELD_GAP = 90;
    private final PlaybackService service;
    private JSONObject keys;
    private int pressed;
    private long stepAt = -HELD_GAP;

    VolumeKeys(PlaybackService service) { this.service = service; }

    JSONObject value() {
        if (this.keys != null) return this.keys;
        Object saved = JSONObject.NULL;
        try { saved = this.service.mode(new JSObject().put("type", "volume-keys").put("value", new JSONObject(this.service.settings.getString("volume-keys", "{}")))); }
        catch (org.json.JSONException failure) { PlaybackDiagnostics.record("volume.keys.failed", "Using the usual volume keys", failure); }
        this.keys = saved instanceof JSONObject ? (JSONObject) saved : (JSONObject) this.service.mode(new JSObject().put("type", "default-volume-keys"));
        return this.keys;
    }

    void save(Object requested) {
        Object value = this.service.mode(new JSObject().put("type", "volume-keys").put("value", requested));
        if (!(value instanceof JSONObject)) throw new IllegalArgumentException("Invalid volume keys");
        this.keys = (JSONObject) value;
        this.service.settings.edit().putString("volume-keys", value.toString()).apply();
        this.service.controls.refresh();
    }

    private String action(boolean up) { return this.value().optString(up ? "up" : "down", "volume"); }

    /** The session takes the volume steps while the screen is off. */
    boolean remote() { return Boolean.FALSE.equals(this.service.systemInteractive) && this.value().optBoolean("screenOff") && !(this.action(true).equals("volume") && this.action(false).equals("volume")); }

    /** One step from Android while `remote` is true. */
    void step(boolean up) {
        long now = SystemClock.elapsedRealtime();
        boolean held = now - this.stepAt < HELD_GAP;
        this.stepAt = now;
        if (!held || this.action(up).equals("volume")) this.run(up);
    }

    /** A key event of a visible screen of this application. False: Android changes the volume as usual. */
    static boolean dispatch(KeyEvent event) {
        PlaybackService service = PlaybackService.instance;
        return service != null && service.volumeKeys.key(event);
    }

    /** The action runs on the release of a short press. A held key changes the volume from its first repeat. */
    boolean key(KeyEvent event) {
        int code = event.getKeyCode();
        if (code != KeyEvent.KEYCODE_VOLUME_UP && code != KeyEvent.KEYCODE_VOLUME_DOWN) return false;
        boolean up = code == KeyEvent.KEYCODE_VOLUME_UP;
        if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
            this.pressed = this.action(up).equals("volume") || this.service.shownMedia() == null ? 0 : code;
            return this.pressed != 0;
        }
        boolean waiting = this.pressed == code;
        this.pressed = 0;
        if (!waiting || event.getAction() != KeyEvent.ACTION_UP) return false;
        if (!event.isCanceled()) this.run(up);
        return true;
    }

    /** Each action reports the activity of the person to the sleep timer by itself; a changed volume is seen by the volume check of the service. */
    private void run(boolean up) {
        String action = this.action(up);
        switch (action) {
            case "volume": {
                AudioManager audio = (AudioManager) this.service.getSystemService(Context.AUDIO_SERVICE);
                if (audio != null) audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, up ? AudioManager.ADJUST_RAISE : AudioManager.ADJUST_LOWER, 0);
                break;
            }
            case "seek-back": this.service.seekBy(-this.service.backward * 1000L); break;
            case "seek-forward": this.service.seekBy(this.service.forward * 1000L); break;
            case "play-pause": if (this.service.paused()) this.service.controls.play(); else this.service.controls.pause(); break;
            default: this.service.buttons.sessionAction(action);
        }
    }
}

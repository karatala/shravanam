package org.karatala.shravanam.player;

import androidx.annotation.OptIn;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import com.getcapacitor.JSObject;
import org.json.JSONObject;

/** Loops inside one recording: the A-B loop of the person and the short loop that measures or previews noise reduction. PlaybackService creates it. Its state belongs to the main thread unless a method says otherwise. */
@OptIn(markerClass = UnstableApi.class)
final class PlaybackLoops {
    private final PlaybackService service;
    Double audioLoopStart, audioLoopEnd;
    static final class NoisePreview {
        final String id; final long version, position; final boolean paused; final Double start, end;
        NoisePreview(String id, long version, long position, boolean paused, Double start, Double end) { this.id = id; this.version = version; this.position = position; this.paused = paused; this.start = start; this.end = end; }
    }
    NoisePreview noisePreview;

    PlaybackLoops(PlaybackService service) { this.service = service; }

    void finishNoisePreview(boolean restore) {
        NoisePreview previous = this.noisePreview; this.noisePreview = null;
        if (!restore) this.service.recordingEffects.cancelLearning();
        if (previous == null) return;
        this.service.handler.removeCallbacks(this.audioLoopPoll);
        this.audioLoopStart = null; this.audioLoopEnd = null;
        if (previous.version != this.service.selectionVersion || this.service.current == null || !previous.id.equals(this.service.current.id)) return;
        if (restore) {
            this.service.automaticAction = true;
            try { this.service.player.pause(); this.service.player.seekTo(previous.position); this.audioLoopStart = previous.start; this.audioLoopEnd = previous.end; if (!previous.paused) this.service.player.play(); }
            finally { this.service.automaticAction = false; }
            if (this.audioLoopStart != null) this.service.handler.post(this.audioLoopPoll);
        }
    }
    final Runnable audioLoopPoll = new Runnable() {
        @Override public void run() {
            if (PlaybackLoops.this.noisePreview != null && !PlaybackLoops.this.service.recordingEffects.learning() && PlaybackLoops.this.service.recordingEffects.learnedDb() != null) {
                NoisePreview captured = PlaybackLoops.this.noisePreview;
                if (captured.version == PlaybackLoops.this.service.selectionVersion && PlaybackLoops.this.service.current != null && captured.id.equals(PlaybackLoops.this.service.current.id)) {
                    try { JSONObject learned = PlaybackLoops.this.service.recordingEffects.completedSettings(PlaybackLoops.this.service.audioEffects(PlaybackLoops.this.service.current)); if (learned != null) PlaybackLoops.this.service.settings.edit().putString("audio-effects." + captured.id, learned.toString()).apply(); }
                    catch (Exception failure) { PlaybackDiagnostics.record("audio.profile.save.failed", "Cannot retain learned noise profile", failure); }
                }
                PlaybackLoops.this.finishNoisePreview(true); return;
            }
            if (PlaybackLoops.this.service.destroyed || PlaybackLoops.this.audioLoopStart == null || PlaybackLoops.this.audioLoopEnd == null) return;
            if (PlaybackLoops.this.service.player.getCurrentPosition() >= PlaybackLoops.this.audioLoopEnd * 1000) PlaybackLoops.this.service.player.seekTo(Math.round(PlaybackLoops.this.audioLoopStart * 1000));
            PlaybackLoops.this.service.handler.postDelayed(this, 30);
        }
    };
    /** The smooth start and end of the clip that the person listens to: start, end, fade in and fade out in seconds; null is none. Sleep and the interface see only the volume without the fade. */
    private double[] fade;
    private float volume = 1;
    private final Runnable fadePoll = this::scheduleFade;
    /** The same rule as clipFadeGain in src/clip.ts. */
    static double fadeGain(double[] fade, double time) {
        if (time < fade[0] || time > fade[1]) return 1;
        return Math.min(1, fade[2] > 0 ? (time - fade[0]) / fade[2] : 1) * Math.min(1, fade[3] > 0 ? (fade[1] - time) / fade[3] : 1);
    }
    float volume() { return this.fade == null ? this.service.player.getVolume() : this.volume; }
    void setVolume(float value) { this.volume = value; if (this.fade == null) this.service.player.setVolume(value); else this.scheduleFade(); }
    /** The player for the sleep timer: its volume is the one without the fade. */
    Player withoutFade(Player player) {
        return new androidx.media3.common.ForwardingPlayer(player) {
            @Override public float getVolume() { return PlaybackLoops.this.volume(); }
            @Override public void setVolume(float value) { PlaybackLoops.this.setVolume(value); }
        };
    }
    void setFade(double[] next) {
        if (this.fade == null) { if (next == null) return; this.volume = this.service.player.getVolume(); }
        this.fade = next;
        this.service.handler.removeCallbacks(this.fadePoll);
        if (next == null) this.service.player.setVolume(this.volume); else this.scheduleFade();
    }
    /** Follows the player position 50 times each second while it plays. A pause, a seek and a start call it again. */
    void scheduleFade() {
        this.service.handler.removeCallbacks(this.fadePoll);
        if (this.fade == null || this.service.destroyed) return;
        this.service.player.setVolume((float) (this.volume * fadeGain(this.fade, this.service.player.getCurrentPosition() / 1000.0)));
        if (this.service.player.isPlaying()) this.service.handler.postDelayed(this.fadePoll, 20);
    }
    /** Loop between two points of the current recording, in seconds; it is not saved. */
    Double abStart, abEnd;
    /** The last position that playback reached; a seek past B must not count as reaching it. */
    long abPrevious;
    private final Runnable abLoopPoll = new Runnable() {
        @Override public void run() {
            if (PlaybackLoops.this.service.destroyed || PlaybackLoops.this.abEnd == null) return;
            long position = PlaybackLoops.this.service.player.getCurrentPosition(), end = Math.round(PlaybackLoops.this.abEnd * 1000);
            if (PlaybackLoops.this.abPrevious < end && position >= end) {
                position = Math.round(PlaybackLoops.this.abStart * 1000);
                PlaybackLoops.this.service.player.seekTo(position);
            }
            PlaybackLoops.this.abPrevious = position;
            PlaybackLoops.this.scheduleAbLoop();
        }
    };

    void toggleAbLoop() {
        if (this.service.current == null || this.service.resuming != null || this.service.player.getPlaybackState() == Player.STATE_IDLE) return;
        if (this.noisePreview != null) this.finishNoisePreview(false);
        this.service.handler.removeCallbacks(this.audioLoopPoll);
        this.audioLoopStart = null; this.audioLoopEnd = null;
        Object loop = this.service.mode(new JSObject().put("type", "ab-loop").put("loop", this.abLoop()).put("time", Math.max(0, this.service.player.getCurrentPosition()) / 1000.0).put("duration", Math.max(0, this.service.player.getDuration()) / 1000.0));
        JSONObject next = loop instanceof JSONObject ? (JSONObject) loop : null;
        this.abStart = next == null ? null : (Double) next.optDouble("start");
        this.abEnd = next == null || !next.has("end") ? null : (Double) next.optDouble("end");
        if (this.abEnd != null) this.service.player.seekTo(Math.round(this.abStart * 1000));
        this.abPrevious = this.service.player.getCurrentPosition();
        this.scheduleAbLoop();
        this.service.buttons.updateButtons();
    }

    /** The loop of a saved A-B segment: the shared rules check the points, then playback goes to A. */
    void setAbLoop(double start, double end) {
        if (this.service.current == null || this.service.resuming != null || this.service.player.getPlaybackState() == Player.STATE_IDLE) return;
        Object loop = this.service.mode(new JSObject().put("type", "ab-loop-set").put("start", start).put("end", end).put("duration", Math.max(0, this.service.player.getDuration()) / 1000.0));
        if (!(loop instanceof JSONObject) || !((JSONObject) loop).has("end")) return;
        if (this.noisePreview != null) this.finishNoisePreview(false);
        this.service.handler.removeCallbacks(this.audioLoopPoll);
        this.audioLoopStart = null; this.audioLoopEnd = null;
        this.abStart = ((JSONObject) loop).optDouble("start"); this.abEnd = ((JSONObject) loop).optDouble("end");
        this.service.player.seekTo(Math.round(this.abStart * 1000));
        this.abPrevious = this.service.player.getCurrentPosition();
        this.scheduleAbLoop();
        this.service.buttons.updateButtons();
    }

    void clearAbLoop() {
        if (this.abStart == null) return;
        this.abStart = null; this.abEnd = null;
        this.service.handler.removeCallbacks(this.abLoopPoll);
        this.service.buttons.updateButtons();
    }

    Object abLoop() {
        if (this.abStart == null) return JSONObject.NULL;
        JSObject loop = new JSObject().put("start", this.abStart);
        return this.abEnd == null ? loop : loop.put("end", this.abEnd);
    }

    /** Checks point B only while the recording plays: often near B and at most twice a second before it. */
    void scheduleAbLoop() {
        this.service.handler.removeCallbacks(this.abLoopPoll);
        if (this.abEnd == null || !this.service.player.isPlaying()) return;
        double remaining = (this.abEnd * 1000 - this.service.player.getCurrentPosition()) / Math.max(0.1, this.service.player.getPlaybackParameters().speed);
        this.service.handler.postDelayed(this.abLoopPoll, remaining < 0 ? 500 : Math.round(Math.max(20, Math.min(500, remaining))));
    }
}

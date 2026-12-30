package org.karatala.shravanam.player;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import androidx.annotation.OptIn;
import androidx.appcompat.app.AppCompatActivity;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;
import com.getcapacitor.JSObject;
import java.lang.ref.WeakReference;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;

@OptIn(markerClass = UnstableApi.class)
public final class NativeVideoActivity extends AppCompatActivity {
    private static WeakReference<NativeVideoActivity> visible = new WeakReference<>(null);
    private static final AtomicLong jobs = new AtomicLong();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private PlaybackConnection connection;
    private PlaybackService service;
    private PlaybackService lastService;
    private Player audio;
    private ExoPlayer video;
    private PlayerView picture;
    private VideoCaptions captions;
    private VideoGestures gestures;
    /** The speed before a hold on the picture; 0 without a hold. */
    private double heldSpeed;
    private TextView status;
    private TextView time;
    private SeekBar position;
    private Button toggle;
    private Button retry;
    private Future<?> extraction;
    private Runnable timeout;
    private boolean resumed;
    private boolean dragging;
    private boolean frame;
    private boolean failed;
    private long generation;
    private long owner;
    private long revision;
    private long bufferStarted;
    private long bufferTime;
    private long sampleTime;
    private long samplePosition;
    private boolean samplePlaying;
    private float sampleSpeed;
    private String expectedId = "";
    private String loadedId = "";
    private String lastNoticeState = "";
    // Shared cache state of the video-only stream that a video download of the opened recording fills.
    private volatile String cacheKey;
    private String cacheVideoId;
    private YouTubeResolver.Stream cacheStream;
    private boolean cacheWriting;
    private final Runnable update = new Runnable() {
        @Override public void run() {
            if (!NativeVideoActivity.this.resumed || NativeVideoActivity.this.service == null) return;
            NativeVideoActivity.this.synchronize();
            NativeVideoActivity.this.handler.postDelayed(this, 50);
        }
    };

    static void present(Activity activity, PlaybackService service, JSObject command) {
        String type = command.getString("type", "");
        if (!type.equals("audio-only") && !type.equals("open-youtube")) return;
        if (!service.wantsVideo()) {
            NativeVideoActivity current = visible.get();
            if (current != null) current.finish();
            return;
        }
        String target = service.currentMedia() == null ? "" : service.currentMedia().id;
        if (type.equals("open-youtube")) {
            try { target = YouTubeSource.parse(command.getString("url", "")).id; }
            catch (IllegalArgumentException failure) { return; }
        }
        if (!target.isEmpty()) activity.startActivity(new Intent(activity, NativeVideoActivity.class).putExtra("media-id", target).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    private String text(String english, String russian) { return NativeControls.text(this, english, russian); }

    static boolean readingCache(String key) { NativeVideoActivity current = visible.get(); return current != null && key.equals(current.cacheKey); }

    /** A video download started to fill the stream of the visible video. Reopen it as a cache reader at the same position. */
    static void cacheFillStarted(String videoId) {
        NativeVideoActivity current = visible.get();
        if (current != null) current.handler.post(() -> current.readCache(videoId));
    }

    private void readCache(String videoId) {
        if (!this.resumed || this.video == null || !this.cacheWriting || this.cacheStream == null || !videoId.equals(this.cacheVideoId)) return;
        MediaItem item = this.video.getCurrentMediaItem();
        if (item == null) return;
        try {
            this.video.setMediaSource(this.videoSource(item, this.cacheStream, this.cacheKey, videoId), Math.max(0, this.video.getCurrentPosition()));
            this.video.prepare();
            PlaybackDiagnostics.record("cache.video.reader", "Watch reads the shared cache while the download fills it");
        } catch (RuntimeException failure) { PlaybackDiagnostics.record("cache.video.reader.failed", "Video keeps its current source", failure); }
    }

    private androidx.media3.exoplayer.source.MediaSource videoSource(MediaItem item, YouTubeResolver.Stream stream, String key, String videoId) {
        androidx.media3.datasource.DataSource.Factory upstream = new DefaultDataSource.Factory(this, YouTubeHttp.factory(stream.headers, "youtube.video"));
        this.cacheStream = stream;
        this.cacheVideoId = videoId;
        this.cacheKey = key;
        this.cacheWriting = false;
        if (key != null) {
            try { this.cacheWriting = !MediaCache.filling(videoId); upstream = MediaCache.factory(this, upstream, this.cacheWriting); }
            catch (java.io.IOException | RuntimeException failure) { PlaybackDiagnostics.record("cache.video.open.failed", "Video streams without the shared cache", failure); this.cacheKey = null; this.cacheWriting = false; }
        }
        return new DefaultMediaSourceFactory(this).setDataSourceFactory(upstream).createMediaSource(item);
    }
    private void noticeForState(String key, String english, String russian) { if (!key.equals(this.lastNoticeState)) { this.lastNoticeState = key; NativeControls.notice(this, this.text(english, russian)); } }

    @Override public void onCreate(Bundle savedState) {
        this.setTheme(com.getcapacitor.android.R.style.AppTheme_NoActionBar);
        super.onCreate(savedState);
        visible = new WeakReference<>(this);
        this.expectedId = this.getIntent().getStringExtra("media-id");
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.BLACK);
        this.status = new TextView(this);
        this.status.setTextColor(Color.LTGRAY);
        this.status.setTextSize(12);
        this.status.setMinLines(2);
        this.status.setPadding(12, 8, 12, 8);
        root.addView(this.status);
        this.picture = (PlayerView) this.getLayoutInflater().inflate(R.layout.shravanam_video, root, false);
        this.captions = new VideoCaptions(this, this.picture);
        this.gestures = new VideoGestures(this.picture, this::holdSpeed, forward -> { if (this.audio == null) return; if (forward) this.audio.seekForward(); else this.audio.seekBack(); });
        root.addView(this.picture, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        this.time = new TextView(this);
        this.time.setTextColor(Color.LTGRAY);
        this.time.setTextSize(12);
        root.addView(this.time);
        this.position = new SeekBar(this);
        this.position.setMax(1000);
        this.position.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onStartTrackingTouch(SeekBar slider) { NativeVideoActivity.this.dragging = true; }
            @Override public void onProgressChanged(SeekBar slider, int value, boolean user) {}
            @Override public void onStopTrackingTouch(SeekBar slider) {
                if (NativeVideoActivity.this.audio != null && NativeVideoActivity.this.audio.getDuration() > 0) NativeVideoActivity.this.audio.seekTo(NativeVideoActivity.this.audio.getDuration() * slider.getProgress() / 1000);
                NativeVideoActivity.this.dragging = false;
            }
        });
        root.addView(this.position);
        LinearLayout controls = new LinearLayout(this);
        controls.addView(NativeControls.button(this, "−", view -> { if (this.audio != null) this.audio.seekBack(); }));
        this.toggle = NativeControls.button(this, text("Play", "Пуск"), view -> { if (this.service != null) this.service.command(new JSObject().put("type", "toggle")); });
        controls.addView(this.toggle);
        controls.addView(NativeControls.button(this, "+", view -> { if (this.audio != null) this.audio.seekForward(); }));
        controls.addView(NativeControls.button(this, text("Listen", "Звук"), view -> { if (this.service != null) this.service.command(new JSObject().put("type", "audio-only").put("value", true)); this.finish(); }));
        controls.addView(NativeControls.button(this, text("Browser", "Браузер"), view -> SourceBrowserActivity.open(this, "")));
        controls.addView(this.captions.button());
        for (int index = 0; index < controls.getChildCount(); index++) controls.getChildAt(index).setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        root.addView(controls);
        this.retry = NativeControls.button(this, text("Retry video", "Повторить видео"), view -> { this.resetVideo(); this.loadedId = ""; });
        this.retry.setVisibility(View.GONE);
        root.addView(this.retry);
        this.setContentView(root);
        NativeControls.insets(root);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        this.setIntent(intent);
        this.expectedId = intent.getStringExtra("media-id");
        this.resetVideo();
        this.loadedId = "";
        if (this.service != null) { this.revision = this.service.videoRevision(); this.owner = this.service.claimVideo(); }
    }

    @Override protected void onResume() {
        super.onResume();
        if (this.connection != null) this.connection.close();
        this.handler.removeCallbacks(this.update);
        this.resetVideo();
        if (this.service != null) this.service.releaseVideo(this.owner, this.revision, false);
        this.service = null;
        this.audio = null;
        this.resumed = true;
        this.status.setText(text("Connecting to the player…", "Подключение к плееру…"));
        this.connection = new PlaybackConnection(this, connected -> {
            if (!connected.wantsVideo()) { this.finish(); return; }
            this.service = connected;
            this.lastService = connected;
            this.audio = connected.sessionPlayer();
            this.revision = connected.videoRevision();
            this.owner = connected.claimVideo();
            this.loadedId = "";
            this.handler.post(this.update);
        }, () -> { NativeControls.label(this.status, text("Player", "Плеер")); NativeControls.notice(this, text("Cannot connect to the player. Return and open the media again.", "Не удалось подключиться к плееру. Вернитесь и откройте медиа снова.")); });
    }

    @Override protected void onPause() {
        if (this.gestures != null) this.gestures.release();
        this.resumed = false;
        if (this.captions != null) this.captions.update("", 0, false);
        this.handler.removeCallbacks(this.update);
        this.resetVideo();
        if (this.service != null) this.service.releaseVideo(this.owner, this.revision, this.isFinishing() && !this.isChangingConfigurations());
        this.service = null;
        this.audio = null;
        if (this.connection != null) this.connection.close();
        this.connection = null;
        this.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (this.captions != null) this.captions.close();
        if (this.isFinishing() && this.lastService != null) this.lastService.releaseVideo(0, this.revision, true);
        this.worker.shutdownNow();
        if (visible.get() == this) visible.clear();
        super.onDestroy();
    }

    private void resetVideo() {
        ++this.generation;
        if (this.extraction != null) this.extraction.cancel(true);
        this.extraction = null;
        if (this.timeout != null) this.handler.removeCallbacks(this.timeout);
        this.timeout = null;
        if (this.picture != null) { this.picture.setPlayer(null); this.picture.setAlpha(0); }
        if (this.video != null) this.video.release();
        this.video = null;
        this.cacheKey = null; this.cacheStream = null; this.cacheVideoId = null; this.cacheWriting = false;
        this.frame = false;
        this.failed = false;
        this.lastNoticeState = "";
        this.bufferStarted = 0;
        this.bufferTime = 0;
        this.sampleTime = 0;
        this.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void loadVideo(MediaFile file) {
        this.resetVideo();
        this.loadedId = file.id;
        this.retry.setVisibility(View.GONE);
        this.service.videoStatus(this.owner, this.revision, true, false);
        this.video = new ExoPlayer.Builder(this).build();
        this.video.setAudioAttributes(new AudioAttributes.Builder().build(), false);
        this.video.setTrackSelectionParameters(this.video.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true).setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
        long version = this.generation;
        this.video.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int state) {
                if (!NativeVideoActivity.this.resumed || version != NativeVideoActivity.this.generation) return;
                if (state == Player.STATE_READY && !NativeVideoActivity.this.video.getCurrentTracks().isTypeSelected(C.TRACK_TYPE_VIDEO)) { PlaybackDiagnostics.record("video.tracks.failed", "No selected video track"); NativeVideoActivity.this.videoFailed(); return; }
                if (state == Player.STATE_BUFFERING) NativeVideoActivity.this.bufferStarted = SystemClock.elapsedRealtime();
                if (state == Player.STATE_READY && NativeVideoActivity.this.bufferStarted > 0) { NativeVideoActivity.this.bufferTime = SystemClock.elapsedRealtime() - NativeVideoActivity.this.bufferStarted; NativeVideoActivity.this.bufferStarted = 0; }
            }
            @Override public void onRenderedFirstFrame() { if (NativeVideoActivity.this.resumed && version == NativeVideoActivity.this.generation) NativeVideoActivity.this.frame = true; }
            @Override public void onPlayerError(PlaybackException failure) {
                if (NativeVideoActivity.this.resumed && version == NativeVideoActivity.this.generation) { PlaybackDiagnostics.record("video.player.failed", "Secondary video renderer", failure); NativeVideoActivity.this.videoFailed(); }
            }
        });
        this.picture.setPlayer(this.video);
        if (!file.online()) { this.prepareVideo(file, null, null, version, null, null); return; }
        String job = "shravanam-video-" + jobs.incrementAndGet();
        String preferred = this.service.offlineDownload();
        this.extraction = this.worker.submit(() -> {
            try {
                OfflineDownloads.Copy local = OfflineDownloads.get(this).ready(file.id, true, preferred);
                if (local == null) local = OfflineDownloads.get(this).ready(file.id, true, null);
                OfflineDownloads.Job selected = OfflineDownloads.get(this).job(preferred);
                if (local == null && selected != null && !selected.audioOnly) throw new java.io.IOException("The downloaded video is missing. Retry its download.");
                Uri localUri = local == null ? null : Uri.fromFile(local.file);
                YouTubeSource source = YouTubeSource.parse(file.uri.toString());
                // A video download of this recording fills its video-only stream into the shared cache; Watch reads that stream instead of a second one.
                int height = 0;
                if (localUri == null) {
                    try { height = BackgroundTransfers.get(this).pendingVideoQuality(file.id); }
                    catch (Exception failure) { PlaybackDiagnostics.record("cache.video.queue.failed", "Video streams without the shared cache", failure); }
                }
                YouTubeResolver.Stream stream = null;
                if (localUri == null && height > 0) {
                    stream = MediaCache.rememberedVideo(source.videoId, height);
                    if (stream == null) { stream = YouTubeResolver.resolveVideo(this, source, job, height); MediaCache.rememberVideo(source.videoId, height, stream); }
                } else if (localUri == null) stream = YouTubeResolver.resolveVideo(this, source, job);
                YouTubeResolver.Stream chosenStream = stream;
                String key = height > 0 ? MediaCache.key(source.videoId, stream) : null;
                this.handler.post(() -> this.prepareVideo(file, chosenStream, localUri, version, key, source.videoId));
            } catch (Exception failure) { this.handler.post(() -> { if (this.resumed && version == this.generation) { PlaybackDiagnostics.record("youtube.video.resolve.failed", job, failure); this.videoFailed(); } }); }
        });
        this.timeout = () -> { if (this.resumed && version == this.generation) { PlaybackDiagnostics.record("youtube.video.timeout", job + " resolution exceeded 60s"); if (this.extraction != null) this.extraction.cancel(true); ++this.generation; this.videoFailed(); } };
        this.handler.postDelayed(this.timeout, 60000);
    }

    private void prepareVideo(MediaFile file, YouTubeResolver.Stream stream, Uri localUri, long version, String key, String videoId) {
        if (!this.resumed || version != this.generation || this.service == null || PlaybackService.instance != this.service || this.video == null || this.service.currentMedia() == null || !file.id.equals(this.service.currentMedia().id)) return;
        if (this.timeout != null) this.handler.removeCallbacks(this.timeout);
        this.timeout = null;
        try {
            MediaItem item = new MediaItem.Builder().setMediaId(file.id).setUri(localUri != null ? localUri : stream == null ? file.uri : Uri.parse(stream.url)).setCustomCacheKey(key).build();
            this.cacheKey = null; this.cacheStream = null; this.cacheVideoId = null; this.cacheWriting = false;
            if (stream != null) this.video.setMediaSource(this.videoSource(item, stream, key, videoId), Math.max(0, this.audio.getCurrentPosition()));
            else this.video.setMediaSource(new DefaultMediaSourceFactory(this).createMediaSource(item), Math.max(0, this.audio.getCurrentPosition()));
            this.video.prepare();
        } catch (RuntimeException failure) { PlaybackDiagnostics.record("video.prepare.failed", "Cannot prepare secondary renderer", failure); this.videoFailed(); }
    }

    private void videoFailed() {
        this.failed = true;
        if (this.video != null) this.video.pause();
        this.picture.setAlpha(0);
        this.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        NativeControls.label(this.status, this.service != null && this.service.currentMedia() != null ? this.service.currentMedia().name : text("Player", "Плеер"));
        NativeControls.notice(this, text("Cannot open video. Retry or select Listen.", "Не удалось открыть видео. Повторите попытку или выберите «Звук»."));
        this.retry.setVisibility(View.VISIBLE);
        if (this.service != null) this.service.videoStatus(this.owner, this.revision, false, true);
    }

    private void holdSpeed(boolean active) {
        if (this.service == null || (active ? this.service.paused() : this.heldSpeed == 0)) return;
        double speed = this.heldSpeed;
        this.heldSpeed = active ? this.service.snapshot().optDouble("speed", 1) : 0;
        this.service.command(new JSObject().put("type", "speed").put("value", active ? (this.heldSpeed < 2 ? 2 : 3) : speed));
    }

    private static String clock(long value) { long seconds = Math.max(0, value / 1000); return String.format(Locale.ROOT, "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60); }

    private void seekVideo(long target) {
        this.video.pause();
        this.frame = false;
        long duration = this.video.getDuration();
        this.video.seekTo(Math.max(0, duration > 0 ? Math.min(target, duration - 1) : target));
        this.picture.setAlpha(0);
    }

    private void synchronize() {
        if (this.service == null || this.audio == null) return;
        if (PlaybackService.instance != this.service || !this.service.wantsVideo()) { this.finish(); return; }
        NativeControls.label(this.toggle, this.service.paused() ? text("Play", "Пуск") : text("Pause", "Пауза"));
        MediaFile file = this.service.currentMedia();
        if (this.captions != null) this.captions.update(file == null ? "" : file.id, this.audio.getCurrentPosition(), file != null && this.picture.getAlpha() > 0.99f && !this.service.openingMedia() && !this.service.failed());
        if (file != null && !this.service.openingMedia() && !this.service.failed() && this.expectedId != null && !this.expectedId.equals(file.id)) this.expectedId = file.id;
        if (file == null || (this.expectedId != null && !this.expectedId.equals(file.id))) {
            if (this.video != null) this.video.pause();
            this.picture.setAlpha(0);
            this.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (this.service.failed() && !this.service.openingMedia()) { NativeControls.label(this.status, text("Player", "Плеер")); this.noticeForState("source:" + this.expectedId, "Cannot open the selected source. Return and try again.", "Не удалось открыть выбранный источник. Вернитесь и повторите попытку."); }
            else { this.lastNoticeState = ""; NativeControls.label(this.status, text("Opening media. Audio remains in the player…", "Открытие медиа. Звук остаётся в плеере…")); }
            return;
        }
        if (!file.kind.equals("video")) { NativeControls.label(this.status, file.name); this.noticeForState("no-video:" + file.id, "This file has no video. Select Listen to return.", "В этом файле нет видео. Выберите «Звук», чтобы вернуться."); return; }
        this.lastNoticeState = "";
        if (!file.id.equals(this.loadedId)) this.loadVideo(file);
        long duration = this.audio.getDuration();
        if (!this.dragging) { NativeControls.label(this.time, clock(this.audio.getCurrentPosition()) + " / " + clock(duration)); this.position.setProgress(duration > 0 ? (int) (this.audio.getCurrentPosition() * 1000 / duration) : 0); }
        this.position.setEnabled(duration > 0);
        if (this.video == null || this.failed) return;
        boolean playing = this.audio.getPlayWhenReady() && this.audio.getPlaybackState() == Player.STATE_READY;
        long now = SystemClock.elapsedRealtime();
        long audioPosition = Math.max(0, this.audio.getCurrentPosition());
        boolean jumped = this.sampleTime > 0 && VideoSync.jumped(this.samplePosition, audioPosition, now - this.sampleTime, this.samplePlaying, this.sampleSpeed);
        this.sampleTime = now;
        this.samplePosition = audioPosition;
        this.samplePlaying = playing;
        this.sampleSpeed = this.audio.getPlaybackParameters().speed;
        if (jumped) { this.seekVideo(VideoSync.seekTarget(audioPosition, playing, this.bufferTime, this.sampleSpeed)); return; }
        if (this.audio.getPlaybackState() == Player.STATE_ENDED || (this.video.getPlaybackState() == Player.STATE_ENDED && this.video.getDuration() > 0 && audioPosition >= this.video.getDuration() - 100)) {
            this.video.pause();
            this.picture.setAlpha(this.frame ? 1 : 0);
            this.service.videoStatus(this.owner, this.revision, false, false);
            this.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            return;
        }
        boolean ready = (this.video.getPlaybackState() == Player.STATE_READY || this.video.getPlaybackState() == Player.STATE_ENDED) && this.frame && this.audio.getPlaybackState() != Player.STATE_BUFFERING && this.audio.getPlayerError() == null;
        VideoSync.Decision decision = VideoSync.decide(Math.max(0, this.audio.getCurrentPosition()), Math.max(0, this.video.getCurrentPosition()), ready, playing, this.bufferTime, this.audio.getPlaybackParameters().speed);
        if (decision.seekTo >= 0) this.seekVideo(decision.seekTo);
        else {
            if (this.video.getPlaybackParameters().speed != this.audio.getPlaybackParameters().speed) this.video.setPlaybackSpeed(this.audio.getPlaybackParameters().speed);
            this.video.setPlayWhenReady(decision.play);
        }
        this.picture.setAlpha(decision.show ? 1 : 0);
        NativeControls.label(this.status, decision.show ? file.name : text("Preparing synchronized video; audio keeps playing…", "Подготовка видео к текущей позиции; звук продолжает идти…"));
        this.service.videoStatus(this.owner, this.revision, !decision.show, false);
        if (playing) this.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else this.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override public void onUserInteraction() { super.onUserInteraction(); PlaybackService.interfaceActivity(); }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        if (VolumeKeys.dispatch(event)) return true;
        if (this.audio != null && event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0 && !(this.getCurrentFocus() instanceof SeekBar) && !event.isAltPressed() && !event.isCtrlPressed() && !event.isMetaPressed()) {
            if (event.getKeyCode() == KeyEvent.KEYCODE_SPACE) { this.service.command(new JSObject().put("type", "toggle")); return true; }
            if (event.getKeyCode() == KeyEvent.KEYCODE_DPAD_LEFT) { this.audio.seekBack(); return true; }
            if (event.getKeyCode() == KeyEvent.KEYCODE_DPAD_RIGHT) { this.audio.seekForward(); return true; }
        }
        return super.dispatchKeyEvent(event);
    }
}

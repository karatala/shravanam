package org.karatala.shravanam.player;

import android.app.PendingIntent;
import android.app.KeyguardManager;
import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioManager;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.PowerManager;
import android.util.Log;
import android.view.KeyEvent;
import android.view.Display;
import android.widget.Toast;
import androidx.annotation.OptIn;
import androidx.core.content.ContextCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingSimpleBasePlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.session.CommandButton;
import androidx.media3.session.DefaultMediaNotificationProvider;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import androidx.media3.session.MediaStyleNotificationHelper;
import androidx.media3.session.SessionCommands;
import androidx.media3.session.SessionCommand;
import androidx.media3.session.SessionResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;
import org.json.JSONObject;
import org.json.JSONArray;

@OptIn(markerClass = UnstableApi.class)
public final class PlaybackService extends MediaSessionService {
    static final AtomicLong youtubeJobs = new AtomicLong();
    // Accessed only on the main thread. The controller binding owns the UI connection.
    static PlaybackService instance;
    final PlaybackQueue queue = new PlaybackQueue(this);
    final SessionButtons buttons = new SessionButtons(this);
    final SessionCover covers = new SessionCover(this);
    final PlaybackCache caching = new PlaybackCache(this);
    final StreamPreload preload = new StreamPreload(this);
    final PlaybackLoops loops = new PlaybackLoops(this);
    final Handler handler = new Handler(Looper.getMainLooper());
    final ExecutorService fileWorker = Executors.newSingleThreadExecutor();
    final ExecutorService youtubeWorker = Executors.newSingleThreadExecutor();
    private final LinkedHashMap<String, MediaFile> files = new LinkedHashMap<>();
    private final ArrayList<MediaFile> recent = new ArrayList<>();
    private final ArrayList<MediaFile> recentLinks = new ArrayList<>();
    private Future<?> youtubeTask;
    private Runnable youtubeTimeout;
    boolean resolvingYouTube;
    private String youtubeSelectionId;
    private Long youtubeSeekPosition;
    private boolean selectionAutoplay;
    boolean videoRequested;
    private boolean videoLoading;
    private JSObject videoError;
    /** The site recording that plays over plain HTTP because its site has no working HTTPS; the interface shows a warning. */
    private String insecureSourceId;
    private long videoRevision;
    private long videoOwner;
    private long videoOwners;
    Player player;
    RecordingEffectsProcessor recordingEffects;
    private String effectsOwner = "";
    private PlaybackModes modes;
    /** The recent file that is opening now, for the interface. YouTube and site links use youtubeSelectionId. */
    private String openingFileId;
    SessionPlayer controls;
    private ServiceSleepTimer sleepTimer;
    MediaSession session;
    SharedPreferences settings;
    private SharedPreferences listeningLog;
    private volatile boolean playbackRequested;
    private JSONObject types;
    MediaFile current;
    String offlineDownload = "";
    JSObject error;
    int backward;
    int forward;
    private float listeningSpeed = 1;
    /** A float speed widens to a double with a tail (0.8f is 0.800000011920929); the interface and the library use 0.01 steps. */
    static double steppedSpeed(float value) { return Math.round(value * 100) / 100.0; }
    boolean destroyed;
    boolean changingMedia;
    boolean openingFile;
    long selectionVersion;

    MediaFile resuming;
    private MediaItem resumeItem;
    private long resumePosition;
    private PlaybackException resumeError;
    boolean resumeForeground;
    private boolean resumePlayRequested;
    private MediaFile resumeNotificationFile;
    private Runnable resumeTimeout;
    private String startupId = "";
    private boolean dispatchingPlay;
    private CancellationSignal pendingRead;
    private boolean startupRestored;
    boolean automaticAction;
    private String systemVolumes;
    private Boolean systemInteractive;
    private Boolean systemKeyguard;
    private Integer systemDisplayState;
    private Boolean systemScreenLocked;
    private final DisplayManager.DisplayListener displayActions = new DisplayManager.DisplayListener() {
        @Override public void onDisplayAdded(int id) { this.onDisplayChanged(id); }
        @Override public void onDisplayRemoved(int id) { this.onDisplayChanged(id); }
        @Override public void onDisplayChanged(int id) {
            if (id == Display.DEFAULT_DISPLAY) PlaybackService.this.sampleSystemActivity(true);
        }
    };
    private Runnable headsetSingle;
    private long interactionAt;
    private final BroadcastReceiver screenActions = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (!Intent.ACTION_SCREEN_ON.equals(intent.getAction()) && !Intent.ACTION_SCREEN_OFF.equals(intent.getAction()) && !Intent.ACTION_USER_PRESENT.equals(intent.getAction())) return;
            PlaybackService.this.sampleSystemActivity(false);
            PlaybackService.this.userActivity("screen");
        }
    };
    private final Runnable volumePoll = new Runnable() {
        @Override public void run() {
            if (PlaybackService.this.destroyed) return;
            PlaybackService.this.sampleSystemActivity(true);
            PlaybackService.this.handler.postDelayed(this, 1000);
        }
    };
    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (!AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) return;
            PlaybackService.this.selectionAutoplay = false;
            PlaybackService.this.automaticAction = true;
            try { PlaybackService.this.controls.pause(); } finally { PlaybackService.this.automaticAction = false; }
        }
    };
    private final Runnable checkpoint = new Runnable() {
        @Override public void run() {
            PlaybackService.this.saveProgress();
            PlaybackService.this.caching.checkAudioSave();
            PlaybackService.this.preload.checkPreload();
            PlaybackService.this.handler.postDelayed(this, 5000);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        PlaybackDiagnostics.initialize(this);
        PlaybackDiagnostics.record("audio.service.create", "Native audio owner created");
        // Without its saved data the service must not start: new values would replace the saved positions.
        if (ProfileData.configured(this) && !ProfileData.ready(this)) { this.error = PlaybackService.failure("storage", null); this.stopSelf(); }
        this.settings = ProfilePreferences.get(this, "shravanam.playback");
        this.listeningLog = ProfilePreferences.get(this, "shravanam.listening");
        this.queue.savedQueue = ProfilePreferences.get(this, "shravanam.queue");
        this.backward = Math.max(1, Math.min(600, this.settings.getInt("backward", 15)));
        this.forward = Math.max(1, Math.min(600, this.settings.getInt("forward", 30)));
        if (this.mode(new JSObject().put("type", "repeat").put("value", this.settings.getString("repeat", "off"))) instanceof String) this.queue.repeat = this.settings.getString("repeat", "off");
        this.queue.shuffle = this.settings.getBoolean("shuffle", false);
        this.preload.preloadNext = this.settings.getBoolean("preload-next", Boolean.TRUE.equals(this.mode(new JSObject().put("type", "default-preload"))));
        try {
            JSONArray saved = new JSONArray(this.settings.getString("recent", "[]"));
            for (int idx = 0; idx < Math.min(20, saved.length()); idx++) {
                MediaFile file = MediaFile.fromStored(saved.getJSONObject(idx));
                if (file.online()) continue;
                boolean duplicate = false;
                for (MediaFile existing : this.recent) if (existing.uri.equals(file.uri)) duplicate = true;
                if (!duplicate) this.recent.add(file);
            }
        } catch (Exception failure) { Log.e("Shravanam", "Cannot read recent files", failure); this.error = PlaybackService.failure("storage", null); }
        try {
            JSONArray saved = new JSONArray(this.settings.getString("recent-youtube", "[]"));
            for (int idx = 0; idx < Math.min(20, saved.length()); idx++) {
                MediaFile file = MediaFile.fromStored(saved.getJSONObject(idx));
                if (file.online() && this.recentLinks.stream().noneMatch(existing -> existing.id.equals(file.id))) this.recentLinks.add(file);
            }
        } catch (Exception failure) { Log.e("Shravanam", "Cannot read recent YouTube links"); this.error = PlaybackService.failure("storage", null); }
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(this.getResources().openRawResource(R.raw.shravanam_media_types), StandardCharsets.UTF_8))) {
            StringBuilder json = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) json.append(line);
            this.types = new JSONObject(json.toString());
        } catch (Exception failure) { throw new IllegalStateException("Missing packaged media types", failure); }
        try { this.recordingEffects = new RecordingEffectsProcessor(this); } catch (Exception failure) { throw new IllegalStateException("Missing shared recording effects runtime", failure); }
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this) {
            @Override protected AudioSink buildAudioSink(android.content.Context context, boolean enableFloatOutput, boolean enableAudioTrackPlaybackParams) {
                return new DefaultAudioSink.Builder(context).setAudioProcessors(new AudioProcessor[] { PlaybackService.this.recordingEffects }).build();
            }
        };
        this.player = new ExoPlayer.Builder(this, renderers)
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build(), true)
            .setHandleAudioBecomingNoisy(true).setWakeMode(C.WAKE_MODE_LOCAL).build();
        this.player.setTrackSelectionParameters(this.player.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true).setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
        float speed = this.settings.getFloat("speed", 1);
        this.listeningSpeed = Float.isFinite(speed) ? Math.max(0.25f, Math.min(3, speed)) : 1;
        this.applyAudioRate();
        this.controls = new SessionPlayer();
        DefaultMediaNotificationProvider notifications = new DefaultMediaNotificationProvider.Builder(this).setChannelId("shravanam.playback").setChannelName(R.string.shravanam_playback_channel).build();
        notifications.setSmallIcon(R.drawable.shravanam_notification);
        this.setMediaNotificationProvider(notifications);
        MediaSession.Builder builder = new MediaSession.Builder(this, this.controls).setShowPlayButtonIfPlaybackIsSuppressed(true).setCallback(new MediaSession.Callback() {
            @Override public MediaSession.ConnectionResult onConnect(MediaSession session, MediaSession.ControllerInfo controller) {
                if (!controller.isTrusted() && !session.isMediaNotificationController(controller)) return MediaSession.ConnectionResult.reject();
                Player.Commands allowed = new Player.Commands.Builder().addAll(
                    Player.COMMAND_PLAY_PAUSE, Player.COMMAND_PREPARE, Player.COMMAND_STOP,
                    Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, Player.COMMAND_SEEK_BACK, Player.COMMAND_SEEK_FORWARD,
                    Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM, Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                    Player.COMMAND_GET_CURRENT_MEDIA_ITEM, Player.COMMAND_GET_TIMELINE, Player.COMMAND_GET_METADATA, Player.COMMAND_GET_AUDIO_ATTRIBUTES, Player.COMMAND_GET_TRACKS).build();
                SessionCommands.Builder commands = new SessionCommands.Builder();
                for (String action : SessionButtons.SESSION_ACTIONS) commands.add(SessionButtons.sessionCommand(action));
                return MediaSession.ConnectionResult.accept(commands.build(), allowed);
            }
            @Override public ListenableFuture<SessionResult> onCustomCommand(MediaSession session, MediaSession.ControllerInfo controller, SessionCommand command, Bundle args) {
                String action = command.customAction.startsWith("shravanam.") ? command.customAction.substring("shravanam.".length()) : "";
                if (!SessionButtons.SESSION_ACTIONS.contains(action)) return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_ERROR_NOT_SUPPORTED));
                PlaybackService.this.buttons.sessionAction(action);
                return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
            }
            @Override public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onPlaybackResumption(MediaSession session, MediaSession.ControllerInfo controller, boolean isForPlayback) {
                return Futures.immediateFuture(PlaybackService.this.resumptionItems(isForPlayback));
            }
            @Override public boolean onMediaButtonEvent(MediaSession session, MediaSession.ControllerInfo controller, Intent intent) {
                if (intent.getBooleanExtra(ResumeMediaButtonReceiver.RESUME_REQUEST, false)) return intent.getLongExtra(ResumeMediaButtonReceiver.RESUME_VERSION, PlaybackService.this.selectionVersion) != PlaybackService.this.selectionVersion;
                return PlaybackService.this.mediaKey(intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT));
            }
        });
        Intent launch = this.getPackageManager().getLaunchIntentForPackage(this.getPackageName());
        if (launch != null) builder.setSessionActivity(PendingIntent.getActivity(this, 0, launch.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        this.session = builder.build();
        this.setListener(new MediaSessionService.Listener() {
            @Override public void onForegroundServiceStartNotAllowedException() { PlaybackService.this.resumePlayRequested = true; PlaybackService.this.failResumption("play", null); }
        });
        this.buttons.updateButtons();
        this.sampleSystemActivity(false);
        try { this.sleepTimer = new ServiceSleepTimer(this, this.loops.withoutFade(this.player), this::sleepContext); }
        catch (Exception failure) { PlaybackDiagnostics.record("sleep.init.failed", "Cannot load the packaged timer", failure); }
        // Also cancel pending autoplay before the first file/URL has reached ExoPlayer.
        ContextCompat.registerReceiver(this, this.noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED);
        this.player.addListener(new Player.Listener() {
            @Override public void onPlayWhenReadyChanged(boolean ready, int reason) {
                if (!ready && !PlaybackService.this.changingMedia) {
                    PlaybackService.this.selectionAutoplay = false;
                    PlaybackService.this.controls.refresh();
                    LibraryExchange.soon(PlaybackService.this);
                }
            }
            @Override public void onPlaybackSuppressionReasonChanged(int reason) {
                if (reason != Player.PLAYBACK_SUPPRESSION_REASON_NONE) {
                    PlaybackService.this.selectionAutoplay = false;
                    PlaybackService.this.controls.refresh();
                }
            }
            @Override public void onPlayerError(PlaybackException failure) {
                PlaybackDiagnostics.record("audio.player.failed", "source=" + (PlaybackService.this.current != null && PlaybackService.this.current.online() ? "youtube" : "local"), failure);
                if (PlaybackService.this.current != null && PlaybackService.this.current.online()) Log.e("Shravanam", "YouTube playback failed: " + failure.errorCode);
                else Log.e("Shravanam", "Android playback failed: " + failure.errorCode);
                String code = failure.errorCode == PlaybackException.ERROR_CODE_FAILED_RUNTIME_CHECK ? "audio-processing" : failure.errorCode == PlaybackException.ERROR_CODE_IO_NO_PERMISSION ? "access" : PlaybackService.this.current != null && PlaybackService.this.current.online() && PlaybackService.this.caching.stoppedAtGap() ? "stream-gap" : "play";
                PlaybackService.this.error = PlaybackService.failure(code, PlaybackService.this.current == null ? null : PlaybackService.this.current.name);
                if (PlaybackService.this.current != null && PlaybackService.this.current.online()) PlaybackService.this.settings.edit().putLong("position." + PlaybackService.this.current.id, Math.max(0, PlaybackService.this.player.getCurrentPosition())).apply();
                PlaybackService.this.failResumption(code, PlaybackService.this.current == null ? null : PlaybackService.this.current.name);
            }
            @Override public void onEvents(Player player, Player.Events events) {
                if (PlaybackService.this.sleepTimer != null && events.contains(Player.EVENT_POSITION_DISCONTINUITY)) PlaybackService.this.sleepTimer.history(null);
                if (events.containsAny(Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_PLAYBACK_SUPPRESSION_REASON_CHANGED)) {
                    PlaybackService.this.playbackRequested = player.getPlayWhenReady() && (player.getPlaybackState() == Player.STATE_BUFFERING || player.getPlaybackState() == Player.STATE_READY);
                    PlaybackDiagnostics.record("audio.player.state", "state=" + player.getPlaybackState() + " (1=idle,2=buffering,3=ready,4=ended) play=" + player.getPlayWhenReady() + " suppression=" + player.getPlaybackSuppressionReason() + " positionMs=" + player.getCurrentPosition());
                }
                if (events.containsAny(Player.EVENT_POSITION_DISCONTINUITY, Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_PLAYBACK_PARAMETERS_CHANGED)) {
                    boolean flush = !PlaybackService.this.changingMedia && ((!player.getPlayWhenReady() && events.contains(Player.EVENT_PLAY_WHEN_READY_CHANGED)) || player.getPlaybackState() == Player.STATE_ENDED);
                    PlaybackService.this.saveProgress(flush);
                }
                if (PlaybackService.this.sleepTimer != null && events.containsAny(Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_VOLUME_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED)) PlaybackService.this.sleepTimer.tick();
                if (events.contains(Player.EVENT_PLAYBACK_STATE_CHANGED) && player.getPlaybackState() == Player.STATE_ENDED && player.getPlayWhenReady()) PlaybackService.this.handler.post(PlaybackService.this.queue::playbackEnded);
                if (events.contains(Player.EVENT_POSITION_DISCONTINUITY)) PlaybackService.this.loops.abPrevious = player.getCurrentPosition();
                if (events.containsAny(Player.EVENT_POSITION_DISCONTINUITY, Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAYBACK_PARAMETERS_CHANGED)) { PlaybackService.this.loops.scheduleAbLoop(); PlaybackService.this.loops.scheduleFade(); }
                PlaybackService.this.finishResumeNotification();
                PlaybackService.this.covers.updateCover();
            }
        });
        PlaybackService.instance = this;
        this.handler.postDelayed(this.checkpoint, 5000);
        IntentFilter screens = new IntentFilter(Intent.ACTION_SCREEN_ON);
        screens.addAction(Intent.ACTION_SCREEN_OFF);
        screens.addAction(Intent.ACTION_USER_PRESENT);
        ContextCompat.registerReceiver(this, this.screenActions, screens, ContextCompat.RECEIVER_NOT_EXPORTED);
        DisplayManager displays = (DisplayManager) this.getSystemService(Context.DISPLAY_SERVICE);
        if (displays != null) displays.registerDisplayListener(this.displayActions, this.handler);
        this.handler.post(this.volumePoll);
    }

    private void restoreForInterface() {
        this.startupRestored = true;
        if (this.selectionVersion != 0 || this.current != null || this.openingFile || this.resolvingYouTube) return;
        MediaFile last = SavedPlayback.last(this.settings);
        if (!this.settings.contains("last-media")) {
            if (last == null && !this.recent.isEmpty()) last = this.recent.get(0);
            if (last == null && !this.recentLinks.isEmpty()) last = this.recentLinks.get(0);
        }
        if (last == null) return;
        this.startupId = last.id;
        if (!last.online()) { this.openRecent(last.id, true, SavedPlayback.pausedPosition(this.settings, last)); this.queue.restoreSavedPlaylist(last); this.refreshSleepContext(); return; }
        this.queue.restoreSavedPlaylist(last);
        this.resuming = last;
        this.resumeItem = new MediaItem.Builder().setMediaId(last.id).setMediaMetadata(this.metadata(last)).build();
        this.resumePosition = SavedPlayback.pausedPosition(this.settings, last);
        this.resumeError = null;
        this.selectionAutoplay = false;
        this.files.put(last.id, last);
        this.controls.refresh();
        this.refreshSleepContext();
    }

    // A restored recording changes no player event, so publish its timeline with the first interface snapshot.
    private void refreshSleepContext() { if (this.sleepTimer != null) this.sleepTimer.tick(); }

    @Override public MediaSession onGetSession(MediaSession.ControllerInfo controller) {
        if (!this.startupRestored && !this.resumeForeground && controller.getUid() == android.os.Process.myUid() && !this.session.isMediaNotificationController(controller)) this.restoreForInterface();
        return this.session;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (SavedPlayback.playRequest(intent) && intent.getBooleanExtra(ResumeMediaButtonReceiver.RESUME_REQUEST, false) && !this.resumeForeground) {
            MediaFile saved = this.current != null ? this.current : SavedPlayback.last(this.settings);
            if (!this.startResumeNotification(saved)) return START_NOT_STICKY;
            if (saved == null && !this.openingFile && !this.resolvingYouTube) { this.resumePlayRequested = true; this.failResumption("open", null); return START_NOT_STICKY; }
        }
        if (intent != null && intent.getBooleanExtra(ResumeMediaButtonReceiver.RESUME_REQUEST, false)) intent.putExtra(ResumeMediaButtonReceiver.RESUME_VERSION, this.selectionVersion);
        return super.onStartCommand(intent, flags, startId);
    }

    @SuppressLint("MissingPermission") // MediaStyle notifications are exempt from POST_NOTIFICATIONS.
    @Override public ListenableFuture<Void> onUpdateNotificationAsync(MediaSession session, boolean startInForegroundRequired) {
        if (this.resumeForeground) {
            NotificationManagerCompat.from(this).notify(DefaultMediaNotificationProvider.DEFAULT_NOTIFICATION_ID, this.resumeNotification());
            return Futures.immediateVoidFuture();
        }
        return super.onUpdateNotificationAsync(session, startInForegroundRequired);
    }

    MediaSession.MediaItemsWithStartPosition resumptionItems(boolean forPlayback) {
        MediaFile saved = SavedPlayback.last(this.settings);
        if (forPlayback && (this.openingFile || this.resolvingYouTube) && (saved == null || !saved.id.equals(this.startupId))) return new MediaSession.MediaItemsWithStartPosition(ImmutableList.of(), C.INDEX_UNSET, C.TIME_UNSET);
        if (saved == null || (forPlayback && !SavedPlayback.readable(this, saved))) {
            if (forPlayback) { this.resumePlayRequested = true; this.failResumption("access", saved == null ? null : saved.name); }
            return new MediaSession.MediaItemsWithStartPosition(ImmutableList.of(), C.INDEX_UNSET, C.TIME_UNSET);
        }
        MediaItem item = new MediaItem.Builder().setMediaId(saved.id).setMediaMetadata(this.metadata(saved)).build();
        if (forPlayback && (this.openingFile || this.resolvingYouTube) && this.current == null) {
            this.resuming = saved;
            this.resumeItem = item;
            this.resumePosition = SavedPlayback.position(this.settings, saved);
            this.files.put(saved.id, saved);
            this.controls.refresh();
        }
        return new MediaSession.MediaItemsWithStartPosition(ImmutableList.of(item), 0, SavedPlayback.position(this.settings, saved));
    }

    private boolean startResumeNotification(MediaFile saved) {
        this.resumeNotificationFile = saved;
        try {
            if (Build.VERSION.SDK_INT >= 26) this.getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel("shravanam.playback", this.getString(R.string.shravanam_playback_channel), NotificationManager.IMPORTANCE_LOW));
            ServiceCompat.startForeground(this, DefaultMediaNotificationProvider.DEFAULT_NOTIFICATION_ID, this.resumeNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            this.resumeForeground = true;
            this.resumePlayRequested = false;
            this.setForegroundServiceTimeoutMs(0);
            this.resumeTimeout = () -> { this.resumePlayRequested = true; this.failResumption(saved != null && saved.youtube() ? "youtube" : saved != null && saved.site ? "site-network" : "open", saved == null ? null : saved.site ? saved.uri.getHost() : saved.name); };
            this.handler.postDelayed(this.resumeTimeout, 60000);
            return true;
        } catch (IllegalStateException | SecurityException failure) {
            ++this.selectionVersion;
            this.cancelYouTube();
            this.openingFile = false;
            this.selectionAutoplay = false;
            this.error = PlaybackService.failure("play", saved == null ? null : saved.name);
            Toast.makeText(this, R.string.shravanam_resume_background, Toast.LENGTH_LONG).show();
            this.stopSelf();
            return false;
        }
    }

    private android.app.Notification resumeNotification() {
        MediaFile file = this.resumeNotificationFile;
        int playKey = this.selectionAutoplay ? KeyEvent.KEYCODE_MEDIA_PAUSE : KeyEvent.KEYCODE_MEDIA_PLAY;
        int playIcon = new CommandButton.Builder(this.selectionAutoplay ? CommandButton.ICON_PAUSE : CommandButton.ICON_PLAY).setPlayerCommand(Player.COMMAND_PLAY_PAUSE).build().iconResId;
        int stopIcon = new CommandButton.Builder(CommandButton.ICON_STOP).setPlayerCommand(Player.COMMAND_STOP).build().iconResId;
        android.graphics.Bitmap picture = this.covers.cover == null || file == null || !this.covers.coverId.equals(file.id) ? null : android.graphics.BitmapFactory.decodeByteArray(this.covers.cover, 0, this.covers.cover.length);
        return new NotificationCompat.Builder(this, "shravanam.playback").setSmallIcon(R.drawable.shravanam_notification).setLargeIcon(picture)
            .setContentTitle(file == null ? this.getApplicationInfo().loadLabel(this.getPackageManager()) : file.name).setContentText(this.getString(R.string.shravanam_resume_loading))
            .setContentIntent(this.session.getSessionActivity()).setOnlyAlertOnce(true).setOngoing(true).setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).setStyle(new MediaStyleNotificationHelper.MediaStyle(this.session).setShowActionsInCompactView(0, 1))
            .addAction(playIcon, this.getString(this.selectionAutoplay ? R.string.shravanam_resume_pause : R.string.shravanam_resume_play), this.resumeAction(playKey))
            .addAction(stopIcon, this.getString(R.string.shravanam_resume_stop), this.resumeAction(KeyEvent.KEYCODE_MEDIA_STOP)).build();
    }

    private PendingIntent resumeAction(int key) {
        Intent intent = new Intent(this, PlaybackService.class).setAction(Intent.ACTION_MEDIA_BUTTON).putExtra(Intent.EXTRA_KEY_EVENT, new KeyEvent(KeyEvent.ACTION_DOWN, key));
        return PendingIntent.getService(this, key, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private boolean beginResumption(MediaFile saved) {
        if (!SavedPlayback.readable(this, saved)) { this.failResumption("access", saved.name); return false; }
        if (!this.resumeForeground && !this.startResumeNotification(saved)) return false;
        this.startupRestored = true;
        this.resuming = saved;
        this.resumeItem = new MediaItem.Builder().setMediaId(saved.id).setMediaMetadata(this.metadata(saved)).build();
        this.resumePosition = this.sleepResumePosition(saved, SavedPlayback.position(this.settings, saved));
        this.resumeError = null;
        this.files.put(saved.id, saved);
        if (!this.queue.hasPlaylist()) this.queue.restoreSavedPlaylist(saved);
        boolean preserveQueue = this.queue.hasPlaylist();
        this.openRecent(saved.id, true, this.resumePosition);
        if (preserveQueue) this.queue.playlistVersion = this.selectionVersion;
        return true;
    }

    private void finishResumeNotification() {
        if (!this.resumeForeground || !this.resumePlayRequested || this.resuming != null || this.openingFile || this.resolvingYouTube || this.current == null || this.player.getMediaItemCount() == 0) return;
        if (this.dispatchingPlay || this.changingMedia || this.player.getPlaybackState() == Player.STATE_IDLE) return;
        this.resumeForeground = false;
        this.resumeNotificationFile = null;
        if (this.resumeTimeout != null) this.handler.removeCallbacks(this.resumeTimeout);
        this.resumeTimeout = null;
        this.triggerNotificationUpdate();
    }

    private void acceptedResumption(MediaFile file) {
        this.startupId = "";
        if (this.resuming != null && this.resuming.id.equals(file.id)) { this.resuming = null; this.resumeItem = null; this.resumeError = null; this.controls.refresh(); }
        this.finishResumeNotification();
    }

    private void dismissResumption(boolean stop) {
        this.startupRestored = true;
        this.startupId = "";
        if (this.resuming == null && !this.resumeForeground) return;
        boolean foreground = this.resumeForeground;
        this.resuming = null;
        this.resumeItem = null;
        this.resumeError = null;
        this.resumeForeground = false;
        this.resumePlayRequested = false;
        this.resumeNotificationFile = null;
        if (this.resumeTimeout != null) this.handler.removeCallbacks(this.resumeTimeout);
        this.resumeTimeout = null;
        if (foreground) { this.stopForeground(STOP_FOREGROUND_REMOVE); if (stop) this.stopSelf(); }
        this.controls.refresh();
    }

    private void failResumption(String code, String name) {
        if (!this.resumeForeground && this.resuming == null) return;
        if (this.resumeForeground && !this.resumePlayRequested) return;
        ++this.selectionVersion;
        this.selectionAutoplay = false;
        this.openingFile = false;
        this.cancelFileRead();
        this.cancelYouTube();
        this.resumeError = new PlaybackException(this.getString(R.string.shravanam_resume_failed), null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED);
        this.error = PlaybackService.failure(code, name);
        this.controls.refresh();
        boolean foreground = this.resumeForeground;
        this.resumeForeground = false;
        if (this.resumeTimeout != null) this.handler.removeCallbacks(this.resumeTimeout);
        this.resumeTimeout = null;
        if (foreground) { this.stopForeground(STOP_FOREGROUND_REMOVE); this.stopSelf(); }
        Toast.makeText(this, R.string.shravanam_resume_failed, Toast.LENGTH_LONG).show();
    }

    private void cancelFileRead() {
        CancellationSignal pending = this.pendingRead;
        this.pendingRead = null;
        if (pending != null) pending.cancel();
    }

    // SimpleBasePlayer keeps command and interval change events consistent with its getters.
    final class SessionPlayer extends ForwardingSimpleBasePlayer {
        SessionPlayer() { super(PlaybackService.this.player); }

        @Override protected State getState() {
            State state = super.getState();
            Commands.Builder commands = state.availableCommands.buildUpon();
            if (state.availableCommands.contains(COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)) commands.addAll(COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM, COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM);
            State.Builder result = state.buildUpon().setSeekBackIncrementMs(PlaybackService.this.backward * 1000L).setSeekForwardIncrementMs(PlaybackService.this.forward * 1000L);
            if (PlaybackService.this.resuming != null) {
                boolean loading = PlaybackService.this.openingFile || PlaybackService.this.resolvingYouTube;
                long position = PlaybackService.this.seekBasePosition();
                commands.removeAll(COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, COMMAND_SEEK_BACK, COMMAND_SEEK_FORWARD, COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM, COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, COMMAND_SEEK_TO_DEFAULT_POSITION, COMMAND_SEEK_TO_MEDIA_ITEM);
                return result.setAvailableCommands(commands.build()).setPlaylist(ImmutableList.of(new MediaItemData.Builder(PlaybackService.this.resuming.id).setMediaItem(PlaybackService.this.resumeItem).setMediaMetadata(PlaybackService.this.metadata(PlaybackService.this.resuming)).build()))
                    .setCurrentMediaItemIndex(0).setContentPositionMs(position).setContentBufferedPositionMs(PositionSupplier.getConstant(position)).setTotalBufferedDurationMs(PositionSupplier.ZERO)
                    .setPlayerError(PlaybackService.this.resumeError).setPlaybackState(loading ? STATE_BUFFERING : STATE_IDLE).setIsLoading(loading)
                    .setPlayWhenReady(loading && PlaybackService.this.selectionAutoplay, PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST).build();
            }
            MediaItem shown = PlaybackService.this.player.getCurrentMediaItem();
            if (PlaybackService.this.covers.cover != null && shown != null && PlaybackService.this.covers.coverId.equals(shown.mediaId) && state.currentMetadata != null) result.setPlaylist(state.timeline, state.currentTracks, state.currentMetadata.buildUpon().setArtworkData(PlaybackService.this.covers.cover, MediaMetadata.PICTURE_TYPE_FRONT_COVER).build());
            if (PlaybackService.this.pendingWithoutAudio() || PlaybackService.this.player.getPlaybackState() == STATE_ENDED || PlaybackService.this.player.getPlayerError() != null) result.setPlayWhenReady(!PlaybackService.this.paused(), PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST);
            // The notification shows loading, not that the silent previous recording plays.
            if (PlaybackService.this.openingInsteadOfSilent() && PlaybackService.this.player.getPlaybackState() != STATE_IDLE) result.setPlaybackState(STATE_BUFFERING);
            return result.setAvailableCommands(commands.build()).build();
        }

        @Override protected ListenableFuture<?> handleSetMediaItems(List<MediaItem> items, int startIndex, long startPositionMs) {
            if (items.isEmpty()) return Futures.immediateVoidFuture();
            MediaFile saved = SavedPlayback.last(PlaybackService.this.settings);
            if (items.size() != 1 || items.get(0).localConfiguration != null || saved == null || !saved.id.equals(items.get(0).mediaId)) return Futures.immediateFailedFuture(new IllegalArgumentException("Only the saved source can be resumed"));
            if (PlaybackService.this.resuming != null && PlaybackService.this.resuming.id.equals(saved.id) && (PlaybackService.this.openingFile || PlaybackService.this.resolvingYouTube)) return Futures.immediateVoidFuture();
            PlaybackService.this.beginResumption(saved);
            return Futures.immediateVoidFuture();
        }

        @Override protected ListenableFuture<?> handleSeek(int mediaItemIndex, long positionMs, int seekCommand) {
            if (seekCommand == COMMAND_SEEK_BACK || seekCommand == COMMAND_SEEK_TO_PREVIOUS || seekCommand == COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM) PlaybackService.this.seekBy(-PlaybackService.this.backward * 1000L);
            else if (seekCommand == COMMAND_SEEK_TO_NEXT || seekCommand == COMMAND_SEEK_TO_NEXT_MEDIA_ITEM) PlaybackService.this.seekBy(-PlaybackService.this.backward * 1000L);
            else if (seekCommand == COMMAND_SEEK_FORWARD) PlaybackService.this.seekBy(PlaybackService.this.forward * 1000L);
            else PlaybackService.this.seekTo(positionMs);
            return Futures.immediateVoidFuture();
        }

        @Override protected ListenableFuture<?> handleSetPlayWhenReady(boolean ready) {
            if (PlaybackService.this.loops.noisePreview != null) PlaybackService.this.loops.finishNoisePreview(false);
            if (ready && PlaybackService.this.paused() && PlaybackService.this.resuming == null && PlaybackService.this.current != null && !PlaybackService.this.openingFile && !PlaybackService.this.resolvingYouTube) {
                long previous = Math.max(0, PlaybackService.this.player.getCurrentPosition());
                long position = PlaybackService.this.sleepResumePosition(PlaybackService.this.current, previous);
                if (position != previous) { PlaybackService.this.player.seekTo(position); PlaybackService.this.saveProgress(); }
            }
            PlaybackService.this.userActivity(ready ? "button" : "pause");
            PlaybackService.this.dispatchingPlay = true;
            try { return this.setPlaybackReady(ready); }
            finally { PlaybackService.this.dispatchingPlay = false; PlaybackService.this.finishResumeNotification(); }
        }

        private ListenableFuture<?> setPlaybackReady(boolean ready) {
            if (!ready && PlaybackService.this.resumeForeground && !PlaybackService.this.resumePlayRequested) {
                ++PlaybackService.this.selectionVersion;
                PlaybackService.this.selectionAutoplay = false;
                PlaybackService.this.cancelYouTube();
                PlaybackService.this.cancelFileRead();
                PlaybackService.this.openingFile = false;
                PlaybackService.this.player.pause();
                PlaybackService.this.dismissResumption(true);
                return Futures.immediateVoidFuture();
            }
            if (PlaybackService.this.resumeForeground) {
                if (ready) PlaybackService.this.resumePlayRequested = true;
                PlaybackService.this.selectionAutoplay = ready;
            }
            if (PlaybackService.this.resuming != null) {
                if (ready && !PlaybackService.this.openingFile && !PlaybackService.this.resolvingYouTube && !PlaybackService.this.beginResumption(PlaybackService.this.resuming)) return Futures.immediateVoidFuture();
                if (ready && PlaybackService.this.resumeForeground) PlaybackService.this.resumePlayRequested = true;
                PlaybackService.this.selectionAutoplay = ready;
                return Futures.immediateVoidFuture();
            }
            if (PlaybackService.this.openingFile || PlaybackService.this.resolvingYouTube) PlaybackService.this.selectionAutoplay = ready;
            if (PlaybackService.this.current == null) return Futures.immediateVoidFuture();
            if (ready) {
                if (PlaybackService.this.openingInsteadOfSilent()) return Futures.immediateVoidFuture();
                if (PlaybackService.this.resolvingYouTube && PlaybackService.this.current.online() && (PlaybackService.this.player.getPlayerError() != null || PlaybackService.this.player.getPlaybackState() == STATE_IDLE)) return Futures.immediateVoidFuture();
                if (PlaybackService.this.current.online() && !PlaybackService.this.resolvingYouTube && (PlaybackService.this.player.getPlayerError() != null || PlaybackService.this.player.getPlaybackState() == STATE_IDLE)) {
                    PlaybackService.this.reopenCurrentYouTube(true, Math.max(0, PlaybackService.this.player.getCurrentPosition()), null);
                    return Futures.immediateVoidFuture();
                }
                PlaybackService.this.error = null;
                if (PlaybackService.this.player.getPlaybackState() == STATE_ENDED) PlaybackService.this.player.seekTo(0);
                if (PlaybackService.this.player.getPlaybackState() == STATE_IDLE) PlaybackService.this.player.prepare();
            }
            return super.handleSetPlayWhenReady(ready);
        }

        @Override protected ListenableFuture<?> handlePrepare() {
            if (PlaybackService.this.resuming != null) return Futures.immediateVoidFuture();
            if (PlaybackService.this.current != null && PlaybackService.this.current.online() && (PlaybackService.this.player.getPlayerError() != null || PlaybackService.this.player.getPlaybackState() == STATE_IDLE)) {
                if (!PlaybackService.this.resolvingYouTube) PlaybackService.this.reopenCurrentYouTube(PlaybackService.this.player.getPlayWhenReady(), Math.max(0, PlaybackService.this.player.getCurrentPosition()), null);
                return Futures.immediateVoidFuture();
            }
            return super.handlePrepare();
        }

        @Override protected ListenableFuture<?> handleStop() {
            PlaybackService.this.userActivity("pause");
            PlaybackService.this.saveProgress(true);
            PlaybackService.this.selectionAutoplay = false;
            ++PlaybackService.this.selectionVersion;
            PlaybackService.this.cancelYouTube();
            PlaybackService.this.cancelFileRead();
            PlaybackService.this.openingFile = false;
            PlaybackService.this.player.pause();
            ListenableFuture<?> stopped = super.handleStop();
            PlaybackService.this.dismissResumption(true);
            return stopped;
        }
        void refresh() { this.invalidateState(); PlaybackService.this.covers.updateCover(); }
    }

    Object mode(JSObject request) {
        try {
            if (this.modes == null) this.modes = new PlaybackModes(this);
            return this.modes.call(request);
        } catch (Exception failure) { throw new IllegalStateException("Cannot use the packaged playback modes", failure); }
    }

    private MediaMetadata metadata(MediaFile file) {
        String source = file.site ? file.uri.getHost() : this.getString(file.online() ? R.string.shravanam_source_youtube : R.string.shravanam_source_local);
        MediaMetadata.Builder result = new MediaMetadata.Builder().setTitle(file.name).setDisplayTitle(file.name).setSubtitle(source).setArtist(source).setIsPlayable(true);
        if (this.covers.cover != null && this.covers.coverId.equals(file.id)) result.setArtworkData(this.covers.cover, MediaMetadata.PICTURE_TYPE_FRONT_COVER);
        return result.build();
    }

    private boolean pendingWithoutAudio() {
        return (this.openingFile || this.resolvingYouTube) && (this.current == null || this.player.getPlaybackState() == Player.STATE_IDLE || this.player.getPlayerError() != null || this.openingInsteadOfSilent());
    }

    /** Another recording opens and the previous one is ended or paused. Play and Pause then belong to the new recording and must not start the previous one again. */
    private boolean openingInsteadOfSilent() {
        if (!this.openingFile && !this.resolvingYouTube || this.current == null || this.current.id.equals(this.resolvingYouTube ? this.youtubeSelectionId : this.openingFileId)) return false;
        return !this.player.getPlayWhenReady() || this.player.getPlaybackState() == Player.STATE_ENDED;
    }

    boolean paused() {
        if (this.resuming != null) return (!this.openingFile && !this.resolvingYouTube) || !this.selectionAutoplay;
        if (this.pendingWithoutAudio()) return !this.selectionAutoplay;
        return !this.player.getPlayWhenReady() || this.player.getPlaybackState() == Player.STATE_ENDED || this.player.getPlayerError() != null;
    }

    private MediaFile shownMedia() { return this.resuming != null ? this.resuming : this.current; }

    private long seekBasePosition() {
        MediaFile shown = this.shownMedia();
        if (this.youtubeSeekPosition != null && shown != null && shown.id.equals(this.youtubeSelectionId)) return this.youtubeSeekPosition;
        if (this.resuming != null) return this.resumePosition;
        return Math.max(0, this.player.getCurrentPosition());
    }

    private void seekBy(long milliseconds) { this.seekTo(this.seekBasePosition() + milliseconds); }

    private int tapeRate(MediaFile file) {
        if (file == null) return TapeCorrection.NEUTRAL;
        JSONObject effects = this.audioEffects(file);
        int value = effects == null ? this.settings.getInt("tape-rate." + file.id, TapeCorrection.NEUTRAL) : effects.optInt("tapeRate", TapeCorrection.NEUTRAL);
        return value >= TapeCorrection.MIN && value <= TapeCorrection.MAX ? value : TapeCorrection.NEUTRAL;
    }

    JSONObject audioEffects(MediaFile file) {
        if (file == null) return null;
        try { return new JSONObject(this.settings.getString("audio-effects." + file.id, "null")); } catch (Exception failure) { return null; }
    }
    void applyAudioRate() {
        JSONObject effects = this.audioEffects(this.current);
        String owner = this.current == null ? "" : this.current.id;
        if (!owner.equals(this.effectsOwner)) { this.loops.finishNoisePreview(false); this.loops.audioLoopStart = null; this.loops.audioLoopEnd = null; this.handler.removeCallbacks(this.loops.audioLoopPoll); this.recordingEffects.cancelLearning(); this.effectsOwner = owner; this.loops.clearAbLoop(); this.loops.setFade(null); }
        try { this.recordingEffects.setSettings(effects); } catch (Exception failure) { PlaybackDiagnostics.record("audio.effects.failed", "Cannot apply saved recording effects", failure); }
        float factor = (float) (effects == null ? this.tapeRate(this.current) : effects.optInt("tapeRate", this.tapeRate(this.current))) / TapeCorrection.NEUTRAL;
        this.player.setPlaybackParameters(new PlaybackParameters(this.listeningSpeed * factor, factor));
    }

    void seekTo(long milliseconds) {
        MediaFile shown = this.shownMedia();
        if (shown == null) return;
        boolean pendingSource = shown.id.equals(this.youtubeSelectionId);
        if (!pendingSource && this.resuming != null && (this.openingFile || this.resolvingYouTube)) return;
        long from = this.seekBasePosition();
        long duration = this.resuming != null ? SavedPlayback.duration(this.settings, shown) : this.player.getDuration();
        long target = Math.max(0, duration > 0 ? Math.min(milliseconds, duration) : milliseconds);
        if (pendingSource) {
            this.userSeek(target, from);
            this.youtubeSeekPosition = target;
            if (this.resuming != null) this.controls.refresh();
            return;
        }
        if (this.resuming != null) {
            this.resumePosition = target;
            this.userSeek(target, from);
            this.settings.edit().putLong("position." + shown.id, target).putBoolean("ended." + shown.id, false).apply();
            this.controls.refresh();
            return;
        }
        this.userSeek(target, from);
        if (this.current.youtube() && this.offlineDownload.isEmpty() && !this.resolvingYouTube) {
            try {
                OfflineDownloads.Copy copy = OfflineDownloads.get(this).ready(this.current.id, false, null);
                if (copy != null) { this.reopenCurrentYouTube(this.player.getPlayWhenReady(), target, copy.id); return; }
            } catch (java.io.IOException failure) { PlaybackDiagnostics.record("audio.offline.seek.failed", "Cannot open the local audio copy; keeping the active source", failure); }
        }
        this.player.seekTo(target);
        this.saveProgress();
    }

    static JSObject failure(String code, String name) {
        JSObject result = new JSObject().put("code", code);
        if (name != null) result.put("name", name);
        return result;
    }

    Player sessionPlayer() { return this.controls; }
    MediaFile currentMedia() { return this.current; }
    MediaFile localMetadataFile(String key) {
        MediaFile file = this.files.get(key);
        if (file == null && this.current != null && this.current.id.equals(key)) file = this.current;
        if (file == null) for (MediaFile recent : this.recent) if (recent.id.equals(key)) { file = recent; break; }
        return file != null && !file.online() ? file : null;
    }
    JSONObject metadataTypes() { return this.types; }
    private void openedDownload(OfflineDownloads.Copy copy) {
        this.offlineDownload = copy == null ? "" : copy.id;
        if (copy != null) try { OfflineDownloads.get(this).used(copy.id); } catch (java.io.IOException failure) { PlaybackDiagnostics.record("download.used.failed", "Cannot save the time of the last use", failure); }
    }
    String offlineDownload() { return this.offlineDownload; }
    boolean openingMedia() { return this.openingFile || this.resolvingYouTube; }
    boolean failed() { return this.error != null; }
    boolean wantsVideo() { return this.videoRequested; }
    long videoRevision() { return this.videoRevision; }
    long claimVideo() { this.videoOwner = ++this.videoOwners; return this.videoOwner; }

    private void requestVideo(boolean value) {
        this.videoRequested = value;
        ++this.videoRevision;
        this.videoOwner = 0;
        this.videoLoading = false;
        this.videoError = null;
    }

    void videoStatus(long owner, long revision, boolean loading, boolean failed) {
        if (owner != this.videoOwner || revision != this.videoRevision) return;
        this.videoLoading = loading;
        this.videoError = failed ? PlaybackService.failure("video", this.current == null ? null : this.current.name) : null;
    }

    void releaseVideo(long owner, long revision, boolean closed) {
        if (owner != this.videoOwner || revision != this.videoRevision) return;
        this.videoOwner = 0;
        this.videoLoading = false;
        this.videoError = null;
        if (closed) this.videoRequested = false;
    }

    void registerRelink(MediaFile file) {
        this.files.put(file.id,file);
        this.remember(java.util.Collections.singletonList(file));
        this.controls.refresh();
    }

    void openUris(List<Uri> uris, Runnable finished) {
        this.dismissResumption(false);
        this.cancelYouTube();
        this.cancelFileRead();
        CancellationSignal read = new CancellationSignal();
        this.pendingRead = read;
        long version = ++this.selectionVersion;
        this.openingFile = true;
        this.openingFileId = null;
        this.selectionAutoplay = true;
        this.controls.refresh();
        this.fileWorker.execute(() -> {
            ArrayList<MediaFile> accepted = new ArrayList<>();
            JSObject firstError = null;
            for (Uri uri : uris) {
                if (read.isCanceled()) break;
                try { accepted.add(MediaFile.read(this.getContentResolver(), uri, this.types, read)); }
                catch (Exception failure) {
                    Log.e("Shravanam", "Cannot open Android media", failure);
                    if (firstError == null) firstError = PlaybackService.failure(failure instanceof SecurityException ? "access" : failure instanceof MediaFile.UnsupportedFormat ? "format" : "open", failure instanceof MediaFile.UnsupportedFormat ? failure.getMessage() : null);
                }
            }
            JSObject importError = firstError;
            this.handler.post(() -> {
                if (this.destroyed) return;
                try {
                    if (version != this.selectionVersion) return;
                    if (this.pendingRead == read) this.pendingRead = null;
                    this.openingFile = false;
                    for (MediaFile file : accepted) this.files.put(file.id, file);
                    if (!accepted.isEmpty()) { this.remember(accepted); this.select(accepted.get(0).id, this.selectionAutoplay); }
                    if (importError != null) this.error = importError;
                    if (accepted.isEmpty()) this.failResumption("open", null);
                    this.controls.refresh();
                } catch (RuntimeException failure) {
                    Log.e("Shravanam", "Cannot start selected media", failure);
                    this.error = PlaybackService.failure("play", this.current == null ? null : this.current.name);
                } finally { finished.run(); }
            });
        });
    }

    private void remember(List<MediaFile> entries) {
        boolean youtube = entries.get(0).online();
        ArrayList<MediaFile> recents = youtube ? this.recentLinks : this.recent;
        ArrayList<MediaFile> ordered = new ArrayList<>();
        ArrayList<MediaFile> candidates = new ArrayList<>(entries);
        candidates.addAll(recents);
        for (MediaFile file : candidates) {
            boolean duplicate = false;
            for (MediaFile existing : ordered) if (existing.uri.equals(file.uri)) duplicate = true;
            if (!duplicate) ordered.add(file);
            if (ordered.size() == 20) break;
        }
        recents.clear();
        recents.addAll(ordered);
        JSONArray saved = new JSONArray();
        for (MediaFile file : recents) saved.put(file.stored());
        this.settings.edit().putString(youtube ? "recent-youtube" : "recent", saved.toString()).apply();
    }

    private void openRecent(String id, boolean automatic) { this.openRecent(id, automatic, null); }

    private void openRecent(String id, boolean automatic, Long start) {
        MediaFile selected = null;
        for (MediaFile file : this.recent) if (file.id.equals(id)) { selected = file; break; }
        for (MediaFile file : this.recentLinks) if (file.id.equals(id)) { selected = file; break; }
        if (selected == null) { MediaFile saved = SavedPlayback.last(this.settings); if (saved != null && saved.id.equals(id)) selected = saved; }
        if (selected == null) return;
        if (selected.online()) { this.openYouTube(selected.uri.toString(), !automatic, start); return; }
        this.cancelYouTube();
        this.cancelFileRead();
        CancellationSignal read = new CancellationSignal();
        this.pendingRead = read;
        MediaFile saved = selected;
        long version = ++this.selectionVersion;
        this.openingFile = true;
        this.openingFileId = saved.id;
        this.selectionAutoplay = !automatic;
        this.controls.refresh();
        this.fileWorker.execute(() -> {
            MediaFile opened = null;
            JSObject failure = null;
            try {
                opened = MediaFile.read(this.getContentResolver(), saved.uri, this.types, read);
                if (!opened.id.equals(saved.id)) { opened = null; failure = PlaybackService.failure("changed-file", saved.name); }
            } catch (Exception error) {
                Log.e("Shravanam", "Cannot reopen recent Android file", error);
                failure = PlaybackService.failure(error instanceof SecurityException ? "access" : "open", saved.name);
            }
            MediaFile file = opened;
            JSObject openError = failure;
            this.handler.post(() -> {
                if (this.destroyed || version != this.selectionVersion) return;
                if (this.pendingRead == read) this.pendingRead = null;
                this.openingFile = false;
                if (file == null) { this.error = openError; this.controls.refresh(); this.failResumption(openError.getString("code", "open"), saved.name); return; }
                try { this.files.put(file.id, file); this.select(file.id, this.selectionAutoplay, start); }
                catch (RuntimeException error) { Log.e("Shravanam", "Cannot restore Android playback", error); this.error = PlaybackService.failure("play", file.name); this.failResumption("play", file.name); }
            });
        });
    }

    private void select(String id, boolean autoplay) { this.select(id, autoplay, null); }

    private void select(String id, boolean autoplay, Long start) {
        MediaFile file = this.files.get(id);
        if (file == null) return;
        if (file.online()) { this.openYouTube(file.uri.toString(), autoplay, start); return; }
        if (!file.kind.equals("video") && this.videoRequested) this.requestVideo(false);
        this.cancelYouTube();
        this.cancelFileRead();
        this.saveProgress();
        this.error = null;
        long position = start != null ? start : Math.max(0, this.settings.getLong("position." + id, 0));
        MediaItem item = new MediaItem.Builder().setMediaId(id).setUri(file.uri).setMediaMetadata(this.metadata(file)).build();
        this.changingMedia = true;
        try {
            this.player.pause();
            this.current = file;
            this.offlineDownload = "";
            this.player.setMediaItem(item, position);
            this.applyAudioRate();
            this.settings.edit().putString("last-media", file.id).apply();
            this.queue.forgetSavedPlaylist();
            this.player.prepare();
            if (autoplay) this.player.play();
        } finally { this.changingMedia = false; }
        this.acceptedResumption(file);
        this.remember(java.util.Collections.singletonList(file));
    }

    private void cancelYouTube() {
        if (this.youtubeTask != null) this.youtubeTask.cancel(true);
        this.youtubeTask = null;
        if (this.youtubeTimeout != null) this.handler.removeCallbacks(this.youtubeTimeout);
        this.youtubeTimeout = null;
        this.resolvingYouTube = false;
        this.youtubeSelectionId = null;
        this.youtubeSeekPosition = null;
        if (this.controls != null) this.controls.refresh();
    }

    private void reopenCurrentYouTube(boolean autoplay, long resume, String offlineCopy) {
        boolean preserveQueue = this.queue.hasPlaylist();
        this.openYouTube(this.current.uri.toString(), autoplay, resume, offlineCopy);
        if (preserveQueue) this.queue.playlistVersion = this.selectionVersion;
    }

    /** Opens an online recording from a link, card, queue or the next recording. Reopening the stream of the same recording does not come here. */
    private void openYouTube(String input, boolean autoplay, Long resume) { this.openYouTube(input, autoplay, resume, null); this.caching.armAudioSave(input); }

    void openDownload(OfflineDownloads.Copy copy, boolean watch) {
        this.dismissResumption(false);
        this.requestVideo(watch && copy.video);
        this.openYouTube(copy.url, true, null, copy.id);
    }

    // Site recordings play as audio: a checked downloaded copy first, otherwise the media found on their page.
    private void openSite(String input, boolean autoplay, Long resume, String preferredDownload) {
        // Only an interface command that starts playback opens a link that the person chose; then an unknown site may ask
        // yt-dlp once. Paused restoration, queue advance and headset resumption never do.
        boolean fallback = this.interfaceCommand && autoplay && preferredDownload == null;
        String shownInput = input == null ? "" : input.substring(0, Math.min(200, input.length()));
        this.cancelYouTube();
        this.cancelFileRead();
        if (this.videoRequested) this.requestVideo(false);
        long version = ++this.selectionVersion;
        this.openingFile = false;
        this.resolvingYouTube = true;
        this.preload.cancelPreload();
        this.selectionAutoplay = autoplay;
        this.error = null;
        this.controls.refresh();
        String processId = "shravanam-site-" + youtubeJobs.incrementAndGet();
        this.youtubeTask = this.youtubeWorker.submit(() -> {
            SiteMedia.Source source = null;
            try {
                source = SiteMedia.parse(this, input);
                SiteMedia.Source found = source;
                if (found == null) { this.handler.post(() -> { if (this.destroyed || version != this.selectionVersion) return; this.cancelYouTube(); this.error = PlaybackService.failure("youtube-link", shownInput); this.failResumption("youtube-link", shownInput); }); return; }
                this.handler.post(() -> {
                    if (this.destroyed || version != this.selectionVersion) return;
                    this.youtubeSelectionId = found.id;
                    MediaFile shown = this.shownMedia();
                    if (shown != null && found.id.equals(shown.id)) this.youtubeSeekPosition = resume;
                });
                OfflineDownloads.Copy foundCopy = null;
                try { foundCopy = OfflineDownloads.get(this).ready(found.id, false, preferredDownload); }
                catch (java.io.IOException failure) { if (preferredDownload != null) throw failure; PlaybackDiagnostics.record("offline.index.failed", "Streaming remains available", failure); }
                if (preferredDownload != null && foundCopy == null) throw new SiteMedia.Failure("missing");
                final OfflineDownloads.Copy local = foundCopy;
                MediaCache.Saved complete = local == null ? MediaCache.saved(this, found.id, true) : null, part = null;
                SiteMedia.Stream resolved = null;
                if (local == null && complete == null) {
                    try { resolved = SiteMedia.resolve(this, found, () -> Thread.currentThread().isInterrupted(), fallback); MediaCache.describe(this, MediaCache.siteKey(found.id), resolved.title); }
                    catch (Exception failure) { part = failure instanceof InterruptedException ? null : MediaCache.saved(this, found.id, false); if (part == null) throw failure; PlaybackDiagnostics.record("site.audio.saved", processId + " plays the cached part", failure); }
                }
                final MediaCache.Saved saved = complete != null ? complete : part;
                final SiteMedia.Stream stream = resolved;
                this.handler.post(() -> {
                    if (this.destroyed || version != this.selectionVersion) return;
                    boolean play = this.selectionAutoplay;
                    Long requestedSeek = this.youtubeSeekPosition;
                    this.cancelYouTube();
                    MediaFile previous = this.files.get(found.id);
                    MediaFile file = MediaFile.site(found, previous != null ? previous.name : local != null ? local.title : saved != null ? saved.title : stream.title, "audio");
                    this.insecureSourceId = stream != null && stream.insecure ? file.id : null;
                    try {
                        this.saveProgress();
                        this.changingMedia = true;
                        this.player.pause();
                        this.current = file;
                        this.openedDownload(local);
                        this.caching.cacheHeaders = null; this.caching.cacheFillId = null; this.caching.cacheKey = null; this.caching.cacheWriting = false;
                        this.files.put(file.id, file);
                        // Site audio uses the same shared cache as YouTube: a download of this recording fills the key that playback reads.
                        String key = local == null ? MediaCache.siteKey(found.id) : null;
                        MediaItem item = new MediaItem.Builder().setMediaId(file.id).setUri(local != null ? Uri.fromFile(local.file) : saved != null ? Uri.parse("shravanam-cache://" + file.id) : Uri.parse(stream.url)).setCustomCacheKey(key).setMediaMetadata(this.metadata(file)).build();
                        long start = requestedSeek != null ? requestedSeek : resume != null ? resume : Math.max(0, this.settings.getLong("position." + file.id, 0));
                        if (local != null) this.player.setMediaItem(item, start);
                        else if (saved != null) ((ExoPlayer) this.player).setMediaSource(this.caching.savedAudioSource(item, key, found.id), start);
                        else {
                            ((ExoPlayer) this.player).setMediaSource(this.caching.cachedAudioSource(item, stream.headers, "site.audio", key, found.id), start);
                        }
                        this.applyAudioRate();
                        PlaybackDiagnostics.record("site.audio.prepare", processId + " native source accepted at " + start + "ms");
                        this.player.prepare();
                        this.settings.edit().putString("last-media", file.id).apply();
                        this.queue.forgetSavedPlaylist();
                        this.remember(java.util.Collections.singletonList(file));
                        if (play) this.player.play();
                        this.acceptedResumption(file);
                    } catch (java.io.IOException | RuntimeException failure) { PlaybackDiagnostics.record("site.audio.prepare.failed", processId, failure); this.error = PlaybackService.failure("site-format", Uri.parse(found.url).getHost()); this.failResumption("site-format", Uri.parse(found.url).getHost()); }
                    finally { this.changingMedia = false; this.finishResumeNotification(); }
                });
            } catch (Exception failure) {
                String host = source == null ? shownInput : Uri.parse(source.url).getHost();
                String code = preferredDownload != null ? "offline" : "site-" + (failure instanceof SiteMedia.Failure ? ((SiteMedia.Failure) failure).code : failure instanceof java.io.IOException ? "network" : "format");
                this.handler.post(() -> {
                    if (this.destroyed || version != this.selectionVersion) return;
                    this.cancelYouTube();
                    PlaybackDiagnostics.record("site.audio.resolve.failed", processId + " " + code, failure);
                    this.error = PlaybackService.failure(code, host);
                    this.failResumption(code, host);
                });
            }
        });
        this.youtubeTimeout = () -> {
            if (this.destroyed || version != this.selectionVersion || !this.resolvingYouTube) return;
            PlaybackDiagnostics.record("site.audio.timeout", processId + " page reading exceeded 60s; work cancelled");
            ++this.selectionVersion;
            this.cancelYouTube();
            this.error = PlaybackService.failure("site-network", Uri.parse(input).getHost());
            this.failResumption("site-network", Uri.parse(input).getHost());
        };
        this.handler.postDelayed(this.youtubeTimeout, 60000);
    }

    private void openYouTube(String input, boolean autoplay, Long resume, String preferredDownload) {
        YouTubeSource source;
        try { source = YouTubeSource.parse(input); }
        catch (IllegalArgumentException failure) {
            // Site links may be pasted as http://; the site policy opens the same HTTPS address.
            if (input != null && SourceBrowserUrl.upgrade(input.trim()).startsWith("https://")) { this.openSite(input.trim(), autoplay, resume, preferredDownload); return; }
            this.error = PlaybackService.failure("youtube-link", input == null ? "" : input.substring(0, Math.min(200, input.length()))); return;
        }
        this.cancelYouTube();
        this.cancelFileRead();
        long version = ++this.selectionVersion;
        this.openingFile = false;
        this.resolvingYouTube = true;
        // The worker runs one job at a time: a preload of another recording must not hold this one back.
        if (!source.id.equals(this.preload.preloadId)) this.preload.cancelPreload();
        this.youtubeSelectionId = source.id;
        MediaFile shown = this.shownMedia();
        if (shown != null && source.id.equals(shown.id)) this.youtubeSeekPosition = resume;
        this.selectionAutoplay = autoplay;
        this.error = null;
        this.controls.refresh();
        long position = resume != null ? resume : source.start != null ? source.start : Math.max(0, this.settings.getLong("position." + source.id, 0));
        boolean followCurrentClock = resume == null && source.start == null && this.current != null && source.id.equals(this.current.id) && this.player.getPlayerError() == null;
        String processId = "shravanam-youtube-" + youtubeJobs.incrementAndGet();
        PlaybackDiagnostics.record("youtube.audio.open", processId + " autoplay=" + autoplay + " positionMs=" + position);
        this.youtubeTask = this.youtubeWorker.submit(() -> {
            try {
                OfflineDownloads.Copy found = null;
                try { found = OfflineDownloads.get(this).ready(source.id, false, preferredDownload); }
                catch (java.io.IOException failure) { if (preferredDownload != null) throw failure; PlaybackDiagnostics.record("offline.index.failed", "Streaming remains available", failure); }
                final OfflineDownloads.Copy local = found;
                if (preferredDownload != null && local == null) throw new java.io.IOException("The offline file is missing. Download it again.");
                MediaCache.Saved complete = local == null ? MediaCache.saved(this, source.videoId, true) : null, part = null;
                YouTubeResolver.Stream resolved = complete != null ? null : this.preload.takePrepared(source.id);
                if (local == null && complete == null) {
                    try { if (resolved == null) resolved = YouTubeResolver.resolve(this, source, processId); MediaCache.describe(this, MediaCache.key(source.videoId, resolved), resolved.title); }
                    catch (Exception failure) { part = failure instanceof InterruptedException ? null : MediaCache.saved(this, source.videoId, false); if (part == null) throw failure; PlaybackDiagnostics.record("youtube.audio.saved", processId + " plays the cached part", failure); }
                }
                final MediaCache.Saved saved = complete != null ? complete : part;
                final YouTubeResolver.Stream stream = resolved;
                this.handler.post(() -> {
                    if (this.destroyed || version != this.selectionVersion) return;
                    boolean play = this.selectionAutoplay;
                    Long requestedSeek = this.youtubeSeekPosition;
                    this.cancelYouTube();
                    this.preload.cancelPreload();
                    MediaFile file = MediaFile.youtube(source, local != null ? local.title : saved != null ? saved.title : stream.title);
                    try {
                        this.saveProgress();
                        this.changingMedia = true;
                        this.player.pause();
                        this.current = file;
                        this.openedDownload(local);
                        this.files.put(file.id, file);
                        String key = local != null ? null : saved != null ? saved.key : MediaCache.key(source.videoId, stream);
                        MediaItem item = new MediaItem.Builder().setMediaId(file.id).setUri(local != null ? Uri.fromFile(local.file) : saved != null ? Uri.parse("shravanam-cache://" + file.id) : Uri.parse(stream.url)).setCustomCacheKey(key).setMediaMetadata(this.metadata(file)).build();
                        long start = followCurrentClock ? Math.max(0, this.player.getCurrentPosition()) : position;
                        if (requestedSeek != null) start = requestedSeek;
                        if (local != null) { this.caching.cacheHeaders = null; this.caching.cacheFillId = null; this.caching.cacheKey = null; this.caching.cacheWriting = false; this.player.setMediaItem(item, start); }
                        else if (saved != null) ((ExoPlayer) this.player).setMediaSource(this.caching.savedAudioSource(item, key, source.videoId), start);
                        else {
                            MediaCache.remember(source.videoId, stream);
                            ((ExoPlayer) this.player).setMediaSource(this.caching.cachedAudioSource(item, stream.headers, "youtube.audio", key, source.videoId), start);
                        }
                        this.applyAudioRate();
                        PlaybackDiagnostics.record(local == null ? "youtube.audio.prepare" : "offline.audio.prepare", processId + " native source accepted at " + start + "ms");
                        this.player.prepare();
                        this.settings.edit().putString("last-media", file.id).apply();
                        this.queue.forgetSavedPlaylist();
                        this.remember(java.util.Collections.singletonList(file));
                        if (play) this.player.play();
                        this.acceptedResumption(file);
                    } catch (java.io.IOException | RuntimeException failure) { PlaybackDiagnostics.record("youtube.audio.prepare.failed", processId, failure); this.error = PlaybackService.failure("youtube", source.url); this.failResumption("youtube", source.url); }
                    finally { this.changingMedia = false; this.finishResumeNotification(); }
                });
            } catch (Exception failure) {
                this.handler.post(() -> {
                    if (this.destroyed || version != this.selectionVersion) return;
                    this.cancelYouTube();
                    PlaybackDiagnostics.record("youtube.audio.resolve.failed", processId, failure);
                    Log.e("Shravanam", "Cannot resolve YouTube audio");
                    String code = preferredDownload != null ? "offline" : failure instanceof YouTubeResolver.UnsupportedLive ? "youtube-live" : YouTubeResolver.offline(failure) ? "youtube-network" : failure instanceof YouTubeResolver.UnavailableStream && ((YouTubeResolver.UnavailableStream) failure).refused ? "youtube-refused" : "youtube";
                    this.error = PlaybackService.failure(code, source.url);
                    this.failResumption(code, source.url);
                });
            }
        });
        this.youtubeTimeout = () -> {
            if (this.destroyed || version != this.selectionVersion || !this.resolvingYouTube) return;
            PlaybackDiagnostics.record("youtube.audio.timeout", processId + " resolution exceeded 60s; work cancelled");
            ++this.selectionVersion;
            this.cancelYouTube();
            this.error = PlaybackService.failure("youtube", source.url);
            this.failResumption("youtube", source.url);
        };
        this.handler.postDelayed(this.youtubeTimeout, 60000);
    }

    boolean interfaceCommand;

    void command(JSObject command) {
        this.interfaceCommand = true;
        try { this.handleInterfaceCommand(command); }
        finally { this.interfaceCommand = false; }
    }

    private void handleInterfaceCommand(JSObject command) {
        if (command == null) throw new IllegalArgumentException("Missing playback command");
        String type = command.getString("type", "");
        if (this.loops.noisePreview != null && java.util.Arrays.asList("select", "recent", "open-youtube", "toggle", "pause", "seek", "speed", "tape-rate", "audio-effects", "audio-loop", "ab-loop", "ab-loop-set", "audio-noise-learn").contains(type)) this.loops.finishNoisePreview(false);
        if (!type.equals("toggle") && !type.equals("pause") && !type.equals("seek")) this.userActivity("button");
        switch (type) {
            case "open-youtube":
                String url = command.getString("url", "");
                // Other HTTPS links are checked by the packaged site parsers on the worker.
                try { YouTubeSource.parse(url); }
                catch (IllegalArgumentException failure) { if (!SourceBrowserUrl.upgrade(url.trim()).startsWith("https://")) { this.error = PlaybackService.failure("youtube-link", url.substring(0, Math.min(200, url.length()))); break; } }
                this.dismissResumption(false);
                if (command.has("audioOnly")) {
                    if (!(command.opt("audioOnly") instanceof Boolean)) throw new IllegalArgumentException("Invalid playback mode");
                    this.requestVideo(!command.getBool("audioOnly"));
                }
                this.openYouTube(url, true, null);
                break;
            case "audio-only":
                if (!(command.opt("value") instanceof Boolean)) throw new IllegalArgumentException("Invalid playback mode");
                boolean audioOnly = command.getBool("value");
                if (!audioOnly && this.current != null && !this.current.kind.equals("video")) { this.videoError = PlaybackService.failure("video", this.current.name); break; }
                this.requestVideo(!audioOnly);
                break;
            case "select":
                String id = command.getString("id", "");
                if (!this.files.containsKey(id)) break;
                this.dismissResumption(false);
                ++this.selectionVersion;
                this.openingFile = false;
                this.select(id, true);
                break;
            case "recent":
                String recentId = command.getString("id", "");
                if (this.recent.stream().noneMatch(file -> file.id.equals(recentId)) && this.recentLinks.stream().noneMatch(file -> file.id.equals(recentId))) break;
                this.dismissResumption(false);
                this.openRecent(recentId, false);
                break;
            case "toggle":
                if (!this.paused()) this.controls.pause();
                else this.controls.play();
                break;
            case "pause":
                if (!(command.opt("value") instanceof Boolean)) throw new IllegalArgumentException("Invalid pause value");
                if (command.getBool("value")) this.controls.pause(); else this.controls.play();
                break;
            case "seek": this.seekTo((long) (PlaybackService.number(command, "time", 0, Long.MAX_VALUE / 1000.0) * 1000)); break;
            case "speed":
                this.listeningSpeed = (float) PlaybackService.number(command, "value", 0.25, 3);
                this.applyAudioRate();
                break;
            case "stream-cache": case "cache-days": case "trash-days": case "clear-cache": StorageCleanup.command(this, command); break;
            case "cover-quality": { String quality = command.optString("value"); if (!YouTubeLibraryMetadata.validQuality(quality)) throw new IllegalArgumentException("Invalid cover quality"); ProfileData.edit("covers", false, java.util.Collections.singletonMap("Quality", quality)); break; }
            case "audio-effects": {
                String effectsId = command.getString("id", "");
                if (!effectsId.matches("[a-f0-9]{64}")) throw new IllegalArgumentException("Invalid effects recording");
                JSONObject value = command.optJSONObject("value");
                if (value == null) throw new IllegalArgumentException("Missing recording effects");
                try { this.recordingEffects.validateSettings(value); } catch (Exception failure) { throw new IllegalArgumentException("Invalid recording effects", failure); }
                this.settings.edit().putString("audio-effects." + effectsId, value.toString()).apply();
                if (this.current != null && effectsId.equals(this.current.id)) this.applyAudioRate();
                break;
            }
            case "audio-loop":
            case "audio-noise-learn": {
                if (this.current == null || !this.current.id.equals(command.getString("id", ""))) break;
                double start = PlaybackService.number(command, "start", 0, 10000000), end = PlaybackService.number(command, "end", 0.1, 10000030);
                if (end - start < 0.099 || end - start > 30 || this.player.getDuration() > 0 && end * 1000 > this.player.getDuration()) throw new IllegalArgumentException("Choose a 0.1 to 30 second sample inside the recording");
                boolean learning = "audio-noise-learn".equals(command.getString("type")), enabled = learning || command.optBoolean("enabled", false);
                if (!learning && !(command.opt("enabled") instanceof Boolean)) throw new IllegalArgumentException("Invalid loop state");
                this.handler.removeCallbacks(this.loops.audioLoopPoll);
                this.loops.clearAbLoop();
                if (learning) this.loops.noisePreview = new PlaybackLoops.NoisePreview(this.current.id, this.selectionVersion, this.player.getCurrentPosition(), !this.player.getPlayWhenReady(), this.loops.audioLoopStart, this.loops.audioLoopEnd);
                this.loops.audioLoopStart = enabled ? start : null; this.loops.audioLoopEnd = enabled ? end : null;
                if (enabled) { this.player.seekTo(Math.round(start * 1000)); if (learning) this.recordingEffects.learn(end - start); this.player.play(); this.handler.post(this.loops.audioLoopPoll); }
                break;
            }
            case "tape-rate":
                if (this.current == null || this.resuming != null || !this.current.id.equals(command.getString("id", ""))) break;
                double correction = PlaybackService.number(command, "value", TapeCorrection.MIN, TapeCorrection.MAX);
                if (correction != Math.rint(correction)) throw new IllegalArgumentException("Cassette correction requires a whole percent");
                String tapeKey = "tape-rate." + this.current.id;
                SharedPreferences.Editor edit = this.settings.edit();
                if (correction == TapeCorrection.NEUTRAL) edit.remove(tapeKey); else edit.putInt(tapeKey, (int) correction);
                edit.apply();
                this.applyAudioRate();
                break;
            case "intervals":
                double back = PlaybackService.number(command, "backward", 1, 600);
                double next = PlaybackService.number(command, "forward", 1, 600);
                if (back != Math.rint(back) || next != Math.rint(next)) throw new IllegalArgumentException("Seek intervals must be whole seconds");
                this.backward = (int) back;
                this.forward = (int) next;
                this.buttons.updateButtons();
                break;
            case "repeat": {
                Object value = this.mode(new JSObject().put("type", "repeat").put("value", command.opt("value")));
                if (!(value instanceof String)) throw new IllegalArgumentException("Invalid repeat mode");
                this.queue.setRepeat((String) value);
                break;
            }
            case "shuffle":
                if (!(command.opt("value") instanceof Boolean)) throw new IllegalArgumentException("Invalid shuffle value");
                this.queue.setShuffle(command.getBool("value"));
                break;
            case "preload-next":
                if (!(command.opt("value") instanceof Boolean)) throw new IllegalArgumentException("Invalid preload value");
                this.preload.preloadNext = command.getBool("value");
                this.settings.edit().putBoolean("preload-next", this.preload.preloadNext).apply();
                if (!this.preload.preloadNext) this.preload.cancelPreload();
                break;
            case "ab-loop":
                if (this.current != null && this.current.id.equals(command.getString("id", ""))) this.loops.toggleAbLoop();
                break;
            case "ab-loop-set":
                if (this.current != null && this.current.id.equals(command.getString("id", ""))) this.loops.setAbLoop(PlaybackService.number(command, "start", 0, 10000000), PlaybackService.number(command, "end", 0.1, 10000030));
                break;
            case "clip-fade":
                if (this.current != null && this.current.id.equals(command.getString("id", ""))) {
                    JSONObject fade = command.optJSONObject("value");
                    this.loops.setFade(fade == null ? null : new double[] { fade.optDouble("start", 0), fade.optDouble("end", 0), fade.optDouble("fadeIn", 0), fade.optDouble("fadeOut", 0) });
                }
                break;
            case "notification-buttons": {
                Object value = this.mode(new JSObject().put("type", "buttons").put("value", command.opt("value")));
                if (!(value instanceof JSONObject)) throw new IllegalArgumentException("Invalid notification buttons");
                this.buttons.notificationButtons = (JSONObject) value;
                this.settings.edit().putString("notification-buttons", value.toString()).apply();
                this.buttons.updateButtons();
                break;
            }
            default: throw new IllegalArgumentException("Unknown playback command");
        }
        this.saveProgress();
    }

    private static double number(JSObject command, String key, double minimum, double maximum) {
        Object value = command.opt(key);
        if (!(value instanceof Number)) throw new IllegalArgumentException("Missing numeric playback value");
        double number = ((Number) value).doubleValue();
        if (!Double.isFinite(number) || number < minimum || number > maximum) throw new IllegalArgumentException("Playback value is out of range");
        return number;
    }

    public static void interfaceActivity() {
        PlaybackService service = PlaybackService.instance;
        if (service == null) return;
        long now = android.os.SystemClock.elapsedRealtime();
        if (now - service.interactionAt < 250) return;
        service.interactionAt = now;
        service.userActivity("button");
    }

    void userActivity(String kind) { this.userActivity(new JSObject().put("type", "activity").put("kind", kind)); }

    private void sampleSystemActivity(boolean reportScreen) {
        AudioManager audio = (AudioManager) this.getSystemService(Context.AUDIO_SERVICE);
        PowerManager power = (PowerManager) this.getSystemService(Context.POWER_SERVICE);
        KeyguardManager keyguard = (KeyguardManager) this.getSystemService(Context.KEYGUARD_SERVICE);
        DisplayManager displays = (DisplayManager) this.getSystemService(Context.DISPLAY_SERVICE);
        Display display = displays == null ? null : displays.getDisplay(Display.DEFAULT_DISPLAY);
        String volumes = audio == null ? null : audio.getStreamVolume(AudioManager.STREAM_MUSIC) + ":" + audio.getStreamVolume(AudioManager.STREAM_RING) + ":" + audio.getStreamVolume(AudioManager.STREAM_ALARM) + ":" + audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION) + ":" + audio.getStreamVolume(AudioManager.STREAM_VOICE_CALL) + ":" + audio.getStreamVolume(AudioManager.STREAM_SYSTEM);
        Boolean interactive = power == null ? null : power.isInteractive();
        Boolean locked = keyguard == null ? null : keyguard.isKeyguardLocked();
        Integer displayState = display == null ? null : display.getState();
        boolean volumeChanged = this.systemVolumes != null && volumes != null && !volumes.equals(this.systemVolumes);
        boolean screenChanged = this.systemInteractive != null && (!Objects.equals(interactive, this.systemInteractive) || !Objects.equals(locked, this.systemKeyguard) || !Objects.equals(displayState, this.systemDisplayState));
        this.systemVolumes = volumes;
        this.systemInteractive = interactive;
        this.systemKeyguard = locked;
        this.systemDisplayState = displayState;
        boolean displayAsleep = displayState != null && (displayState == Display.STATE_OFF || displayState == Display.STATE_DOZE || displayState == Display.STATE_DOZE_SUSPEND);
        this.systemScreenLocked = interactive == null || locked == null || displayState == null || displayState == Display.STATE_UNKNOWN ? null : !interactive && locked && displayAsleep;
        if (volumeChanged) this.userActivity("volume");
        if (reportScreen && screenChanged) this.userActivity("screen");
    }

    private void userSeek(long position, long from) {
        this.userActivity(new JSObject().put("type", "activity").put("kind", position < from ? "rewind" : "seek").put("time", Math.max(0, position) / 1000.0).put("from", from / 1000.0));
    }

    void userActivity(JSObject activity) {
        if (this.destroyed || this.automaticAction || this.changingMedia) return;
        if (this.settings != null) this.settings.edit().putLong("activityRevision", this.settings.getLong("activityRevision", 0) + 1).apply();
        if (this.sleepTimer == null || this.sleepTimer.effectsActive()) return;
        String activityKind = activity.optString("kind");
        if (this.loops.noisePreview != null && ("pause".equals(activityKind) || "seek".equals(activityKind) || "rewind".equals(activityKind))) this.loops.finishNoisePreview(false);
        try {
            this.sleepTimer.command(activity);
            String kind = activity.optString("kind");
            if ("volume".equals(kind) || "screen".equals(kind)) PlaybackDiagnostics.record("sleep.activity", "kind=" + kind + " phase=" + this.sleepTimer.snapshot().optString("phase") + " locked=" + this.systemScreenLocked + " display=" + this.systemDisplayState);
        }
        catch (Exception failure) { PlaybackDiagnostics.record("sleep.activity.failed", "Cannot update the sleep timer", failure); }
    }

    boolean mediaKey(KeyEvent key) {
        if (key == null) return false;
        int code = key.getKeyCode();
        boolean toggle = code == KeyEvent.KEYCODE_HEADSETHOOK || code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
        if (toggle) {
            if (key.getAction() != KeyEvent.ACTION_DOWN || key.getRepeatCount() != 0) return true;
            this.userActivity("button");
            if (this.headsetSingle != null) {
                this.handler.removeCallbacks(this.headsetSingle);
                this.headsetSingle = null;
                this.seekBy(-this.backward * 1000L);
            } else {
                long selection = this.selectionVersion;
                this.headsetSingle = () -> {
                    this.headsetSingle = null;
                    if (!this.destroyed && selection == this.selectionVersion) { if (this.paused()) this.controls.play(); else this.controls.pause(); }
                };
                this.handler.postDelayed(this.headsetSingle, 300);
            }
            return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_NEXT) {
            if (key.getAction() == KeyEvent.ACTION_DOWN && key.getRepeatCount() == 0) this.seekBy(-this.backward * 1000L);
            return true;
        }
        if (key.getAction() == KeyEvent.ACTION_DOWN && key.getRepeatCount() == 0) this.userActivity("button");
        return false;
    }

    private long sleepResumePosition(MediaFile file, long position) {
        if (this.sleepTimer == null || file == null) return position;
        try { return Math.max(0, Math.round(this.sleepTimer.resumePosition(file.id, position / 1000.0) * 1000)); }
        catch (Exception failure) { PlaybackDiagnostics.record("sleep.resume.failed", "Cannot restore the sleep position", failure); return position; }
    }

    private JSObject sleepContext() {
        MediaFile owner = this.resuming != null ? this.resuming : this.current;
        JSObject context = new JSObject().put("mediaId", owner == null ? JSONObject.NULL : owner.id)
            .put("time", (this.resuming != null ? this.resumePosition : Math.max(0, this.player.getCurrentPosition())) / 1000.0).put("playing", this.resuming == null && this.player.isPlaying())
            .put("volume", this.loops.volume() * 100).put("available", this.resuming == null && !this.openingMedia() && this.player.getPlaybackState() == Player.STATE_READY);
        if (this.systemScreenLocked != null) context.put("screenLocked", this.systemScreenLocked);
        return context;
    }

    void sleepCommand(JSObject command) throws Exception {
        if (this.sleepTimer == null) throw new IllegalStateException("Cannot load the packaged sleep timer");
        this.sleepTimer.command(command);
    }

    JSObject snapshot() {
        JSArray items = new JSArray();
        for (MediaFile file : this.files.values()) items.put(file.snapshot());
        JSArray recent = new JSArray();
        for (MediaFile file : this.recent) recent.put(file.snapshot());
        JSArray recentLinks = new JSArray();
        for (MediaFile file : this.recentLinks) recentLinks.put(file.snapshot());
        MediaFile shown = this.shownMedia();
        long duration = this.resuming != null ? SavedPlayback.duration(this.settings, this.resuming) : this.player.getDuration();
        return new JSObject().put("items", items).put("recent", recent).put("recentLinks", recentLinks).put("playlistQueueSupported", true).put("manualQueueSupported", true).put("playlistQueueEditingSupported", true).put("playlistQueueRevision", this.queue.playlistRevision()).put("playlistQueue", this.queue.playlistSnapshot()).put("youtubeSupported", true).put("currentId", this.resuming != null ? this.resuming.id : this.current == null ? JSONObject.NULL : this.current.id)
            .put("audioEffectsSupported", true).put("audioAuditionReady", this.current != null && this.player.getPlaybackState() != Player.STATE_IDLE).put("audioEffects", this.audioEffects(this.resuming != null ? this.resuming : this.current)).put("audioLoop", this.loops.audioLoopStart == null ? JSONObject.NULL : new JSObject().put("start", this.loops.audioLoopStart).put("end", this.loops.audioLoopEnd)).put("noiseLearning", this.recordingEffects.learning()).put("noiseLearnedDb", this.recordingEffects.learnedDb() == null ? JSONObject.NULL : this.recordingEffects.learnedDb()).put("noiseLearnedProfile", this.recordingEffects.learnedProfile() == null ? JSONObject.NULL : this.recordingEffects.learnedProfile()).put("librarySupported", true).put("videoSupported", true).put("sourceBrowserSupported", true).put("sourceScriptsSupported", true).put("dataFolderSupported", true).put("backgroundWorkSupported", true).put("downloadsSupported", true).put("offline", !this.offlineDownload.isEmpty()).put("cachedStreams", MediaCache.streams(this.caching.cacheKey, this.current != null && this.current.online() ? this.current.uri.toString() : "", this.caching.cacheWriting && this.player.isLoading())).put("diagnosticsSupported", PlaybackDiagnostics.enabled(this)).put("audioOnly", !this.videoRequested).put("streamCache", StorageCleanup.cacheState(this)).put("trashDays", StorageCleanup.trashDays()).put("coverQuality", YouTubeLibraryMetadata.coverQuality())
            .put("sourceUrl", shown != null && shown.online() ? shown.uri.toString() : "")
            .put("videoLoading", this.videoLoading).put("videoError", this.videoError == null ? JSONObject.NULL : this.videoError).put("insecureSource", this.current != null && this.current.id.equals(this.insecureSourceId))
            .put("time", this.seekBasePosition() / 1000.0).put("duration", duration > 0 ? duration / 1000.0 : 0)
            .put("sleep", this.sleepTimer == null ? null : this.sleepTimer.snapshot()).put("paused", this.paused())
            .put("loading", this.openingFile || this.resolvingYouTube || this.player.getPlaybackState() == Player.STATE_BUFFERING).put("speed", PlaybackService.steppedSpeed(this.listeningSpeed)).put("tapeRate", this.tapeRate(this.resuming != null ? this.resuming : this.current))
            .put("openingId", this.resolvingYouTube && this.youtubeSelectionId != null ? this.youtubeSelectionId : this.openingFile && this.openingFileId != null ? this.openingFileId : JSONObject.NULL).put("preloadNext", this.preload.preloadNext)
            .put("repeat", this.queue.repeat).put("shuffle", this.queue.shuffle).put("abLoop", this.loops.abLoop()).put("clipFadeSupported", true).put("notificationButtons", this.buttons.notificationButtons())
            .put("backward", this.backward).put("forward", this.forward).put("error", this.error == null ? JSONObject.NULL : this.error);
    }

    void saveProgress() { this.saveProgress(false); }
    /** Safe to read on any thread. */
    boolean playing() { return this.playbackRequested; }

    void openLibraryTarget(JSObject values) {
        Long start = values.has("time") ? (long) (number(values, "time", 0, Long.MAX_VALUE / 1000.0) * 1000) : null;
        if (values.has("url")) {
            String requested = values.getString("url", "");
            String url = SiteMedia.storedUrl(requested) ? requested : YouTubeSource.parse(requested).url;
            this.dismissResumption(false);
            this.openYouTube(url, true, start);
        } else {
            String key = values.getString("key", "");
            if (!this.files.containsKey(key) && this.recent.stream().noneMatch(file -> file.id.equals(key))) throw new IllegalArgumentException("Select this file again");
            this.dismissResumption(false);
            ++this.selectionVersion;
            if (this.files.containsKey(key)) this.select(key, true, start); else this.openRecent(key, false, start);
        }
    }

    JSObject libraryFacts() throws Exception {
        this.saveProgress();
        LinkedHashMap<String, MediaFile> known = new LinkedHashMap<>();
        for (MediaFile file : this.recent) known.put(file.id, file);
        for (MediaFile file : this.recentLinks) known.put(file.id, file);
        known.putAll(this.files);
        if (this.current != null) known.put(this.current.id, this.current);
        JSArray items = new JSArray();
        JSArray bookmarks = new JSArray();
        for (MediaFile file : known.values()) {
            JSObject descriptor = file.portable().put("position", this.settings.getLong("position." + file.id, 0) / 1000.0)
                .put("duration", this.settings.getLong("duration." + file.id, 0) / 1000.0).put("completed", this.settings.getBoolean("ended." + file.id, false));
            items.put(descriptor);
            JSONArray markers = this.sleepTimer == null ? new JSONArray() : this.sleepTimer.bookmarks(file.id);
            for (int idx = 0; idx < markers.length(); idx++) bookmarks.put(new JSObject().put("file", descriptor).put("marker", markers.getJSONObject(idx)));
        }
        JSArray history = new JSArray();
        for (Object span : this.listeningLog.getAll().values()) if (span instanceof String) history.put(new JSONObject((String) span));
        return new JSObject().put("revision", "r" + this.settings.getLong("activityRevision", 0)).put("currentId", this.resuming != null ? this.resuming.id : this.current == null ? JSONObject.NULL : this.current.id).put("files", items).put("history", history).put("bookmarks", bookmarks)
            .put("settings", new JSObject().put("speed", PlaybackService.steppedSpeed(this.listeningSpeed)).put("backward", this.backward).put("forward", this.forward));
    }

    void acknowledgeHistory(JSONObject records) throws Exception {
        SharedPreferences.Editor edit = this.listeningLog.edit();
        for (java.util.Iterator<String> keys = records.keys(); keys.hasNext();) {
            String id = keys.next();
            String current = this.listeningLog.getString(id, null);
            if (current != null && new JSONObject(current).getJSONObject("value").getLong("endedAt") == records.getLong(id)) edit.remove(id);
        }
        edit.apply();
    }

    boolean canApplyLibraryValues() { return !this.openingMedia() && !this.resumeForeground && !this.selectionAutoplay && !this.resumePlayRequested && !this.player.getPlayWhenReady(); }

    void applyLibraryValues(JSObject values) throws Exception {
        if (this.openingMedia() || this.resumeForeground) throw new IllegalStateException("Wait for the current media to open");
        JSONObject positions = values.getJSONObject("positions");
        JSObject settings = values.getJSObject("settings");
        SharedPreferences.Editor edit = this.settings.edit();
        for (java.util.Iterator<String> keys = positions.keys(); keys.hasNext();) {
            String key = keys.next();
            if (!key.matches("[a-f0-9]{64}")) throw new IllegalArgumentException("Invalid media id");
            JSONObject progress = positions.getJSONObject(key);
            double seconds = progress.getDouble("position");
            double duration = progress.getDouble("duration");
            if (!(seconds >= 0 && duration >= 0 && seconds <= Long.MAX_VALUE / 1000.0 && duration <= Long.MAX_VALUE / 1000.0)) throw new IllegalArgumentException("Invalid position");
            edit.putLong("position." + key, Math.round(seconds * 1000)).putLong("duration." + key, Math.round(duration * 1000)).putBoolean("ended." + key, progress.getBoolean("completed"));
        }
        if (settings != null) {
            float speed = (float) number(settings, "speed", 0.25, 3);
            int backward = (int) number(settings, "backward", 1, 600), forward = (int) number(settings, "forward", 1, 600);
            edit.putFloat("speed", speed).putInt("backward", backward).putInt("forward", forward);
        }
        if (!edit.commit()) throw new java.io.IOException("Cannot save playback data");
        if (this.resuming != null && positions.has(this.resuming.id)) { this.resumePosition = SavedPlayback.pausedPosition(this.settings, this.resuming); this.controls.refresh(); }
        if (settings != null) {
            this.listeningSpeed = this.settings.getFloat("speed", 1);
            this.backward = this.settings.getInt("backward", 15);
            this.forward = this.settings.getInt("forward", 30);
            this.applyAudioRate();
            this.buttons.updateButtons();
        }
        if (this.current != null && positions.has(this.current.id)) {
            long target = Math.round(positions.getJSONObject(this.current.id).getDouble("position") * 1000);
            this.changingMedia = true;
            try { this.controls.pause(); this.player.seekTo(target); }
            finally { this.changingMedia = false; }
        }
    }

    void saveProgress(boolean flush) {
        SharedPreferences.Editor edit = this.settings.edit().putFloat("speed", this.listeningSpeed).putInt("backward", this.backward).putInt("forward", this.forward);
        if (!this.changingMedia && this.current != null && this.player.getPlaybackState() != Player.STATE_IDLE && this.player.getPlayerError() == null) {
            long position = this.player.getPlaybackState() == Player.STATE_ENDED ? 0 : Math.max(0, this.player.getCurrentPosition());
            // A restored completed item is prepared paused at the beginning for its next Play.
            boolean completed = this.player.getPlaybackState() == Player.STATE_ENDED || (position == 0 && !this.player.getPlayWhenReady() && this.settings.getBoolean("ended." + this.current.id, false));
            edit.putLong("position." + this.current.id, position).putBoolean("ended." + this.current.id, completed);
            if (this.player.getDuration() > 0) edit.putLong("duration." + this.current.id, this.player.getDuration());
        }
        if (this.sleepTimer != null && this.listeningLog != null) {
            try {
                boolean valid = !this.changingMedia && this.current != null && this.player.getCurrentMediaItem() != null && this.current.id.equals(this.player.getCurrentMediaItem().mediaId);
                JSObject sample = valid ? new JSObject().put("mediaId", this.current.id).put("position", Math.max(0, this.player.getCurrentPosition()) / 1000.0)
                    .put("playing", this.player.isPlaying()).put("now", System.currentTimeMillis()) : null;
                JSONObject span = this.sleepTimer.history(sample);
                if (span != null && valid) {
                    span.put("file", this.current.portable());
                    this.listeningLog.edit().putString(span.getString("id"), span.toString()).apply();
                }
            } catch (Exception failure) { PlaybackDiagnostics.record("history.save.failed", "Cannot save listening history", failure); }
        }
        if (flush) { if (!edit.commit()) this.error = PlaybackService.failure("storage", null); }
        else edit.apply();
    }

    @Override
    public void onDestroy() {
        PlaybackDiagnostics.record("audio.service.destroy", "Native audio owner released");
        this.destroyed = true;
        this.handler.removeCallbacks(this.loops.audioLoopPoll);
        ++this.selectionVersion;
        this.cancelYouTube();
        this.cancelFileRead();
        PlaybackService.instance = null;
        this.saveProgress(true);
        if (this.resumeForeground) this.stopForeground(STOP_FOREGROUND_REMOVE);
        if (this.sleepTimer != null) { this.sleepTimer.close(); this.sleepTimer = null; }
        this.handler.removeCallbacksAndMessages(null);
        this.fileWorker.shutdownNow();
        this.youtubeWorker.shutdownNow();
        this.covers.coverWorker.shutdownNow();
        this.unregisterReceiver(this.noisy);
        this.unregisterReceiver(this.screenActions);
        DisplayManager displays = (DisplayManager) this.getSystemService(Context.DISPLAY_SERVICE);
        if (displays != null) displays.unregisterDisplayListener(this.displayActions);
        this.controls.release();
        this.session.release();
        super.onDestroy();
    }
}

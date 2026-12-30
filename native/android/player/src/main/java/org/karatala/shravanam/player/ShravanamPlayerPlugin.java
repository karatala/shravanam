package org.karatala.shravanam.player;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import android.widget.Toast;
import androidx.annotation.OptIn;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.common.util.concurrent.ListenableFuture;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.function.Consumer;

@OptIn(markerClass = UnstableApi.class)
@CapacitorPlugin(name = "ShravanamPlayer", permissions = { @Permission(alias = "downloads", strings = { "android.permission.POST_NOTIFICATIONS" }) })
public final class ShravanamPlayerPlugin extends Plugin {
    private ListenableFuture<MediaController> connection;
    private boolean destroyed;
    /** Capacitor calls all methods of all plugins on one thread. Work that can wait for a file, a lock or packaged rules has its own thread, or every other request waits with it. */
    private static final java.util.concurrent.ExecutorService downloadReads = java.util.concurrent.Executors.newSingleThreadExecutor(), siteScripts = java.util.concurrent.Executors.newSingleThreadExecutor();
    private boolean importing;
    private boolean choosing;
    private final ArrayDeque<ImportBatch> incoming = new ArrayDeque<>();

    public static void interfaceActivity() { PlaybackService.interfaceActivity(); }
    /** True when the event is a volume key with an action of the person. */
    public static boolean volumeKey(android.view.KeyEvent event) { return VolumeKeys.dispatch(event); }

    private static final class ImportBatch {
        final List<Uri> uris;
        final PluginCall call;
        final Intent sharedLink;
        ImportBatch(List<Uri> uris, PluginCall call, Intent sharedLink) { this.uris = uris; this.call = call; this.sharedLink = sharedLink; }
    }

    // Only the controller binds the service. UI destruction releases this binding, not playback.
    private void withService(Consumer<PlaybackService> action, Consumer<Exception> failed) {
        if (this.destroyed) return;
        try {
            if (this.connection != null && this.connection.isDone()) {
                boolean connected;
                try { connected = this.connection.get().isConnected(); }
                catch (Exception failure) { connected = false; }
                if (!connected) { MediaController.releaseFuture(this.connection); this.connection = null; }
            }
            if (this.connection == null) {
                SessionToken token = new SessionToken(this.getContext(), new ComponentName(this.getContext(), PlaybackService.class));
                this.connection = new MediaController.Builder(this.getContext().getApplicationContext(), token).buildAsync();
            }
            ListenableFuture<MediaController> pending = this.connection;
            pending.addListener(() -> {
                if (this.destroyed) return;
                try {
                    if (!pending.get().isConnected() || PlaybackService.instance == null) throw new IllegalStateException("Playback service is disconnected");
                    action.accept(PlaybackService.instance);
                } catch (Exception failure) { failed.accept(failure); }
            }, ContextCompat.getMainExecutor(this.getContext()));
        } catch (Exception failure) { failed.accept(failure); }
    }

    private void run(PluginCall call, Consumer<PlaybackService> action) {
        PlaybackDiagnostics.initialize(this.getContext());
        this.getActivity().runOnUiThread(() -> this.withService(action, failure -> {
            PlaybackDiagnostics.record("bridge.player.failed", "Cannot connect or complete native player request", failure);
            Log.e("Shravanam", "Native player request failed; see debug playback diagnostics");
            call.reject("Cannot connect to the Android player. Close and reopen the app.", failure);
        }));
    }

    @PluginMethod
    public void languagePreferences(PluginCall call) {
        call.resolve(LanguagePreferences.read(this.getContext()));
    }

    @PluginMethod
    public void setInterfaceLanguage(PluginCall call) {
        if (!LanguagePreferences.save(this.getContext(), call.getString("preference"))) {
            call.reject("Choose an app language: Automatic, English or Russian.");
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void sleepCommand(PluginCall call) {
        this.run(call, service -> {
            try {
                service.sleepCommand(call.getObject("command"));
                call.resolve(service.snapshot());
            } catch (Exception failure) {
                PlaybackDiagnostics.record("sleep.command.failed", "Cannot change sleep timer", failure);
                call.reject("Cannot change the sleep timer. Check its times and open a recording. / Не удалось изменить таймер. Проверьте интервалы и откройте запись.");
            }
        });
    }

    @PluginMethod
    public void getPlaybackState(PluginCall call) { this.run(call, service -> call.resolve(service.snapshot())); }

    @PluginMethod
    public void playLibrary(PluginCall call) { this.run(call, service -> { service.queue.playLibrary(call.getData()); call.resolve(service.snapshot()); }); }

    @PluginMethod
    public void updatePlaylistQueue(PluginCall call) { this.run(call, service -> {
        try {
            call.resolve(new JSObject().put("applied", service.queue.updatePlaylistQueue(call.getData())));
        } catch (Exception failure) {
            PlaybackDiagnostics.record("playlist.update.failed", "Cannot change the playback queue", failure);
            call.reject("Cannot change the playback queue. Check that the recording is available and retry. / Не удалось изменить очередь. Проверьте доступность записи и повторите.");
        }
    }); }

    @PluginMethod
    public void libraryFacts(PluginCall call) {
        this.run(call, service -> {
            try { call.resolve(service.library.libraryFacts()); }
            catch (Exception failure) { call.reject("Cannot read saved playback data"); }
        });
    }

    @PluginMethod
    public void libraryValues(PluginCall call) {
        this.run(call, service -> {
            try { if (call.getBoolean("onlyPaused", false)) { String expected = call.getString("expectedRevision"); if (expected != null && !expected.equals(service.library.libraryFacts().optString("revision"))) { call.resolve(new JSObject().put("applied", false).put("stale", true)); return; } if (!service.library.canApplyLibraryValues()) { call.resolve(new JSObject().put("applied", false)); return; } } service.library.applyLibraryValues(call.getData()); call.resolve(new JSObject().put("applied", true)); }
            catch (Exception failure) { call.reject("Cannot apply playback data. Wait until the current recording is ready and try again."); }
        });
    }

    @PluginMethod
    public void acknowledgeHistory(PluginCall call) {
        this.run(call, service -> {
            try { service.library.acknowledgeHistory(call.getObject("records")); call.resolve(); }
            catch (Exception failure) { call.reject("Cannot finish saving listening history"); }
        });
    }

    private final java.util.concurrent.atomic.AtomicBoolean readingMetadata = new java.util.concurrent.atomic.AtomicBoolean(false);

    /** Only the cover, on its own thread; the cover I/O has its own 8-second deadline. */
    @PluginMethod
    public void youtubeCover(PluginCall call) {
        android.content.Context context = this.getContext().getApplicationContext();
        new Thread(() -> {
            try { call.resolve(YouTubeLibraryMetadata.coverOnly(context, call.getString("videoId"), call.getLong("limitBytes", 64L * 1024 * 1024))); }
            catch (Exception | LinkageError failure) { call.reject("Cannot read the YouTube cover. / Не удалось получить обложку YouTube."); }
        }, "shravanam-youtube-cover").start();
    }

    @PluginMethod
    public void siteTexts(PluginCall call) {
        try { call.resolve(JSObject.fromJSONObject(SiteMedia.texts(call.getString("url")))); }
        catch (Exception failure) { call.reject("Cannot read the texts of this page. / Не удалось прочитать тексты этой страницы."); }
    }

    @PluginMethod
    public void youtubeLibraryMetadata(PluginCall call) {
        if (!this.readingMetadata.compareAndSet(false, true)) { call.reject("Finish the current YouTube import first. / Дождитесь завершения текущего импорта YouTube."); return; }
        String processId = "shravanam-text-" + java.util.UUID.randomUUID();
        android.content.Context context = this.getContext().getApplicationContext();
        android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
        Object timerToken = new Object();
        Thread worker = new Thread(() -> {
            try { call.resolve(YouTubeLibraryMetadata.read(context, call.getString("url"), call.getString("language"), processId, Boolean.TRUE.equals(call.getBoolean("comments", false)), call.getInt("limit", 50))); }
            catch (Exception | LinkageError failure) { call.reject("Cannot import YouTube chapters and subtitles. Check the language and connection, then retry. / Не удалось импортировать главы и субтитры YouTube. Проверьте язык и соединение, затем повторите."); }
            finally { handler.removeCallbacksAndMessages(timerToken); this.readingMetadata.set(false); }
        }, "shravanam-youtube-text");
        Runnable timeout = () -> {
            if (!worker.isAlive()) return;
            worker.interrupt();
            new Thread(() -> { try { com.yausername.youtubedl_android.YoutubeDL.INSTANCE.destroyProcessById(processId); } catch (Exception | LinkageError ignored) {} }, "shravanam-cancel-text").start();
        };
        handler.postAtTime(timeout, timerToken, android.os.SystemClock.uptimeMillis() + 60000);
        worker.start();
    }

    @PluginMethod
    public void getDownloads(PluginCall call) { downloadReads.execute(() -> {
        try { call.resolve(this.downloadsSnapshot(OfflineDownloads.get(this.getContext()))); }
        catch (Exception failure) { PlaybackDiagnostics.record("offline.index.failed", "Cannot read offline library", failure); call.reject("Cannot read offline downloads. Check free storage and reopen the app.", "download-storage"); }
    }); }

    private JSObject downloadsSnapshot(OfflineDownloads store) throws java.io.IOException {
        String playing = PlaybackService.instance == null ? "" : PlaybackService.instance.offlineDownload();
        MediaFile current = PlaybackService.instance == null ? null : PlaybackService.instance.currentMedia();
        StorageCleanup.soon(this.getContext().getApplicationContext(), false);
        try { return BackgroundTransfers.get(this.getContext()).downloadsSnapshot(store).put("playingId", playing.isEmpty() ? org.json.JSONObject.NULL : playing).put("playingSourceId", current != null && current.online() ? current.id : org.json.JSONObject.NULL); }
        catch (Exception failure) { throw new java.io.IOException("Cannot read the transfer queue", failure); }
    }

    @PluginMethod
    public void downloadCommand(PluginCall call) {
        JSObject command = call.getObject("command");
        String type = command == null ? "" : command.getString("type", "");
        if ((type.equals("start") || type.equals("retry")) && Build.VERSION.SDK_INT >= 33 && this.getPermissionState("downloads") == PermissionState.PROMPT) {
            this.requestPermissionForAlias("downloads", call, "downloadPermission");
            return;
        }
        this.executeDownload(call);
    }

    @PermissionCallback
    private void downloadPermission(PluginCall call) { this.executeDownload(call); }

    private void executeDownload(PluginCall call) {
        this.getActivity().runOnUiThread(() -> {
            try {
                JSObject command = call.getObject("command");
                if (command == null) throw new IllegalArgumentException("Missing download command");
                OfflineDownloads store = OfflineDownloads.get(this.getContext());
                String type = command.getString("type", "");
                if (type.equals("cancel")) DownloadService.cancel(this.getContext(), command.getString("id", ""));
                else if (type.equals("pause") || type.equals("resume")) DownloadService.pause(this.getContext(), command.getString("id", ""), type.equals("pause"));
                else if (type.equals("favorite") || type.equals("auto-audio")) {
                    if (!(command.opt("value") instanceof Boolean)) throw new IllegalArgumentException("Invalid download setting");
                    if (type.equals("favorite")) store.favorite(command.getString("id", ""), command.getBool("value"));
                    else store.autoAudio(command.getBool("value"));
                }
                else if (type.equals("files")) {
                    String action = command.getString("action", "");
                    org.json.JSONArray requested = command.getJSONArray("ids");
                    if (requested.length() < 1 || requested.length() > 100) throw new IllegalArgumentException("Select one to 100 downloads");
                    ArrayList<String> ids = new ArrayList<>();
                    for (int idx = 0; idx < requested.length(); idx++) ids.add(requested.getString(idx));
                    MediaFile current = PlaybackService.instance == null ? null : PlaybackService.instance.currentMedia();
                    if (!action.equals("restore")) for (String id : ids) { OfflineDownloads.Job download = store.job(id); if (download == null || !download.favorite && !store.running(id) && (current == null || !current.online() || !current.id.equals(download.source.id)) && (PlaybackService.instance == null || !id.equals(PlaybackService.instance.offlineDownload()))) BackgroundTransfers.get(this.getContext()).forgetDownload(id); }
                    store.files(action, ids, PlaybackService.instance == null ? "" : PlaybackService.instance.offlineDownload(), current != null && current.online() ? current.id : "");
                }
                else if (type.equals("start") || type.equals("retry")) {
                    boolean audioOnly = true;
                    int quality = 720;
                    if (type.equals("start")) {
                        if (!(command.opt("audioOnly") instanceof Boolean) || !(command.opt("quality") instanceof Number)) throw new IllegalArgumentException("Invalid download format");
                        audioOnly = command.getBool("audioOnly");
                        double value = ((Number) command.opt("quality")).doubleValue();
                        if (value != Math.rint(value) || !Double.isFinite(value)) throw new IllegalArgumentException("Invalid download quality");
                        quality = DownloadProtocol.quality((int) value);
                    }
                    DownloadService.enqueue(this.getContext(), command.getString("url", ""), audioOnly, quality, type.equals("retry") ? command.getString("id", "") : null);
                } else throw new IllegalArgumentException("Unknown download command");
                call.resolve(this.downloadsSnapshot(store));
            } catch (Exception failure) {
                String code = failure instanceof DownloadService.StartFailure ? "download-background" : failure instanceof java.io.IOException ? "download-storage" : failure instanceof IllegalStateException ? "download-busy" : "download-request";
                TransferLog.failure("download.command", "Native download request failed (" + code + ")", failure);
                call.reject("Cannot complete the download request.", code);
            }
        });
    }

    @PluginMethod
    public void removeRecordingFiles(PluginCall call) {
        android.content.Context context = this.getContext().getApplicationContext();
        new Thread(() -> {
            try { StorageCleanup.removeRecordings(context, call.getArray("urls"), call.getArray("keys")); call.resolve(); }
            catch (Exception failure) { PlaybackDiagnostics.record("storage.purge.failed", "Cannot delete the files of deleted recordings", failure); call.reject("Cannot delete the files of these recordings."); }
        }, "shravanam-storage-purge").start();
    }

    @PluginMethod
    public void openDownload(PluginCall call) {
        this.run(call, service -> {
            OfflineDownloads.Copy copy;
            try { copy = OfflineDownloads.get(this.getContext()).exact(call.getString("id", "")); }
            catch (java.io.IOException failure) { call.reject("Cannot read offline downloads.", "download-storage"); return; }
            if (copy == null) { call.reject("The offline file is missing. Download it again.", "download-missing"); return; }
            boolean watch = Boolean.FALSE.equals(call.getBoolean("audioOnly", true)) && copy.video;
            service.openDownload(copy, watch);
            NativeVideoActivity.present(this.getActivity(), service, new JSObject().put("type", "open-youtube").put("url", copy.url));
            call.resolve(service.snapshot());
        });
    }

    @PluginMethod
    public void showDiagnostics(PluginCall call) {
        if (!PlaybackDiagnostics.enabled(this.getContext())) { call.reject("Diagnostics require a debug APK."); return; }
        this.getActivity().runOnUiThread(() -> { PlaybackDiagnostics.show(this.getActivity()); call.resolve(); });
    }

    @PluginMethod
    public void readDiagnostics(PluginCall call) {
        if (!PlaybackDiagnostics.enabled(this.getContext())) { call.reject("Diagnostics require a debug APK."); return; }
        JSObject result = new JSObject();
        result.put("report", PlaybackDiagnostics.report(this.getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void readSourceClipboard(PluginCall call) {
        Activity activity = this.getActivity();
        activity.runOnUiThread(() -> {
            if (!activity.hasWindowFocus()) { call.reject("Cannot use the clipboard while Shravanam is in the background."); return; }
            try {
                ClipboardManager clipboard = activity.getSystemService(ClipboardManager.class);
                ClipData clip = clipboard == null ? null : clipboard.getPrimaryClip();
                if (clip == null || clip.getItemCount() == 0) { call.reject("No text link in the clipboard."); return; }
                ClipData.Item item = clip.getItemAt(0);
                CharSequence supplied = item.getText();
                Uri uri = item.getUri();
                if (supplied == null && uri != null && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))) supplied = uri.toString();
                if (supplied == null || supplied.length() > 8192) { call.reject("No text link in the clipboard."); return; }
                JSObject result = new JSObject();
                result.put("text", supplied.toString().trim());
                call.resolve(result);
            } catch (RuntimeException error) { call.reject("Cannot read the clipboard."); }
        });
    }

    @PluginMethod
    public void copySourceLink(PluginCall call) {
        String url = call.getString("url", "");
        Uri uri = Uri.parse(url);
        if (url.length() > 8192 || uri.getHost() == null || uri.getUserInfo() != null || !("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))) {
            call.reject("Cannot copy an invalid source link.");
            return;
        }
        Activity activity = this.getActivity();
        activity.runOnUiThread(() -> {
            if (!activity.hasWindowFocus()) { call.reject("Cannot use the clipboard while Shravanam is in the background."); return; }
            try {
                ClipboardManager clipboard = activity.getSystemService(ClipboardManager.class);
                if (clipboard == null) { call.reject("Cannot open the clipboard."); return; }
                clipboard.setPrimaryClip(ClipData.newPlainText("Shravanam link", url));
                call.resolve();
            } catch (RuntimeException error) { call.reject("Cannot copy the link."); }
        });
    }

    @PluginMethod
    public void playbackCommand(PluginCall call) {
        this.run(call, service -> {
            JSObject command = call.getObject("command");
            service.command(command);
            NativeVideoActivity.present(this.getActivity(), service, command);
            call.resolve(service.snapshot());
        });
    }

    @PluginMethod
    public void openBrowser(PluginCall call) {
        this.getActivity().runOnUiThread(() -> {
            try { SourceBrowserActivity.open(this.getActivity(), call.getString("url", "")); call.resolve(); }
            catch (IllegalArgumentException failure) { call.reject("Use an HTTPS address or a YouTube search."); }
        });
    }

    @PluginMethod
    public void youtubeLinks(PluginCall call) { call.resolve(YouTubeLinks.state(this.getContext())); }

    @PluginMethod
    public void setYoutubeLinks(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        if (enabled == null) { call.reject("Choose on or off for YouTube links. / Выберите, открывать ли ссылки YouTube."); return; }
        try { YouTubeLinks.setEnabled(this.getContext(), enabled); call.resolve(YouTubeLinks.state(this.getContext())); }
        catch (RuntimeException failure) { call.reject("Cannot change how YouTube links open. Try again, or change it in the system app settings. / Не удалось изменить открытие ссылок YouTube. Повторите или измените это в системных настройках приложения.", failure); }
    }

    @PluginMethod
    public void openLinkSettings(PluginCall call) {
        this.getActivity().runOnUiThread(() -> {
            try { this.getActivity().startActivity(YouTubeLinks.settings(this.getContext())); call.resolve(); }
            catch (RuntimeException failure) { call.reject("Cannot open the system settings. Open Settings, Apps, Shravanam, Open by default. / Не удалось открыть системные настройки. Откройте Настройки, Приложения, Shravanam, Открывать по умолчанию.", failure); }
        });
    }

    @PluginMethod
    public void openInYoutubeApp(PluginCall call) {
        String url = call.getString("url", "");
        this.getActivity().runOnUiThread(() -> {
            try { YouTubeLinks.openElsewhere(this.getActivity(), url); call.resolve(); }
            catch (IllegalArgumentException invalid) { call.reject("This recording has no YouTube video link. / У этой записи нет ссылки на видео YouTube."); }
            catch (RuntimeException failure) { call.reject("No other app can open this YouTube link. Install the YouTube app or a web browser. / Нет другого приложения для этой ссылки YouTube. Установите приложение YouTube или браузер.", failure); }
        });
    }

    @PluginMethod
    public void sourcePlaybackHistory(PluginCall call) {
        call.resolve(new JSObject().put("items", SourceBrowserActivity.playbackHistory(this.getContext())));
    }

    @PluginMethod
    public void sourceScripts(PluginCall call) { siteScripts.execute(() -> {
            try { call.resolve(SourceScripts.get(this.getContext()).command(call.getObject("command"))); }
            catch (Exception failure) {
                PlaybackDiagnostics.record("browser.scripts.failed", "Cannot read or save site scripts", failure);
                String message = failure.getMessage();
                call.reject(message != null && message.contains(" / ") ? message : "Cannot read or save site scripts. Check free storage and script metadata, then retry. Existing scripts are kept. / Не удалось прочитать или сохранить скрипты сайтов. Проверьте свободное место и заголовок скрипта, затем повторите. Сохранённые скрипты остаются на месте.");
            }
    }); }

    @PluginMethod
    public void chooseMedia(PluginCall call) {
        this.getActivity().runOnUiThread(() -> {
            if (this.choosing) { call.reject("A file picker is already open. Finish that selection first."); return; }
            this.choosing = true;
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "audio/*", "video/*", "application/ogg" })
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            try { this.startActivityForResult(call, picker, "mediaSelected"); }
            catch (Exception failure) { this.choosing = false; call.reject("Cannot open the system file picker. Enable a document provider and try again.", failure); }
        });
    }

    @ActivityCallback
    private void mediaSelected(PluginCall call, ActivityResult result) {
        this.choosing = false;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            if (call != null) this.getPlaybackState(call);
            return;
        }
        this.enqueue(result.getData(), call);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String action = intent.getAction();
        if (!Intent.ACTION_VIEW.equals(action) && !Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        // BridgeActivity delivers the initial intent as well. Do not replay it after recreation.
        this.getActivity().setIntent(new Intent(this.getContext(), this.getActivity().getClass()).setAction(Intent.ACTION_MAIN));
        if (SharedYouTubeIntent.accepts(intent)) {
            String url;
            try { url = SharedYouTubeIntent.link(intent); }
            catch (RuntimeException invalidExtra) { url = null; }
            if (url == null) {
                Toast.makeText(this.getContext(), R.string.shravanam_share_link, Toast.LENGTH_LONG).show();
                return;
            }
            Intent pending = SharedYouTubeIntent.pending(url);
            this.getActivity().setIntent(pending);
            this.incoming.add(new ImportBatch(null, null, pending));
            this.drainIncoming();
            return;
        }
        this.enqueue(intent, null);
    }

    @SuppressWarnings("deprecation")
    private void enqueue(Intent intent, PluginCall call) {
        LinkedHashSet<Uri> uris = new LinkedHashSet<>();
        try {
            if (intent.getData() != null) uris.add(intent.getData());
            if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
                ArrayList<Uri> shared = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (shared != null) uris.addAll(shared);
            } else {
                Uri shared = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (shared != null) uris.add(shared);
            }
            ClipData clips = intent.getClipData();
            if (clips != null) for (int idx = 0; idx < clips.getItemCount(); idx++) if (clips.getItemAt(idx).getUri() != null) uris.add(clips.getItemAt(idx).getUri());
            uris.remove(null);
            for (Uri uri : uris) {
                if ("content".equals(uri.getScheme()) && (intent.getFlags() & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0) {
                    try { this.getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); }
                    catch (SecurityException failure) { Log.i("Shravanam", "The selected provider granted temporary access only"); }
                }
            }
        } catch (Exception failure) {
            Log.e("Shravanam", "Cannot receive media from this app", failure);
            if (call != null) call.reject("Cannot receive this file. Select it with Open files instead.", failure);
            return;
        }
        if (uris.isEmpty()) { if (call != null) this.getPlaybackState(call); return; }
        this.incoming.add(new ImportBatch(new ArrayList<>(uris), call, null));
        this.drainIncoming();
    }

    private void drainIncoming() {
        if (this.destroyed || this.importing || this.incoming.isEmpty()) return;
        this.importing = true;
        ImportBatch batch = this.incoming.remove();
        this.withService(service -> {
            if (batch.sharedLink == null) {
                service.openUris(batch.uris, () -> {
                    if (batch.call != null && !this.destroyed) batch.call.resolve(service.snapshot());
                    this.importing = false;
                    this.drainIncoming();
                });
                return;
            }
            JSObject command = new JSObject().put("type", "open-youtube").put("url", batch.sharedLink.getStringExtra(Intent.EXTRA_TEXT));
            service.command(command);
            if (this.getActivity().getIntent() == batch.sharedLink) this.getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
            NativeVideoActivity.present(this.getActivity(), service, command);
            this.importing = false;
            this.drainIncoming();
        }, failure -> {
            Log.e("Shravanam", "Cannot import Android media", failure);
            if (batch.sharedLink != null) {
                if (this.getActivity().getIntent() == batch.sharedLink) this.getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
                Toast.makeText(this.getContext(), R.string.shravanam_share_failed, Toast.LENGTH_LONG).show();
            }
            if (batch.call != null) batch.call.reject("Cannot open the Android player. Close and reopen the app, then select the file again.", failure);
            this.importing = false;
            this.drainIncoming();
        });
    }

    @Override
    protected void handleOnPause() {
        this.getActivity().runOnUiThread(() -> { if (PlaybackService.instance != null) PlaybackService.instance.saveProgress(); });
    }

    @Override
    protected void handleOnDestroy() {
        this.getActivity().runOnUiThread(() -> {
            this.destroyed = true;
            if (this.connection != null) MediaController.releaseFuture(this.connection);
            this.connection = null;
            for (ImportBatch batch : this.incoming) if (batch.call != null) batch.call.reject("The interface was closed. Select the file again after reopening it.");
            this.incoming.clear();
        });
    }
}

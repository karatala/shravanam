package org.karatala.shravanam.player;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import androidx.annotation.OptIn;
import androidx.media3.common.text.Cue;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.ui.CaptionStyleCompat;
import androidx.media3.ui.PlayerView;
import androidx.media3.ui.SubtitleView;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** Rendering and private selection only. Cue parsing, selection and lookup run in bundled TS. */
@OptIn(markerClass = UnstableApi.class)
final class VideoCaptions implements AutoCloseable {
    private final Activity activity;
    private final SubtitleView view;
    private final Button button;
    private final SharedPreferences preferences;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private MediaRuntime runtime;
    private boolean closed;
    private boolean busy;
    private long next;
    private long nextLibraryCheck;
    private long generation;
    private long libraryVersion = -1;
    private String key = "", mediaId = "", selected = "off", rendered = "";
    private String preferenceSignature = "";
    private JSONArray tracks = new JSONArray();
    VideoCaptions(Activity activity, PlayerView picture) {
        this.activity = activity; this.preferences = activity.getSharedPreferences("video-captions", 0);
        this.view = new SubtitleView(activity); this.view.setStyle(new CaptionStyleCompat(Color.WHITE, Color.TRANSPARENT, Color.TRANSPARENT, CaptionStyleCompat.EDGE_TYPE_OUTLINE, Color.BLACK, null)); this.view.setApplyEmbeddedStyles(false); this.view.setApplyEmbeddedFontSizes(false);
        FrameLayout overlay = picture.getOverlayFrameLayout(); if (overlay != null) overlay.addView(this.view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        this.button = NativeControls.button(activity, "CC", ignored -> this.choose()); this.button.setContentDescription(NativeControls.text(activity, "Saved subtitles", "Сохранённые субтитры"));
        this.button.setEnabled(false);
    }
    Button button() { return this.button; }
    private void clear() { this.rendered = ""; this.view.setCues(Collections.emptyList()); }
    void update(String nativeKey, long position, boolean show) {
        if (this.closed) return;
        if (!nativeKey.equals(this.key)) { this.key = nativeKey; this.mediaId = ""; this.libraryVersion = -1; this.next = 0; ++this.generation; this.clear(); }
        if (!show) this.clear();
        long now = SystemClock.elapsedRealtime(); if (this.busy || now < this.next) return; this.next = now + 100; this.busy = true;
        String capturedKey = this.key; long captured = this.generation; boolean refresh = this.libraryVersion < 0 || now >= this.nextLibraryCheck; if (refresh) this.nextLibraryCheck = now + 1000;
        this.worker.submit(() -> {
            try {
                if (this.runtime == null) this.runtime = new MediaRuntime(this.activity.getApplicationContext());
                JSONArray available = null; String chosen = this.selected, logical = this.mediaId; long version = this.libraryVersion;
                String preferred = this.preferences.getString("languages", "[]");
                long latest = refresh ? LibraryPlugin.documentVersion(this.activity, "library") : version;
                if (latest != version || !preferred.equals(this.preferenceSignature)) {
                    JSONObject doc = LibraryPlugin.readDocument(this.activity, "library"); version = doc.getLong("version");
                    if (!doc.isNull("data")) {
                        JSONObject store = new JSONObject(doc.getString("data")), binding = store.optJSONObject("bindings"); binding = binding == null ? null : binding.optJSONObject(capturedKey); logical = binding == null ? "" : binding.optString("mediaId");
                        JSONArray languages = new JSONArray(preferred); languages.put(this.activity.getResources().getConfiguration().getLocales().get(0).getLanguage()).put("en");
                        JSONObject prepared = this.runtime.call(new JSONObject().put("type", "tracks").put("library", store.getJSONObject("library")).put("mediaId", logical).put("selected", this.preferences.getString(logical, null)).put("languages", languages)); available = prepared.getJSONArray("tracks"); chosen = prepared.getString("selected");
                    } else { available = new JSONArray(); chosen = "off"; this.runtime.call(new JSONObject().put("type", "select").put("id", "off")); }
                }
                String text = show ? this.runtime.call(new JSONObject().put("type", "cue").put("seconds", Math.max(0, position) / 1000.0)).getString("text") : "";
                JSONArray updated = available; String updatedChoice = chosen, updatedMedia = logical; long updatedVersion = version;
                this.main.post(() -> { this.busy = false; if (this.closed || captured != this.generation || !capturedKey.equals(this.key)) return; this.libraryVersion = updatedVersion; this.preferenceSignature = preferred; this.mediaId = updatedMedia; this.selected = updatedChoice; if (updated != null) this.tracks = updated; this.button.setEnabled(this.tracks.length() > 0); this.button.setTextColor("off".equals(this.selected) ? Color.LTGRAY : Color.rgb(190, 157, 232)); if (!text.equals(this.rendered)) { this.rendered = text; this.view.setCues(text.isEmpty() ? Collections.emptyList() : Collections.singletonList(new Cue.Builder().setText(text).build())); } });
            } catch (Exception failure) { PlaybackDiagnostics.record("video.captions.failed", "Saved captions", failure); this.main.post(() -> { this.busy = false; if (this.closed || captured != this.generation) return; this.clear(); this.next = SystemClock.elapsedRealtime() + 5000; NativeControls.notice(this.activity, NativeControls.text(this.activity, "Cannot read saved subtitles. Reopen the video to retry.", "Не удалось прочитать сохранённые субтитры. Откройте видео снова.")); }); }
        });
    }
    private void choose() {
        if (this.closed || this.tracks.length() == 0 || this.mediaId.isEmpty()) return;
        String[] labels = new String[this.tracks.length() + 2]; labels[0] = NativeControls.text(this.activity, "Auto", "Авто"); labels[1] = NativeControls.text(this.activity, "Off", "Выключено"); int checked = this.preferences.contains(this.mediaId) ? 1 : 0;
        for (int index = 0; index < this.tracks.length(); index++) { JSONObject track = this.tracks.optJSONObject(index); String language = track.optString("language"), role = track.optString("role"); String name = language.isEmpty() ? NativeControls.text(this.activity, "Unknown language", "Без языка") : java.util.Locale.forLanguageTag(language).getDisplayLanguage(this.activity.getResources().getConfiguration().getLocales().get(0)); labels[index + 2] = name + (role.equals("transcript") ? NativeControls.text(this.activity, " · Transcript", " · Расшифровка") : ""); if (this.preferences.contains(this.mediaId) && track.optString("id").equals(this.selected)) checked = index + 2; }
        String captured = this.mediaId; long token = this.generation;
        new AlertDialog.Builder(this.activity).setTitle(NativeControls.text(this.activity, "Subtitles", "Субтитры")).setSingleChoiceItems(labels, checked, (dialog, index) -> {
            dialog.dismiss(); if (token != this.generation || !captured.equals(this.mediaId)) return;
            if (index == 0) { this.preferences.edit().remove(captured).apply(); ++this.generation; this.libraryVersion = -1; this.clear(); this.next = 0; return; }
            this.selected = index == 1 ? "off" : this.tracks.optJSONObject(index - 2).optString("id"); this.preferences.edit().putString(captured, this.selected).apply(); String choice = this.selected; ++this.generation; this.clear(); this.next = 0;
            this.worker.submit(() -> { try { if (this.runtime != null) this.runtime.call(new JSONObject().put("type", "select").put("id", choice)); } catch (Exception failure) { PlaybackDiagnostics.record("video.captions.select.failed", "Saved track", failure); this.main.post(() -> NativeControls.notice(this.activity, NativeControls.text(this.activity, "Cannot select these subtitles. Reopen the video.", "Не удалось выбрать субтитры. Откройте видео снова."))); } });
        }).setNegativeButton(NativeControls.text(this.activity, "Cancel", "Отмена"), null).show();
    }
    @Override public void close() { this.closed = true; ++this.generation; this.worker.shutdownNow(); this.clear(); }
}

package org.karatala.shravanam.player;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Build;
import android.os.Message;
import android.text.InputFilter;
import android.text.InputType;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.ViewGroup;
import android.view.View;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.PopupWindow;
import android.widget.ScrollView;
import android.widget.TextView;
import android.graphics.drawable.ColorDrawable;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import android.content.pm.PackageManager;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.JSONObject;
import org.json.JSONArray;
import java.util.ArrayList;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

public final class SourceBrowserActivity extends AppCompatActivity {
    private LinearLayout root;
    private LinearLayout toolbar;
    private LinearLayout navigation;
    private LinearLayout inlineAddress;
    private LinearLayout addressRow;
    private final ArrayList<View> spacers = new ArrayList<>();
    private int toolbarWidth;
    private int toolbarGlyph;
    private ImageButton backward;
    private ImageButton forward;
    private ImageButton reload;
    private ImageButton search;
    private ImageButton history;
    private ImageButton pageSettings;
    private Button download;
    private ImageButton settings;
    private ImageButton submitAddress;
    private ImageButton closeAddress;
    private final ArrayList<ImageButton> icons = new ArrayList<>();
    private JSONObject policy;
    private SharedPreferences preferences;
    private boolean audioOnly;
    private int quality;
    private EditText addressDraft;
    private boolean addressExpanded;
    private boolean addressDirty;
    private boolean updatingAddress;
    private PopupWindow qualityPopup;
    private PopupWindow historyPopup;
    private PopupWindow pagePopup;
    /** True while the page uses the PC user agent and wide layout of desktop mode. */
    private boolean desktopApplied;
    private static final String DESKTOP_HOSTS = "desktop-hosts";
    private static final String READER_HOSTS = "reader-hosts";
    private WebView page;
    private String currentUrl = "https://m.youtube.com";
    private boolean resumed;
    private static final String HISTORY = "playback-history";
    private final Runnable samplePlayback = new Runnable() {
        @Override public void run() {
            if (!SourceBrowserActivity.this.resumed || SourceBrowserActivity.this.page == null) return;
            WebView selected = SourceBrowserActivity.this.page;
            String script = SourceBrowserActivity.this.policy.optString("playbackProbe");
            if (!script.isEmpty()) selected.evaluateJavascript(script, result -> {
                if (SourceBrowserActivity.this.resumed && selected == SourceBrowserActivity.this.page) SourceBrowserActivity.this.recordPlayback(selected.getUrl(), result);
            });
            selected.postDelayed(this, 2000);
        }
    };
    private boolean addingDownload;
    private boolean pageLoading;
    private String downloadUrl;
    private boolean downloadAudioOnly;
    private int downloadQuality;
    /** The recording that the main Download action started. Closing Browser plays it from the shared cache while the download continues. */
    private String playUrl;
    private boolean playAudioOnly;
    private DownloadPreview preview;
    private TextView previewText;
    private ImageButton previewRetry;
    private Button audioOption, videoOption, confirmDownload;
    private LinearLayout qualities;
    private final ActivityResultLauncher<String> notifications = this.registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> this.startDownload());

    static void open(Activity activity, String input) {
        String url = SourceBrowserUrl.address(input);
        activity.startActivity(new Intent(activity, SourceBrowserActivity.class).putExtra("address", url).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    private String text(String english, String russian) { return NativeControls.text(this, english, russian); }

    @Override public void onCreate(Bundle savedState) {
        this.setTheme(com.getcapacitor.android.R.style.AppTheme_NoActionBar);
        super.onCreate(savedState);
        try { this.policy = this.toolbarPolicy(); }
        catch (Exception failure) { PlaybackDiagnostics.record("browser.toolbar.failed", "Cannot read packaged browser controls", failure); NativeControls.notice(this, text("Update Shravanam to open the browser controls.", "Обновите Shravanam, чтобы открыть панель браузера.")); this.finish(); return; }
        this.preferences = this.getSharedPreferences("source-browser", MODE_PRIVATE);
        Object savedQuality = this.preferences.getAll().get("quality");
        Object savedMode = this.preferences.getAll().get("audioOnly");
        this.audioOnly = savedMode instanceof Boolean ? (Boolean) savedMode : this.policy.optBoolean("defaultAudioOnly");
        this.quality = savedQuality instanceof Integer && this.qualityAllowed((Integer) savedQuality) ? (Integer) savedQuality : this.policy.optInt("defaultQuality");
        if (savedState != null && savedState.getString("downloadUrl") != null) { this.downloadUrl = savedState.getString("downloadUrl"); this.downloadAudioOnly = savedState.getBoolean("downloadAudioOnly"); this.downloadQuality = savedState.getInt("downloadQuality"); }
        if (savedState != null && savedState.getString("playUrl") != null) { this.playUrl = savedState.getString("playUrl"); this.playAudioOnly = savedState.getBoolean("playAudioOnly", true); }
        this.currentUrl = SourceBrowserUrl.address(savedState == null ? this.getIntent().getStringExtra("address") : savedState.getString("address"));
        this.root = new LinearLayout(this);
        this.root.setOrientation(LinearLayout.VERTICAL);
        this.root.setBackgroundColor(Color.BLACK);
        this.toolbar = new LinearLayout(this); this.toolbar.setOrientation(LinearLayout.HORIZONTAL); this.toolbar.setGravity(Gravity.CENTER_VERTICAL);
        this.toolbar.setPadding(NativeControls.pixels(this, 4), NativeControls.pixels(this, 2), NativeControls.pixels(this, 4), NativeControls.pixels(this, 2));
        this.navigation = NativeControls.iconGroup(this);
        this.backward = this.icon(this.navigation, "back", text("Back", "Назад"), view -> { if (this.page != null && this.page.canGoBack()) this.page.goBack(); });
        this.forward = this.icon(this.navigation, "forward", text("Forward", "Вперёд"), view -> { if (this.page != null && this.page.canGoForward()) this.page.goForward(); });
        this.reload = this.icon(this.navigation, "refresh", text("Reload", "Обновить"), view -> { if (this.page != null) this.page.reload(); else this.createPage(); });
        this.search = this.icon(this.navigation, "search", text("Address or search", "Адрес или поиск"), view -> { if (this.addressInline()) this.navigateDraft(); else this.showAddress(); });
        this.toolbar.addView(this.navigation); this.spacer();
        this.history = this.icon(this.toolbar, "history", text("Browser playback history", "История воспроизведения в браузере"), view -> this.showHistory());
        this.pageSettings = this.icon(this.toolbar, "tune", text("Page settings", "Настройки страницы"), view -> this.showPageSettings());
        LinearLayout transfer = NativeControls.primaryGroup(this);
        this.download = NativeControls.browserButton(this, "", view -> this.chooseDownload());
        transfer.addView(this.download, new LinearLayout.LayoutParams(NativeControls.pixels(this, this.policy.optInt("downloadWidth")), this.downloadHeight()));
        this.settings = this.icon(transfer, "chevron_down", text("Download options", "Параметры загрузки"), view -> this.showSettings());
        this.settings.setImageTintList(android.content.res.ColorStateList.valueOf(Color.rgb(22, 15, 32)));
        this.toolbar.addView(transfer); this.spacer();
        this.icon(this.toolbar, "close", text("Close", "Закрыть"), view -> this.finish());
        this.root.addView(this.toolbar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        this.prepareAddress(savedState);
        this.root.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> this.resizeToolbar(right - left - this.root.getPaddingLeft() - this.root.getPaddingRight()));
        this.setContentView(this.root);
        NativeControls.insets(this.root);
        this.updateActions();
        if (this.addressExpanded) this.toolbar.post(() -> this.showAddress());
        this.getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { SourceBrowserActivity.this.back(); }
        });
    }

    private JSONObject toolbarPolicy() throws Exception {
        int resource = this.getResources().getIdentifier("shravanam_source_toolbar", "raw", this.getPackageName());
        try (InputStream input = this.getResources().openRawResource(resource); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] bytes = new byte[2048]; int count;
            while ((count = input.read(bytes)) != -1) { if (output.size() + count > 65536) throw new IllegalArgumentException("Browser policy exceeds its bound"); output.write(bytes, 0, count); }
            JSONObject result = new JSONObject(output.toString(StandardCharsets.UTF_8.name())); result.getJSONArray("sizes"); result.getJSONArray("qualities"); result.getInt("height"); result.getInt("addressInlineAt"); return result;
        }
    }

    private ImageButton icon(LinearLayout parent, String name, String label, View.OnClickListener action) {
        ImageButton button = NativeControls.iconButton(this, name, label, action); parent.addView(button); this.icons.add(button);
        NativeControls.iconSize(button, NativeControls.pixels(this, this.policy.optJSONArray("sizes").optJSONObject(0).optInt("button")), this.controlHeight(), NativeControls.pixels(this, this.policy.optJSONArray("sizes").optJSONObject(0).optInt("icon")));
        return button;
    }

    private int controlHeight() { return NativeControls.pixels(this, this.policy.optInt("height")) - this.toolbar.getPaddingTop() - this.toolbar.getPaddingBottom(); }

    private int downloadHeight() { return Math.min(this.controlHeight(), NativeControls.pixels(this, this.policy.optInt("actionHeight", 32))); }

    private int downloadGlyph(int glyph) { return Math.min(glyph, NativeControls.pixels(this, this.policy.optInt("actionIcon", 20))); }

    private void spacer() { View spacer = new View(this); this.spacers.add(spacer); this.toolbar.addView(spacer, new LinearLayout.LayoutParams(NativeControls.pixels(this, 4), 1)); }

    private void resizeToolbar(int width) {
        if (width <= 0) return;
        this.toolbarWidth = width;
        float density = this.getResources().getDisplayMetrics().density; JSONObject size = null; JSONArray sizes = this.policy.optJSONArray("sizes");
        for (int index = 0; index < sizes.length(); index++) { JSONObject candidate = sizes.optJSONObject(index); size = candidate; if (width / density < candidate.optInt("below")) break; }
        if (size == null) return;
        int button = NativeControls.pixels(this, Math.max(1, Math.min(size.optInt("button"), (int) Math.floor((width / density - this.policy.optInt("reservedWidth")) / this.policy.optInt("controlCount")))));
        int glyph = Math.max(1, Math.min(NativeControls.pixels(this, size.optInt("icon")), button - NativeControls.pixels(this, 6)));
        this.toolbarGlyph = glyph;
        for (ImageButton icon : this.icons) NativeControls.iconSize(icon, button, icon == this.settings ? this.downloadHeight() : this.controlHeight(), icon == this.settings ? this.downloadGlyph(glyph) : glyph);
        LinearLayout.LayoutParams downloadLayout = (LinearLayout.LayoutParams) this.download.getLayoutParams(); downloadLayout.width = NativeControls.pixels(this, this.policy.optInt("downloadWidth")); downloadLayout.height = this.downloadHeight(); this.download.setLayoutParams(downloadLayout); this.updateDownloadLabel(glyph);
        NativeControls.iconSize(this.submitAddress, button, this.controlHeight(), glyph); NativeControls.iconSize(this.closeAddress, button, this.controlHeight(), glyph);
        int gap = this.addressInline() ? glyph : Math.max(NativeControls.pixels(this, 4), Math.min(glyph, (width - NativeControls.pixels(this, 16 + this.policy.optInt("downloadWidth")) - this.icons.size() * button) / this.spacers.size()));
        for (View spacer : this.spacers) { LinearLayout.LayoutParams layout = (LinearLayout.LayoutParams) spacer.getLayoutParams(); if (layout.width != gap) { layout.width = gap; spacer.setLayoutParams(layout); } }
        this.layoutAddress();
    }

    private boolean qualityAllowed(int value) { JSONArray qualities = this.policy.optJSONArray("qualities"); for (int index = 0; index < qualities.length(); index++) if (qualities.optInt(index) == value) return true; return false; }

    private boolean addressInline() { return this.toolbarWidth / this.getResources().getDisplayMetrics().density >= this.policy.optInt("addressInlineAt"); }

    private void prepareAddress(Bundle state) {
        this.addressDraft = new EditText(this); this.addressDraft.setSingleLine(true); this.addressDraft.setTextColor(Color.WHITE);
        this.addressDraft.setMinimumWidth(0); this.addressDraft.setMinWidth(0); this.addressDraft.setTextSize(14);
        this.addressDraft.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI); this.addressDraft.setImeOptions(EditorInfo.IME_ACTION_GO);
        this.addressDraft.setFilters(new InputFilter[] { new InputFilter.LengthFilter(8192) }); this.addressDraft.setText(state == null ? this.currentUrl : state.getString("addressDraft", this.currentUrl)); this.addressDraft.setSelectAllOnFocus(true);
        this.addressDraft.setHint(text("HTTPS address or YouTube search", "HTTPS-адрес или поиск YouTube")); this.addressDraft.setContentDescription(text("Address or search", "Адрес или поиск"));
        this.addressExpanded = state != null && state.getBoolean("addressExpanded"); this.addressDirty = state != null && state.getBoolean("addressDirty");
        this.addressDraft.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence value, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence value, int start, int before, int count) { if (!SourceBrowserActivity.this.updatingAddress) SourceBrowserActivity.this.addressDirty = true; }
            @Override public void afterTextChanged(Editable value) {}
        });
        this.addressDraft.setOnEditorActionListener((view, action, event) -> { if (action != EditorInfo.IME_ACTION_GO) return false; this.navigateDraft(); return true; });
        this.addressDraft.setOnKeyListener((view, key, event) -> { if (key != KeyEvent.KEYCODE_ESCAPE || event.getAction() != KeyEvent.ACTION_DOWN || this.addressInline()) return false; this.closeAddress(); return true; });
        this.inlineAddress = new LinearLayout(this); this.inlineAddress.setOrientation(LinearLayout.HORIZONTAL); this.inlineAddress.setGravity(Gravity.CENTER_VERTICAL);
        this.addressRow = new LinearLayout(this); this.addressRow.setOrientation(LinearLayout.HORIZONTAL); this.addressRow.setGravity(Gravity.CENTER_VERTICAL);
        this.addressRow.setPadding(this.toolbar.getPaddingLeft(), this.toolbar.getPaddingTop(), this.toolbar.getPaddingRight(), this.toolbar.getPaddingBottom());
        this.submitAddress = NativeControls.iconButton(this, "search", text("Search or open address", "Найти или открыть адрес"), view -> this.navigateDraft());
        this.closeAddress = NativeControls.iconButton(this, "close", text("Close address", "Закрыть адрес"), view -> this.closeAddress());
        this.addressRow.addView(this.submitAddress); this.addressRow.addView(this.closeAddress);
        this.addressRow.setVisibility(View.GONE); this.root.addView(this.addressRow, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        this.layoutAddress();
    }

    private void move(View view, LinearLayout parent, int index, LinearLayout.LayoutParams layout) {
        if (view.getParent() == parent) return;
        if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
        parent.addView(view, index, layout);
    }

    private void layoutAddress() {
        if (this.addressDraft == null) return;
        boolean wide = this.addressInline();
        if (wide) {
            this.move(this.addressDraft, this.inlineAddress, 0, new LinearLayout.LayoutParams(0, this.controlHeight(), 1));
            this.move(this.search, this.inlineAddress, this.inlineAddress.getChildCount(), new LinearLayout.LayoutParams(this.search.getLayoutParams()));
            this.move(this.inlineAddress, this.navigation, 3, new LinearLayout.LayoutParams(0, this.controlHeight(), 1));
        } else {
            if (this.inlineAddress.getParent() == this.navigation) this.navigation.removeView(this.inlineAddress);
            this.move(this.search, this.navigation, 3, new LinearLayout.LayoutParams(this.search.getLayoutParams()));
            this.move(this.addressDraft, this.addressRow, 0, new LinearLayout.LayoutParams(0, this.controlHeight(), 1));
        }
        LinearLayout.LayoutParams layout = (LinearLayout.LayoutParams) this.navigation.getLayoutParams();
        int width = wide ? 0 : ViewGroup.LayoutParams.WRAP_CONTENT; float weight = wide ? 1 : 0;
        if (layout.width != width || layout.weight != weight) { layout.width = width; layout.weight = weight; this.navigation.setLayoutParams(layout); }
        this.toolbar.setVisibility(!wide && this.addressExpanded ? View.GONE : View.VISIBLE);
        this.addressRow.setVisibility(!wide && this.addressExpanded ? View.VISIBLE : View.GONE);
    }

    private void showAddress() {
        this.addressExpanded = true;
        this.dismissPopups();
        this.layoutAddress(); this.addressDraft.requestFocus(); this.addressDraft.selectAll();
        this.addressDraft.post(() -> ((InputMethodManager) this.getSystemService(INPUT_METHOD_SERVICE)).showSoftInput(this.addressDraft, InputMethodManager.SHOW_IMPLICIT));
    }

    private void closeAddress() {
        this.addressExpanded = false; this.addressDraft.clearFocus();
        ((InputMethodManager) this.getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(this.addressDraft.getWindowToken(), 0);
        this.layoutAddress();
    }

    private void navigateDraft() {
        if (!this.navigate(this.addressDraft.getText().toString())) return;
        this.addressDirty = false; this.observeAddress(); this.closeAddress();
    }

    private void observeAddress() {
        if (this.addressDraft == null || this.addressDirty || this.currentUrl.contentEquals(this.addressDraft.getText())) return;
        this.updatingAddress = true;
        try { this.addressDraft.setText(this.currentUrl); } finally { this.updatingAddress = false; }
    }

    static JSONArray playbackHistory(android.content.Context context) {
        try { return new JSONArray(context.getSharedPreferences("source-browser", MODE_PRIVATE).getString(HISTORY, "[]")); }
        catch (Exception invalid) { return new JSONArray(); }
    }

    private void recordPlayback(String address, String value) {
        try {
            if (address == null || value == null || value.length() > 8192) return;
            Object decoded = new org.json.JSONTokener(value).nextValue();
            if (!(decoded instanceof String)) return;
            JSONObject played = new JSONObject((String) decoded);
            if (!address.equals(played.optString("url")) || !SourceBrowserUrl.navigable(address)) return;
            String kind = played.optString("kind");
            if (!kind.equals("video") && !kind.equals("audio")) return;
            java.net.URI pageUrl = java.net.URI.create(address);
            String url = new java.net.URI(pageUrl.getScheme(), pageUrl.getAuthority(), pageUrl.getPath(), null, null).toASCIIString();
            String thumbnail = null;
            try {
                YouTubeSource source = YouTubeSource.parse(address);
                url = source.url;
                thumbnail = "https://i.ytimg.com/vi/" + source.videoId + "/mqdefault.jpg";
            } catch (IllegalArgumentException notYouTube) {
                String candidate = played.optString("thumbnail");
                if (!candidate.isEmpty()) {
                    try {
                        java.net.URI image = pageUrl.resolve(candidate);
                        if ("https".equals(image.getScheme()) && pageUrl.getHost().equals(image.getHost()) && image.getPort() == -1 && image.getRawUserInfo() == null && image.getRawQuery() == null && image.getRawFragment() == null) thumbnail = image.toASCIIString();
                    } catch (IllegalArgumentException invalidImage) { /* Play history also works without a thumbnail. */ }
                }
            }
            JSONArray history = playbackHistory(this);
            JSONObject previous = history.optJSONObject(0);
            long now = System.currentTimeMillis();
            if (previous != null && url.equals(previous.optString("url")) && kind.equals(previous.optString("kind")) && now - previous.optLong("playedAt") < 60000) return;
            String title = played.optString("title").trim();
            if (title.isEmpty()) title = pageUrl.getHost();
            JSONArray next = new JSONArray().put(new JSONObject().put("url", url).put("title", title.substring(0, Math.min(300, title.length()))).put("kind", kind).put("thumbnail", thumbnail).put("playedAt", now));
            for (int idx = 0; idx < history.length() && next.length() < 200; idx++) {
                JSONObject entry = history.optJSONObject(idx);
                if (entry != null && (!url.equals(entry.optString("url")) || !kind.equals(entry.optString("kind")))) next.put(entry);
            }
            this.preferences.edit().putString(HISTORY, next.toString()).apply();
        } catch (Exception invalid) { /* The website did not return usable playback metadata. */ }
    }

    private void importPlaylist(String url) {
        if (url == null || this.addingDownload) return;
        this.addingDownload = true;
        this.updateActions();
        new Thread(() -> {
            try {
                JSONObject subscription = new JSONObject().put("enabled", false).put("intervalHours", 24).put("autoDownload", "off").put("quality", this.policy.optInt("defaultQuality"));
                BackgroundTransfers.get(this).feedCommand(new JSONObject().put("type", "import").put("url", url).put("subscription", subscription));
                NativeControls.notice(this, text("Playlist import started in Library.", "Импорт плейлиста запущен в библиотеке."));
            } catch (Exception failure) {
                PlaybackDiagnostics.record("browser.playlist.failed", "Cannot import the selected playlist", failure);
                NativeControls.notice(this, text("Cannot import the playlist. Check the connection and try again.", "Не удалось импортировать плейлист. Проверьте соединение и повторите."));
            } finally { this.runOnUiThread(() -> { this.addingDownload = false; if (!this.isFinishing()) this.updateActions(); }); }
        }, "shravanam-playlist-intake").start();
    }

    /** A website page other than YouTube. Its audio downloads as one file found by the site parsers, the page media or yt-dlp. */
    private boolean sitePage() {
        String url = SourceBrowserUrl.upgrade(this.currentUrl);
        return SourceBrowserUrl.navigable(url) && !SourceBrowserUrl.isYouTubeHost(url);
    }

    private void addSiteDownload(LinearLayout options) {
        TextView note = new TextView(this); note.setTextSize(12); note.setTextColor(Color.rgb(170, 166, 157)); note.setPadding(NativeControls.pixels(this, 4), 0, NativeControls.pixels(this, 4), NativeControls.pixels(this, 6));
        note.setText(text("Shravanam finds the audio of this page and saves it in Downloads.", "Shravanam найдёт аудио этой страницы и сохранит его в «Загрузках»."));
        options.addView(note);
        LinearLayout confirmation = NativeControls.primaryGroup(this); Button confirm = NativeControls.browserButton(this, "", view -> { this.chooseDownload(); this.qualityPopup.dismiss(); });
        NativeControls.downloadLabel(confirm, "download", text("Download audio", "Скачать аудио"), NativeControls.pixels(this, 20)); confirm.setEnabled(this.download.isEnabled());
        confirmation.addView(confirm, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, this.downloadHeight())); options.addView(confirmation);
    }

    private void updateDownloadLabel(int glyph) {
        if (this.sitePage()) {
            NativeControls.downloadLabel(this.download, "volume", text("Audio", "Аудио"), this.downloadGlyph(glyph));
            this.download.setContentDescription(text("Download audio of this page", "Скачать аудио этой страницы"));
            return;
        }
        if (this.playlistOnly()) {
            NativeControls.downloadLabel(this.download, "playlist", text("List", "Список"), this.downloadGlyph(glyph));
            this.download.setContentDescription(text("Import playlist", "Импортировать плейлист"));
            return;
        }
        NativeControls.downloadLabel(this.download, this.audioOnly ? "volume" : "video", this.audioOnly ? text("Audio", "Аудио") : text("Video", "Видео"), this.downloadGlyph(glyph));
        this.download.setContentDescription(this.audioOnly ? text("Download audio", "Скачать аудио") : text("Download video up to ", "Скачать видео до ") + this.quality + "p");
    }

    private PopupWindow popup(View content, int maximumWidth) {
        int available = this.root.getWidth() - this.root.getPaddingLeft() - this.root.getPaddingRight() - NativeControls.pixels(this, 8);
        int width = Math.max(1, Math.min(NativeControls.pixels(this, maximumWidth), available));
        PopupWindow window = new PopupWindow(content, width, ViewGroup.LayoutParams.WRAP_CONTENT, true);
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.setOutsideTouchable(true);
        window.setElevation(NativeControls.pixels(this, 8));
        return window;
    }

    private void dismissPopups() {
        if (this.qualityPopup != null) this.qualityPopup.dismiss();
        if (this.historyPopup != null) this.historyPopup.dismiss();
        if (this.pagePopup != null) this.pagePopup.dismiss();
    }

    private void showHistory() {
        if (this.historyPopup != null && this.historyPopup.isShowing()) { this.historyPopup.dismiss(); return; }
        if (this.qualityPopup != null) this.qualityPopup.dismiss();
        if (this.pagePopup != null) this.pagePopup.dismiss();
        LinearLayout content = NativeControls.popupGroup(this);
        content.setContentDescription(text("Browser playback history", "История воспроизведения в браузере"));
        LinearLayout rows = new LinearLayout(this);
        rows.setOrientation(LinearLayout.VERTICAL);
        JSONArray history = playbackHistory(this);
        int rowHeight = NativeControls.pixels(this, 30);
        for (int idx = 0; idx < Math.min(history.length(), 200); idx++) {
            JSONObject visit = history.optJSONObject(idx);
            if (visit == null) continue;
            String address = visit.optString("url");
            if (!SourceBrowserUrl.navigable(address)) continue;
            String title = visit.optString("title", address);
            Button row = NativeControls.browserButton(this, title, view -> {
                if (!this.navigate(address)) return;
                this.historyPopup.dismiss();
                this.addressDirty = false;
                this.observeAddress();
            });
            row.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
            row.setSingleLine(true); row.setEllipsize(android.text.TextUtils.TruncateAt.END);
            rows.addView(row, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, rowHeight));
        }
        if (rows.getChildCount() == 0) {
            TextView empty = new TextView(this);
            empty.setText(text("No recordings played yet", "Просмотренных записей пока нет"));
            empty.setGravity(Gravity.CENTER_VERTICAL);
            rows.addView(empty, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, rowHeight));
        }
        ScrollView scroll = new ScrollView(this);
        scroll.addView(rows);
        int height = Math.min(rows.getChildCount() * rowHeight, Math.max(rowHeight, this.root.getHeight() / 2));
        content.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, height));
        this.historyPopup = this.popup(content, 320);
        this.historyPopup.showAsDropDown(this.history, 0, NativeControls.pixels(this, 6), Gravity.END);
    }

    private void showPageSettings() {
        if (this.pagePopup != null && this.pagePopup.isShowing()) { this.pagePopup.dismiss(); return; }
        if (this.qualityPopup != null) this.qualityPopup.dismiss();
        if (this.historyPopup != null) this.historyPopup.dismiss();
        String host = SourceBrowserUrl.modeHost(this.currentUrl);
        LinearLayout options = NativeControls.popupGroup(this); options.setContentDescription(text("Page settings", "Настройки страницы"));
        TextView site = new TextView(this); site.setText(host == null ? text("No website page", "Страница сайта не открыта") : host); site.setTextSize(12); site.setTextColor(Color.rgb(170, 166, 157)); site.setPadding(NativeControls.pixels(this, 4), 0, NativeControls.pixels(this, 4), NativeControls.pixels(this, 4));
        options.addView(site);
        options.addView(this.modeToggle(DESKTOP_HOSTS, host, text("Desktop version for this site", "Версия для ПК для этого сайта")), new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, NativeControls.pixels(this, 40)));
        options.addView(this.modeToggle(READER_HOSTS, host, text("Reading mode for this site", "Режим чтения для этого сайта")), new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, NativeControls.pixels(this, 40)));
        this.pagePopup = this.popup(options, 280);
        this.pagePopup.showAsDropDown(this.pageSettings, 0, NativeControls.pixels(this, 6), Gravity.END);
    }

    /** One on/off row of the page settings popup. A check icon shows the on state. */
    private Button modeToggle(String key, String host, String label) {
        Button toggle = NativeControls.browserButton(this, label, null);
        toggle.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        toggle.setEnabled(host != null);
        toggle.setOnClickListener(view -> { boolean enabled = !view.isSelected(); this.setPageMode(key, host, enabled); this.markToggle(toggle, enabled); });
        this.markToggle(toggle, host != null && this.modeHosts(key).contains(host));
        return toggle;
    }

    private void markToggle(Button toggle, boolean on) {
        toggle.setSelected(on);
        int glyph = NativeControls.pixels(this, 20);
        android.graphics.drawable.Drawable icon = on ? ContextCompat.getDrawable(this, this.getResources().getIdentifier("shravanam_browser_check", "drawable", this.getPackageName())) : new ColorDrawable(Color.TRANSPARENT);
        if (icon != null) { icon = icon.mutate(); if (on) icon.setTint(Color.rgb(196, 171, 232)); icon.setBounds(0, 0, glyph, glyph); }
        toggle.setCompoundDrawablePadding(NativeControls.pixels(this, 6));
        toggle.setCompoundDrawables(icon, null, null, null);
    }

    private java.util.Set<String> modeHosts(String key) { return new java.util.HashSet<>(this.preferences.getStringSet(key, java.util.Collections.emptySet())); }

    private boolean modeOn(String key, String url) { String host = SourceBrowserUrl.modeHost(url); return host != null && this.modeHosts(key).contains(host); }

    /** Saves the mode of one site and applies it to the open page: desktop mode reloads the page, reading mode changes it in place. */
    private void setPageMode(String key, String host, boolean enabled) {
        if (host == null) return;
        java.util.Set<String> hosts = this.modeHosts(key);
        if (enabled && hosts.size() >= 500) hosts.remove(hosts.iterator().next());
        if (enabled) hosts.add(host); else hosts.remove(host);
        this.preferences.edit().putStringSet(key, hosts).apply();
        if (this.page == null) return;
        if (key.equals(DESKTOP_HOSTS)) { if (this.applyDesktop(this.currentUrl)) this.page.reload(); }
        else this.page.evaluateJavascript(this.policy.optString("readerMode") + "(" + enabled + ")", null);
    }

    /**
     * Sets the PC user agent, wide layout and zoom of desktop mode when the site of url uses it, or the normal phone settings.
     * Returns true when the settings changed; the page must load again to use them.
     */
    private boolean applyDesktop(String url) {
        boolean desktop = this.modeOn(DESKTOP_HOSTS, url);
        if (this.page == null || desktop == this.desktopApplied) return false;
        this.desktopApplied = desktop;
        WebSettings settings = this.page.getSettings();
        settings.setUserAgentString(desktop ? SourceBrowserUrl.desktopAgent(WebSettings.getDefaultUserAgent(this)) : null);
        settings.setUseWideViewPort(desktop);
        settings.setLoadWithOverviewMode(desktop);
        settings.setSupportZoom(desktop);
        settings.setBuiltInZoomControls(desktop);
        settings.setDisplayZoomControls(false);
        return true;
    }

    /** Applies the desktop layout and the reading view of the page site. The reader script waits for the page load itself. */
    private void applyPageModes(WebView view, String url) {
        if (view != this.page) return;
        if (this.desktopApplied) view.evaluateJavascript(this.policy.optString("desktopViewport"), null);
        if (this.modeOn(READER_HOSTS, url)) view.evaluateJavascript(this.policy.optString("readerMode") + "(true)", null);
    }

    private void saveDownloadOptions() { this.preferences.edit().putBoolean("audioOnly", this.audioOnly).putInt("quality", this.quality).apply(); this.updateActions(); this.refreshPopup(); this.requestPreview(); }

    private void showSettings() {
        if (this.qualityPopup != null && this.qualityPopup.isShowing()) { this.qualityPopup.dismiss(); return; }
        if (this.historyPopup != null) this.historyPopup.dismiss();
        if (this.pagePopup != null) this.pagePopup.dismiss();
        LinearLayout options = NativeControls.popupGroup(this); options.setContentDescription(text("Download options", "Параметры загрузки"));
        this.audioOption = null;
        this.previewText = null;
        if (this.sitePage()) { this.addSiteDownload(options); this.qualityPopup = this.popup(options, 248); this.qualityPopup.showAsDropDown(this.settings, 0, NativeControls.pixels(this, 6), Gravity.END); return; }
        if (!this.playlistOnly()) this.addDownloadOptions(options);
        String playlist = SourceBrowserUrl.playlist(this.currentUrl);
        if (playlist != null) options.addView(NativeControls.browserButton(this, text("Import playlist", "Импорт плейлиста"), view -> { this.qualityPopup.dismiss(); this.importPlaylist(playlist); }));
        this.qualityPopup = this.popup(options, 248);
        this.qualityPopup.setOnDismissListener(this::cancelPreview);
        this.refreshPopup(); this.qualityPopup.showAsDropDown(this.settings, 0, NativeControls.pixels(this, 6), Gravity.END); this.requestPreview();
    }

    private void addDownloadOptions(LinearLayout options) {
        LinearLayout modes = NativeControls.iconGroup(this);
        this.audioOption = NativeControls.browserButton(this, text("Audio", "Аудио"), view -> { this.audioOnly = true; this.saveDownloadOptions(); });
        this.videoOption = NativeControls.browserButton(this, text("Video", "Видео"), view -> { this.audioOnly = false; this.saveDownloadOptions(); });
        modes.addView(this.audioOption); modes.addView(this.videoOption); options.addView(modes);
        this.qualities = NativeControls.iconGroup(this); JSONArray values = this.policy.optJSONArray("qualities");
        for (int index = 0; index < values.length(); index++) { int value = values.optInt(index); Button option = NativeControls.browserButton(this, value + "p", view -> { this.quality = value; this.saveDownloadOptions(); }); option.setTag(value); this.qualities.addView(option); }
        options.addView(this.qualities);
        LinearLayout estimate = NativeControls.iconGroup(this); this.previewText = new TextView(this); this.previewText.setTextSize(12); this.previewText.setTextColor(Color.rgb(170, 166, 157)); this.previewText.setGravity(Gravity.CENTER_VERTICAL); this.previewText.setMaxLines(2);
        estimate.addView(this.previewText, new LinearLayout.LayoutParams(0, NativeControls.pixels(this, 44), 1));
        this.previewRetry = NativeControls.iconButton(this, "refresh", text("Retry download size", "Повторить оценку размера"), view -> this.requestPreview()); estimate.addView(this.previewRetry, new LinearLayout.LayoutParams(NativeControls.pixels(this, 32), NativeControls.pixels(this, 44))); NativeControls.iconSize(this.previewRetry, NativeControls.pixels(this, 32), NativeControls.pixels(this, 44), NativeControls.pixels(this, 20)); options.addView(estimate);
        LinearLayout confirmation = NativeControls.primaryGroup(this); this.confirmDownload = NativeControls.browserButton(this, "", view -> { this.chooseDownload(); this.qualityPopup.dismiss(); }); confirmation.addView(this.confirmDownload, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, this.downloadHeight())); options.addView(confirmation);
    }

    private void refreshPopup() {
        if (this.audioOption == null) return;
        this.audioOption.setSelected(this.audioOnly); this.videoOption.setSelected(!this.audioOnly); this.qualities.setVisibility(this.audioOnly ? View.GONE : View.VISIBLE);
        for (int index = 0; index < this.qualities.getChildCount(); index++) { View option = this.qualities.getChildAt(index); option.setSelected(Integer.valueOf(this.quality).equals(option.getTag())); }
        this.confirmDownload.setEnabled(this.download.isEnabled() && !this.playlistOnly()); NativeControls.downloadLabel(this.confirmDownload, "download", text("Download", "Скачать"), NativeControls.pixels(this, 20));
    }

    private void cancelPreview() { if (this.preview != null) this.preview.cancel(); this.preview = null; }

    private void requestPreview() {
        this.cancelPreview(); if (this.previewText == null || this.qualityPopup == null || !this.qualityPopup.isShowing()) return;
        String actual = this.page != null && this.page.getUrl() != null ? this.page.getUrl() : this.currentUrl;
        final String url; try { url = YouTubeSource.parse(actual).url; } catch (IllegalArgumentException failure) { this.previewText.setText(text("No video selected", "Ролик не выбран")); this.previewRetry.setEnabled(false); return; }
        boolean audio = this.audioOnly; int quality = this.quality; DownloadPreview operation = new DownloadPreview(this); this.preview = operation; this.previewText.setText(text("Reading size…", "Уточняем размер…")); this.previewRetry.setEnabled(false);
        new Thread(() -> {
            try {
                JSONObject result = operation.read(url, audio, quality);
                this.runOnUiThread(() -> { if (!this.previewCurrent(operation, url, audio, quality)) return; long bytes = result.optLong("bytes", 0); String size = bytes > 0 ? "≈ " + String.format(java.util.Locale.getDefault(), "%.1f MB", bytes / 1000000.0) : text("Size unknown", "Размер неизвестен"); String format = result.optString("format"); this.previewText.setText(format.isEmpty() ? size : format + " · " + size); this.previewRetry.setEnabled(true); });
            } catch (Exception | LinkageError failure) {
                this.runOnUiThread(() -> { if (!this.previewCurrent(operation, url, audio, quality)) return; this.previewText.setText(text("Size unknown", "Размер неизвестен")); this.previewRetry.setEnabled(true); });
            }
        }, "shravanam-download-preview").start();
    }

    private boolean previewCurrent(DownloadPreview operation, String url, boolean audio, int quality) {
        if (this.isFinishing() || !this.resumed || this.preview != operation || this.qualityPopup == null || !this.qualityPopup.isShowing() || audio != this.audioOnly || quality != this.quality) return false;
        try { return url.equals(YouTubeSource.parse(this.page != null && this.page.getUrl() != null ? this.page.getUrl() : this.currentUrl).url); } catch (IllegalArgumentException failure) { return false; }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        this.setIntent(intent);
        this.currentUrl = SourceBrowserUrl.address(intent.getStringExtra("address"));
        this.observeAddress();
        if (this.page != null) { this.applyDesktop(this.currentUrl); this.page.loadUrl(this.currentUrl); }
    }

    @Override protected void onResume() {
        super.onResume();
        if (this.isFinishing() || this.policy == null) return;
        this.resumed = true;
        if (this.page == null) this.createPage();
    }

    @Override protected void onPause() {
        this.resumed = false;
        this.dismissPopups();
        this.destroyPage();
        // Save the site sign-in now so background subscriptions of site-session hosts can use it.
        try { SiteCookies.manager().flush(); } catch (RuntimeException failure) { PlaybackDiagnostics.record("browser.cookies.failed", "Cannot save site sign-in; sign in again if site pages need it", failure); }
        super.onPause();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putString("address", this.currentUrl);
        if (this.addressDraft != null) state.putString("addressDraft", this.addressDraft.getText().toString());
        state.putBoolean("addressExpanded", this.addressExpanded); state.putBoolean("addressDirty", this.addressDirty);
        if (this.downloadUrl != null) { state.putString("downloadUrl", this.downloadUrl); state.putBoolean("downloadAudioOnly", this.downloadAudioOnly); state.putInt("downloadQuality", this.downloadQuality); }
        if (this.playUrl != null) { state.putString("playUrl", this.playUrl); state.putBoolean("playAudioOnly", this.playAudioOnly); }
        super.onSaveInstanceState(state);
    }

    @Override protected void onDestroy() { this.cancelPreview(); this.dismissPopups(); super.onDestroy(); }

    private void createPage() {
        // This is a website view, never a Capacitor view. Do not attach any native JS bridge.
        this.page = new WebView(this);
        this.desktopApplied = false;
        this.page.post(this.samplePlayback);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) WebViewCompat.setProfile(this.page, SiteCookies.PROFILE);
        WebSettings settings = this.page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        // Links with target="blank" (audioveda.ru tags, recordings and the mp3 link) open in this same view, never a new window.
        // Scripts still cannot open windows without a tap.
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        try {
            String preload = SourceScripts.get(this).preload();
            if (!preload.isEmpty()) {
                if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) throw new IllegalStateException("Document-start scripts are unavailable");
                WebViewCompat.addDocumentStartJavaScript(this.page, preload, SourceScripts.get(this).originRules());
            }
        } catch (Exception failure) {
            this.page.removeCallbacks(this.samplePlayback);
            this.page.destroy();
            this.page = null;
            this.updateActions();
            NativeControls.notice(this, text("Site scripts unavailable. Check Settings or update Android WebView.", "Скрипты недоступны. Проверьте настройки или обновите Android WebView."));
            PlaybackDiagnostics.record("browser.scripts.load.failed", "Cannot attach site scripts", failure);
            return;
        }
        this.page.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean gesture, Message result) { return false; }
        });
        this.page.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { SourceBrowserActivity.this.pageLoading = true; SourceBrowserActivity.this.updateActions(); if (view == SourceBrowserActivity.this.page) SourceBrowserActivity.this.applyDesktop(url); }
            @Override public void onPageCommitVisible(WebView view, String url) { SourceBrowserActivity.this.applyPageModes(view, url); }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String target = request.getUrl().toString();
                if (SourceBrowserUrl.navigable(target) || SourceBrowserActivity.this.insecureAllowed(target)) {
                    // A link to a site with another desktop mode loads again with that user agent. Redirects and form posts keep loading.
                    if (!request.isForMainFrame() || !SourceBrowserActivity.this.applyDesktop(target) || request.isRedirect() || !"GET".equalsIgnoreCase(request.getMethod())) return false;
                    view.loadUrl(target);
                    return true;
                }
                String upgraded = SourceBrowserUrl.upgrade(target);
                if (request.isForMainFrame() && !upgraded.equals(target) && SourceBrowserUrl.navigable(upgraded)) {
                    // A plain http:// page or redirect opens as the same HTTPS address, as browsers do. If HTTPS does not connect,
                    // onReceivedError opens the http:// address instead.
                    String host = android.net.Uri.parse(upgraded).getHost();
                    if (SourceBrowserActivity.this.allowUpgrade(host)) { SourceBrowserActivity.this.upgradedTo = upgraded; view.loadUrl(upgraded); return true; }
                    // The site keeps sending HTTPS back to HTTP: let it work over HTTP and warn.
                    SourceBrowserActivity.this.useHttp(host);
                    return false;
                }
                if (request.isForMainFrame()) NativeControls.notice(SourceBrowserActivity.this, SourceBrowserActivity.this.text("Only HTTPS pages can open here.", "Здесь можно открывать только HTTPS-страницы."));
                return true;
            }
            @Override public void onReceivedSslError(WebView view, android.webkit.SslErrorHandler handler, android.net.http.SslError error) {
                handler.cancel();
                SourceBrowserActivity.this.httpsFailed(error.getUrl());
            }
            @Override public void doUpdateVisitedHistory(WebView view, String url, boolean reload) { SourceBrowserActivity.this.locationChanged(url); }
            @Override public void onPageFinished(WebView view, String url) { SourceBrowserActivity.this.pageLoading = false; SourceBrowserActivity.this.locationChanged(url); SourceBrowserActivity.this.applyPageModes(view, url); }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) return;
                if (!SourceBrowserActivity.this.httpsFailed(request.getUrl().toString())) SourceBrowserActivity.this.pageFailed();
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) { if (request.isForMainFrame()) SourceBrowserActivity.this.pageFailed(); }
        });
        // A file link of a site (for example the mp3 of audioveda.ru) is saved by Shravanam; the WebView itself saves no files.
        this.page.setDownloadListener((url, agent, disposition, type, size) -> { if (SourceBrowserUrl.isYouTubeHost(this.currentUrl)) this.showSettings(); else this.downloadLink(url); });
        this.root.addView(this.page, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        this.updateActions();
        this.applyDesktop(this.currentUrl);
        this.page.loadUrl(this.currentUrl);
    }

    private final java.util.ArrayDeque<long[]> upgrades = new java.util.ArrayDeque<>();
    private String upgradeHost;
    /** The HTTPS address that the last upgrade loaded instead of an http:// address. */
    private String upgradedTo;
    /** Hosts whose HTTPS does not work, so their pages stay on plain HTTP until this screen closes. */
    private final java.util.Set<String> insecureHosts = new java.util.HashSet<>();

    /** True for an http:// address of a host that already uses HTTP because its HTTPS does not work. */
    private boolean insecureAllowed(String url) {
        if (url == null || !url.regionMatches(true, 0, "http://", 0, 7)) return false;
        String upgraded = SourceBrowserUrl.upgrade(url);
        return SourceBrowserUrl.navigable(upgraded) && this.insecureHosts.contains(android.net.Uri.parse(upgraded).getHost());
    }

    private void useHttp(String host) {
        if (host == null || !this.insecureHosts.add(host)) return;
        NativeControls.notice(this, this.text(host + " opened without encryption (HTTP) because its HTTPS does not work. Do not enter important passwords here.", host + " открыт без шифрования (HTTP), потому что HTTPS у сайта не работает. Не вводите здесь важные пароли."));
    }

    /**
     * Called when a main page failed. When it is the HTTPS address of an upgrade, the http:// address loads instead with a warning.
     * Returns false for other failures.
     */
    private boolean httpsFailed(String url) {
        if (url == null || this.page == null || !url.equals(this.upgradedTo)) return false;
        String plain = SourceBrowserUrl.plain(url);
        this.upgradedTo = null;
        if (plain == null) return false;
        this.useHttp(android.net.Uri.parse(url).getHost());
        this.page.loadUrl(plain);
        return true;
    }

    /** At most 3 HTTPS upgrades to one host in 10 seconds (src/sources.ts sourceUpgradeLimit); more means the site sends HTTPS back to HTTP. */
    private boolean allowUpgrade(String host) {
        long now = android.os.SystemClock.elapsedRealtime();
        if (host == null || !host.equals(this.upgradeHost)) { this.upgrades.clear(); this.upgradeHost = host; }
        while (!this.upgrades.isEmpty() && now - this.upgrades.peekFirst()[0] >= 10000) this.upgrades.removeFirst();
        if (this.upgrades.size() >= 3) return false;
        this.upgrades.addLast(new long[] { now });
        return true;
    }

    private void destroyPage() {
        if (this.page == null) return;
        this.root.removeView(this.page);
        this.page.stopLoading();
        this.page.onPause();
        this.page.setWebViewClient(new WebViewClient());
        this.page.setWebChromeClient(null);
        this.page.removeCallbacks(this.samplePlayback);
        this.page.destroy();
        this.page = null;
        this.pageLoading = false;
    }

    private void locationChanged(String url) {
        if (!this.resumed || !SourceBrowserUrl.navigable(url) && !this.insecureAllowed(url)) return;
        if (!url.equals(this.currentUrl) && this.qualityPopup != null) this.qualityPopup.dismiss();
        this.currentUrl = url;
        this.observeAddress();
        this.updateActions();
    }

    private boolean playlistOnly() {
        try { YouTubeSource.parse(this.currentUrl); return false; }
        catch (IllegalArgumentException invalid) { return SourceBrowserUrl.playlist(this.currentUrl) != null; }
    }

    private void updateActions() {
        boolean supported;
        try { YouTubeSource.parse(this.currentUrl); supported = true; }
        catch (IllegalArgumentException failure) { supported = false; }
        boolean ready = (supported || this.playlistOnly() || this.sitePage()) && !this.addingDownload && !this.pageLoading;
        this.backward.setEnabled(this.page != null && this.page.canGoBack() && !this.addingDownload);
        this.forward.setEnabled(this.page != null && this.page.canGoForward() && !this.addingDownload);
        this.reload.setEnabled(!this.addingDownload);
        this.search.setEnabled(!this.addingDownload);
        this.download.setEnabled(ready); this.download.setAlpha(ready ? 1f : .45f); this.updateDownloadLabel(this.toolbarGlyph > 0 ? this.toolbarGlyph : NativeControls.pixels(this, 20));
    }

    private void chooseDownload() {
        String actual = this.page != null && this.page.getUrl() != null ? this.page.getUrl() : this.currentUrl;
        if (this.playlistOnly()) { this.importPlaylist(SourceBrowserUrl.playlist(actual)); return; }
        if (this.sitePage()) { this.downloadLink(actual); return; }
        try { this.downloadUrl = YouTubeSource.parse(actual).url; }
        catch (IllegalArgumentException failure) { NativeControls.notice(this, text("Open one recorded YouTube video first.", "Сначала откройте один записанный ролик YouTube.")); return; }
        this.downloadAudioOnly = this.audioOnly; this.downloadQuality = this.quality;
        this.startWithPermission();
    }

    /** Queues the audio of a site page or of a media link, for example the mp3 behind the "Download" link of audioveda.ru. */
    private void downloadLink(String url) {
        String address = SourceBrowserUrl.upgrade(url);
        if (address == null || !address.startsWith("https://")) return;
        this.downloadUrl = address; this.downloadAudioOnly = true; this.downloadQuality = this.quality;
        this.startWithPermission();
    }

    private void startWithPermission() {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) this.notifications.launch("android.permission.POST_NOTIFICATIONS");
        else this.startDownload();
    }

    private void startDownload() {
        if (this.downloadUrl == null || this.isFinishing() || this.addingDownload) return;
        String url = this.downloadUrl; boolean audio = this.downloadAudioOnly; int quality = this.downloadQuality; this.downloadUrl = null; this.addingDownload = true; this.updateActions();
        new Thread(() -> {
            try {
                DownloadService.enqueue(this, url, audio, quality, null);
                this.runOnUiThread(() -> { this.playUrl = url; this.playAudioOnly = audio; });
                NativeControls.notice(this, text("Downloading. Close Browser to play it now.", "Загрузка началась. Закройте браузер, чтобы сразу слушать."));
            } catch (Exception failure) {
                PlaybackDiagnostics.record("browser.download.failed", "Cannot start selected transfer", failure);
                String message = failure instanceof java.io.IOException ? text("Cannot save this download. Existing files were kept.", "Не удалось сохранить загрузку. Существующие файлы сохранены.")
                    : failure.getCause() instanceof IllegalArgumentException ? text("No audio found on this page. Open the page of one recording and try again.", "На этой странице не найдено аудио. Откройте страницу одной записи и повторите.")
                    : text("Android could not start this download.", "Android не смог запустить загрузку.");
                NativeControls.notice(this, message);
            } finally { this.runOnUiThread(() -> { this.addingDownload = false; if (!this.isFinishing()) this.updateActions(); }); }
        }, "shravanam-download-intake").start();
    }

    private void pageFailed() { this.pageLoading = false; this.updateActions(); NativeControls.notice(this, text("Cannot load this page. Check the address and connection, then reload.", "Не удалось загрузить страницу. Проверьте соединение и адрес, затем обновите её.")); }

    private boolean navigate(String value) {
        try {
            this.currentUrl = SourceBrowserUrl.address(value);
            // A typed http:// address opens over HTTPS first; onReceivedError opens the http:// address if HTTPS does not connect.
            boolean typedHttp = value != null && value.trim().regionMatches(true, 0, "http://", 0, 7);
            this.upgradedTo = typedHttp ? this.currentUrl : null;
            String host = android.net.Uri.parse(this.currentUrl).getHost();
            String target = typedHttp && this.insecureHosts.contains(host) ? SourceBrowserUrl.plain(this.currentUrl) : this.currentUrl;
            if (this.page == null) this.createPage(); else { this.applyDesktop(target); this.page.loadUrl(target); }
            return true;
        } catch (IllegalArgumentException failure) { NativeControls.notice(this, text("Enter an HTTPS address, for example https://m.youtube.com, or a search.", "Введите HTTPS-адрес, например https://m.youtube.com, или поисковый запрос.")); return false; }
    }

    // Every explicit exit (Close, Back on the first page) finishes here. Playback opens the same address in the selected mode; it reads the
    // shared cache that the download fills, so no byte is transferred twice. A system-destroyed browser does not start playback.
    @Override public void finish() {
        if (!this.isFinishing()) this.playStarted();
        super.finish();
    }

    private void playStarted() {
        String url = this.playUrl;
        this.playUrl = null;
        if (url == null) return;
        PlaybackService service = PlaybackService.instance;
        if (service == null) { PlaybackDiagnostics.record("browser.play.skipped", "The player service is not running; the download continues"); return; }
        try {
            com.getcapacitor.JSObject command = new com.getcapacitor.JSObject().put("type", "open-youtube").put("url", url).put("audioOnly", this.playAudioOnly);
            service.command(command);
            NativeVideoActivity.present(this, service, command);
            PlaybackDiagnostics.record("browser.play.started", "Playback of the downloading recording started after closing Browser audioOnly=" + this.playAudioOnly);
        } catch (RuntimeException failure) { PlaybackDiagnostics.record("browser.play.failed", "Cannot start playback after closing Browser; the download continues", failure); }
    }

    private void back() { if (!this.addressInline() && this.addressExpanded) this.closeAddress(); else if (this.page != null && this.page.canGoBack()) this.page.goBack(); else this.finish(); }

    @Override public void onUserInteraction() { super.onUserInteraction(); PlaybackService.interfaceActivity(); }

}

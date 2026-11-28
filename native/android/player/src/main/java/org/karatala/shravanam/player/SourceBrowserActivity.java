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
import android.graphics.drawable.ColorDrawable;
import android.content.res.ColorStateList;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.app.AlertDialog;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import android.content.pm.PackageManager;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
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
    private ImageButton backward;
    private ImageButton forward;
    private ImageButton reload;
    private ImageButton search;
    private ImageButton open;
    private ImageButton listen;
    private ImageButton watch;
    private ImageButton download;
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
    private WebView page;
    private PlaybackConnection connection;
    private String currentUrl = "https://m.youtube.com";
    private boolean resumed;
    private boolean handingOff;
    private boolean pageLoading;
    private String downloadUrl;
    private boolean downloadAudioOnly;
    private int downloadQuality;
    private final ActivityResultLauncher<String> notifications = this.registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> this.startDownload());
    private final ActivityResultLauncher<Intent> files = this.registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) return;
        Intent selected = result.getData(), launch = this.getPackageManager().getLaunchIntentForPackage(this.getPackageName());
        if (launch == null || launch.getComponent() == null) { NativeControls.notice(this, text("Cannot open this file. Return to Library and use Open files.", "Не удалось открыть файл. Вернитесь в библиотеку и нажмите «Открыть файлы».")); return; }
        Intent intake = new Intent(Intent.ACTION_VIEW).setComponent(launch.getComponent()).setData(selected.getData()); intake.setClipData(selected.getClipData());
        intake.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP | selected.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION));
        this.startActivity(intake); this.finish();
    });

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
        this.audioOnly = this.policy.optBoolean("defaultAudioOnly");
        this.quality = savedQuality instanceof Integer && this.qualityAllowed((Integer) savedQuality) ? (Integer) savedQuality : this.policy.optInt("defaultQuality");
        if (savedState != null && savedState.getString("downloadUrl") != null) { this.downloadUrl = savedState.getString("downloadUrl"); this.downloadAudioOnly = savedState.getBoolean("downloadAudioOnly"); this.downloadQuality = savedState.getInt("downloadQuality"); }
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
        this.open = this.icon(this.navigation, "folder_open", text("Open files", "Открыть файлы"), view -> this.chooseFiles());
        this.toolbar.addView(this.navigation); this.spacer();
        LinearLayout modes = NativeControls.iconGroup(this);
        this.listen = this.icon(modes, "volume", text("Listen", "Слушать"), view -> this.handOff(true));
        this.watch = this.icon(modes, "video", text("Watch", "Смотреть"), view -> this.handOff(false));
        this.toolbar.addView(modes); this.spacer();
        this.download = this.icon(this.toolbar, "download", text("Download", "Скачать"), view -> this.chooseDownload()); this.spacer();
        this.settings = this.icon(this.toolbar, "settings", text("Download quality", "Качество загрузки"), view -> this.showSettings());
        this.icon(this.toolbar, "help", text("Browser help", "Справка браузера"), view -> this.showHelp());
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
            while ((count = input.read(bytes)) != -1) { if (output.size() + count > 16384) throw new IllegalArgumentException("Browser policy exceeds its bound"); output.write(bytes, 0, count); }
            JSONObject result = new JSONObject(output.toString(StandardCharsets.UTF_8.name())); result.getJSONArray("sizes"); result.getJSONArray("qualities"); result.getInt("height"); result.getInt("addressInlineAt"); return result;
        }
    }

    private ImageButton icon(LinearLayout parent, String name, String label, View.OnClickListener action) {
        ImageButton button = NativeControls.iconButton(this, name, label, action); parent.addView(button); this.icons.add(button);
        NativeControls.iconSize(button, NativeControls.pixels(this, this.policy.optJSONArray("sizes").optJSONObject(0).optInt("button")), this.controlHeight(), NativeControls.pixels(this, this.policy.optJSONArray("sizes").optJSONObject(0).optInt("icon")));
        return button;
    }

    private int controlHeight() { return NativeControls.pixels(this, this.policy.optInt("height")) - this.toolbar.getPaddingTop() - this.toolbar.getPaddingBottom(); }

    private void spacer() { View spacer = new View(this); this.spacers.add(spacer); this.toolbar.addView(spacer, new LinearLayout.LayoutParams(NativeControls.pixels(this, 4), 1)); }

    private void resizeToolbar(int width) {
        if (width <= 0) return;
        this.toolbarWidth = width;
        float density = this.getResources().getDisplayMetrics().density; JSONObject size = null; JSONArray sizes = this.policy.optJSONArray("sizes");
        for (int index = 0; index < sizes.length(); index++) { JSONObject candidate = sizes.optJSONObject(index); size = candidate; if (width / density < candidate.optInt("below")) break; }
        if (size == null) return;
        int button = NativeControls.pixels(this, Math.max(1, Math.min(size.optInt("button"), (int) Math.floor((width / density - this.policy.optInt("reservedWidth")) / this.policy.optInt("controlCount")))));
        int glyph = Math.max(1, Math.min(NativeControls.pixels(this, size.optInt("icon")), button - NativeControls.pixels(this, 6)));
        for (ImageButton icon : this.icons) NativeControls.iconSize(icon, button, this.controlHeight(), glyph);
        NativeControls.iconSize(this.submitAddress, button, this.controlHeight(), glyph); NativeControls.iconSize(this.closeAddress, button, this.controlHeight(), glyph);
        int gap = this.addressInline() ? glyph : Math.max(NativeControls.pixels(this, 4), Math.min(glyph, (width - NativeControls.pixels(this, 16) - this.icons.size() * button) / this.spacers.size()));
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
        if (this.qualityPopup != null) this.qualityPopup.dismiss();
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

    private void chooseFiles() {
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "audio/*", "video/*", "application/ogg" }).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try { this.files.launch(picker); }
        catch (Exception failure) { NativeControls.notice(this, text("Cannot open the file picker. Enable a document provider and try again.", "Не удалось открыть выбор файлов. Включите приложение для выбора документов и повторите.")); }
    }

    private void showSettings() {
        if (this.qualityPopup != null && this.qualityPopup.isShowing()) { this.qualityPopup.dismiss(); return; }
        LinearLayout options = NativeControls.iconGroup(this); int padding = NativeControls.pixels(this, 6); options.setPadding(padding, padding, padding, padding);
        options.setContentDescription(text("Download video quality", "Качество скачиваемого видео"));
        JSONArray qualities = this.policy.optJSONArray("qualities");
        for (int index = 0; index < qualities.length(); index++) {
            int value = qualities.optInt(index);
            Button option = NativeControls.button(this, value + "p", view -> { this.quality = value; this.preferences.edit().putInt("quality", value).apply(); this.qualityPopup.dismiss(); });
            option.setSelected(value == this.quality); option.setBackgroundTintList(ColorStateList.valueOf(Color.rgb(value == this.quality ? 132 : 38, value == this.quality ? 97 : 37, value == this.quality ? 175 : 35)));
            options.addView(option, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, this.controlHeight()));
        }
        this.qualityPopup = new PopupWindow(options, ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, true);
        this.qualityPopup.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT)); this.qualityPopup.setOutsideTouchable(true); this.qualityPopup.setElevation(NativeControls.pixels(this, 8));
        this.qualityPopup.showAsDropDown(this.settings, 0, NativeControls.pixels(this, 6), Gravity.END);
    }

    private void showHelp() {
        new AlertDialog.Builder(this).setTitle(text("Browser", "Браузер")).setMessage(text("Back, Forward and Reload navigate the website. On a narrow screen, Search replaces this row with an address field. Enter an HTTPS address or YouTube search and press Search. Close, Back or Escape keeps the draft without opening it. Folder opens local audio and video files.\n\nAudio and Video open the current YouTube recording in the player and select the mode used by Download. The website itself stays muted, so it cannot create a second soundtrack.\n\nDownload adds the current video to Library Downloads. Settings selects the maximum saved video quality; audio is saved without video. Site scripts are in the main Settings. Close returns to Shravanam without stopping playback.", "Назад, Вперёд и Обновить управляют страницей. На узком экране лупа заменяет эту строку полем адреса. Введите HTTPS-адрес или запрос YouTube и нажмите поиск. Закрытие, Назад или Escape сохраняет черновик без перехода. Папка открывает локальные аудио- и видеофайлы.\n\nЗвук и Видео открывают текущий ролик YouTube в плеере и выбирают режим для загрузки. Сам сайт остаётся без звука, чтобы не создавать второй звуковой поток.\n\nЗагрузка добавляет текущий ролик в «Библиотека → Загрузки». Настройки выбирают максимальное качество сохранённого видео; аудио сохраняется без видео. Скрипты сайтов находятся в основных настройках. Закрыть возвращает в Shravanam, сохраняя воспроизведение.")).setPositiveButton(android.R.string.ok, null).show();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        this.setIntent(intent);
        this.currentUrl = SourceBrowserUrl.address(intent.getStringExtra("address"));
        this.observeAddress();
        if (this.page != null) this.page.loadUrl(this.currentUrl);
    }

    @Override protected void onResume() {
        super.onResume();
        if (this.isFinishing() || this.policy == null) return;
        this.resumed = true;
        this.handingOff = false;
        if (this.page == null) this.createPage();
    }

    @Override protected void onPause() {
        this.resumed = false;
        if (this.qualityPopup != null) this.qualityPopup.dismiss();
        this.destroyPage();
        if (this.connection != null) this.connection.close();
        this.connection = null;
        super.onPause();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putString("address", this.currentUrl);
        if (this.addressDraft != null) state.putString("addressDraft", this.addressDraft.getText().toString());
        state.putBoolean("addressExpanded", this.addressExpanded); state.putBoolean("addressDirty", this.addressDirty);
        if (this.downloadUrl != null) { state.putString("downloadUrl", this.downloadUrl); state.putBoolean("downloadAudioOnly", this.downloadAudioOnly); state.putInt("downloadQuality", this.downloadQuality); }
        super.onSaveInstanceState(state);
    }

    @Override protected void onDestroy() { if (this.qualityPopup != null) this.qualityPopup.dismiss(); super.onDestroy(); }

    private void createPage() {
        // This is a website view, never a Capacitor view. Do not attach any native JS bridge.
        this.page = new WebView(this);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) WebViewCompat.setProfile(this.page, "ShravanamSources");
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MUTE_AUDIO)) {
            this.page.destroy();
            this.page = null;
            this.updateActions();
            NativeControls.notice(this, text("Update Android System WebView to use the source browser.", "Обновите Android System WebView для встроенного браузера."));
            return;
        }
        WebViewCompat.setAudioMuted(this.page, true);
        WebSettings settings = this.page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        try {
            String preload = SourceScripts.get(this).preload();
            if (!preload.isEmpty()) {
                if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) throw new IllegalStateException("Document-start scripts are unavailable");
                WebViewCompat.addDocumentStartJavaScript(this.page, preload, SourceScripts.get(this).originRules());
            }
        } catch (Exception failure) {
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
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { SourceBrowserActivity.this.pageLoading = true; SourceBrowserActivity.this.updateActions(); }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (SourceBrowserUrl.navigable(request.getUrl().toString())) return false;
                if (request.isForMainFrame()) NativeControls.notice(SourceBrowserActivity.this, SourceBrowserActivity.this.text("Only HTTPS pages can open here.", "Здесь можно открывать только HTTPS-страницы."));
                return true;
            }
            @Override public void doUpdateVisitedHistory(WebView view, String url, boolean reload) { SourceBrowserActivity.this.locationChanged(url); }
            @Override public void onPageFinished(WebView view, String url) { SourceBrowserActivity.this.pageLoading = false; SourceBrowserActivity.this.locationChanged(url); }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) { if (request.isForMainFrame()) SourceBrowserActivity.this.pageFailed(); }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) { if (request.isForMainFrame()) SourceBrowserActivity.this.pageFailed(); }
        });
        this.page.setDownloadListener((url, agent, disposition, type, size) -> NativeControls.notice(this, text("Use Download above to save the current YouTube video.", "Для сохранения текущего ролика YouTube нажмите «Скачать» сверху.")));
        this.root.addView(this.page, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        this.updateActions();
        this.page.loadUrl(this.currentUrl);
    }

    private void destroyPage() {
        if (this.page == null) return;
        this.root.removeView(this.page);
        this.page.stopLoading();
        this.page.onPause();
        this.page.setWebViewClient(new WebViewClient());
        this.page.setWebChromeClient(null);
        this.page.destroy();
        this.page = null;
        this.pageLoading = false;
    }

    private void locationChanged(String url) {
        if (!this.resumed || !SourceBrowserUrl.navigable(url)) return;
        this.currentUrl = url;
        this.observeAddress();
        this.updateActions();
    }

    private void updateActions() {
        boolean supported;
        try { YouTubeSource.parse(this.currentUrl); supported = true; }
        catch (IllegalArgumentException failure) { supported = false; }
        boolean ready = supported && !this.handingOff && !this.pageLoading;
        this.backward.setEnabled(this.page != null && this.page.canGoBack() && !this.handingOff);
        this.forward.setEnabled(this.page != null && this.page.canGoForward() && !this.handingOff);
        this.reload.setEnabled(!this.handingOff);
        this.search.setEnabled(!this.handingOff); this.open.setEnabled(!this.handingOff);
        this.listen.setEnabled(ready); this.listen.setSelected(this.audioOnly);
        this.watch.setEnabled(ready); this.watch.setSelected(!this.audioOnly);
        this.download.setEnabled(ready);
    }

    private void chooseDownload() {
        String actual = this.page != null && this.page.getUrl() != null ? this.page.getUrl() : this.currentUrl;
        try { this.downloadUrl = YouTubeSource.parse(actual).url; }
        catch (IllegalArgumentException failure) { NativeControls.notice(this, text("Open one recorded YouTube video first.", "Сначала откройте один записанный ролик YouTube.")); return; }
        this.downloadAudioOnly = this.audioOnly; this.downloadQuality = this.quality;
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) this.notifications.launch("android.permission.POST_NOTIFICATIONS");
        else this.startDownload();
    }

    private void startDownload() {
        if (this.downloadUrl == null || this.isFinishing()) return;
        String url = this.downloadUrl; this.downloadUrl = null;
        try {
            DownloadService.enqueue(this, url, this.downloadAudioOnly, this.downloadQuality, null);
            NativeControls.notice(this, text("Added to Downloads.", "Добавлено в «Загрузки»."));
        } catch (Exception failure) {
            PlaybackDiagnostics.record("browser.download.failed", "Cannot start selected YouTube transfer", failure);
            NativeControls.notice(this, text("Cannot add download. Check storage and retry in Library.", "Не удалось добавить загрузку. Проверьте память и повторите в библиотеке."));
        }
    }

    private void pageFailed() { this.pageLoading = false; this.updateActions(); NativeControls.notice(this, text("Cannot load this page. Check the address and connection, then reload.", "Не удалось загрузить страницу. Проверьте соединение и адрес, затем обновите её.")); }

    private boolean navigate(String value) {
        try {
            this.currentUrl = SourceBrowserUrl.address(value);
            if (this.page == null) this.createPage(); else this.page.loadUrl(this.currentUrl);
            return true;
        } catch (IllegalArgumentException failure) { NativeControls.notice(this, text("Enter an HTTPS address, for example https://m.youtube.com, or a search.", "Введите HTTPS-адрес, например https://m.youtube.com, или поисковый запрос.")); return false; }
    }

    private void back() { if (!this.addressInline() && this.addressExpanded) this.closeAddress(); else if (this.page != null && this.page.canGoBack()) this.page.goBack(); else this.finish(); }

    private void handOff(boolean audioOnly) {
        if (this.handingOff) return;
        String source = this.page != null && this.page.getUrl() != null ? this.page.getUrl() : this.currentUrl;
        try { YouTubeSource.parse(source); }
        catch (IllegalArgumentException failure) { NativeControls.notice(this, text("Open one recorded YouTube video first.", "Сначала откройте один записанный ролик YouTube.")); return; }
        this.audioOnly = audioOnly;
        this.handingOff = true;
        this.updateActions();
        if (this.connection != null) this.connection.close();
        this.connection = new PlaybackConnection(this, connected -> {
            this.destroyPage();
            JSObject command = new JSObject().put("type", "open-youtube").put("url", source).put("audioOnly", audioOnly);
            connected.command(command);
            NativeVideoActivity.present(this, connected, command);
            this.finish();
        }, () -> {
            this.handingOff = false;
            this.updateActions();
            NativeControls.notice(this, text("Cannot connect to the player. Return and reopen the browser.", "Не удалось подключиться к плееру. Вернитесь и откройте браузер снова."));
            if (this.resumed && this.page == null) this.createPage();
        });
    }
    @Override public void onUserInteraction() { super.onUserInteraction(); PlaybackService.interfaceActivity(); }

}

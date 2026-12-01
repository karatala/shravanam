package org.karatala.shravanam.player;

import android.content.Context;
import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.content.res.ColorStateList;
import android.view.View;
import android.view.Gravity;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.content.ContextCompat;

final class NativeControls {
    private static final java.util.WeakHashMap<Activity, Notice> notices = new java.util.WeakHashMap<>();
    private static final class Notice { String message = ""; long at; Toast toast; }
    static int pixels(Context context, int value) { return Math.round(value * context.getResources().getDisplayMetrics().density); }
    static String text(Context context, String english, String russian) { return context.getResources().getConfiguration().getLocales().get(0).getLanguage().equals("ru") ? russian : english; }

    static Button button(Context context, String label, View.OnClickListener action) {
        Button button = new Button(context);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(12);
        button.setHeight(pixels(context, 30));
        button.setTextColor(Color.rgb(238, 238, 238));
        button.setMinHeight(0);
        button.setMinimumHeight(0);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setPadding(pixels(context, 10), pixels(context, 5), pixels(context, 10), pixels(context, 5));
        GradientDrawable background = new GradientDrawable();
        background.setColor(Color.rgb(38, 38, 38));
        background.setCornerRadius(pixels(context, 5));
        button.setBackground(background);
        button.setOnClickListener(view -> { button.clearFocus(); action.onClick(view); });
        return button;
    }

    static ImageButton iconButton(Context context, String name, String label, View.OnClickListener action) {
        ImageButton button = new ImageButton(context);
        button.setContentDescription(label);
        if (android.os.Build.VERSION.SDK_INT >= 26) button.setTooltipText(label);
        int resource = context.getResources().getIdentifier("shravanam_browser_" + name, "drawable", context.getPackageName());
        button.setImageDrawable(ContextCompat.getDrawable(context, resource));
        button.setScaleType(ImageView.ScaleType.FIT_CENTER);
        button.setImageTintList(browserColors());
        button.setMinimumWidth(0); button.setMinimumHeight(0);
        button.setBackgroundColor(Color.TRANSPARENT);
        button.setOnClickListener(view -> { button.clearFocus(); action.onClick(view); });
        return button;
    }

    private static ColorStateList browserColors() {
        int accent = Color.rgb(196, 171, 232), interaction = Color.rgb(222, 206, 246);
        return new ColorStateList(new int[][] {
            new int[] { -android.R.attr.state_enabled, android.R.attr.state_selected }, new int[] { -android.R.attr.state_enabled },
            new int[] { android.R.attr.state_pressed }, new int[] { android.R.attr.state_focused }, new int[] { android.R.attr.state_hovered },
            new int[] { android.R.attr.state_selected }, new int[] {}
        }, new int[] { accent, Color.rgb(110, 110, 110), interaction, interaction, interaction, accent, Color.rgb(245, 245, 245) });
    }

    static Button browserButton(Context context, String label, View.OnClickListener action) {
        Button button = button(context, label, action); button.setBackgroundColor(Color.TRANSPARENT); button.setTextColor(browserColors()); button.setStateListAnimator(null); return button;
    }

    static LinearLayout primaryGroup(Context context) {
        LinearLayout group = iconGroup(context); group.setPadding(0, 0, 0, 0);
        GradientDrawable surface = new GradientDrawable(); surface.setColor(Color.rgb(132, 97, 175)); surface.setCornerRadius(pixels(context, 5)); group.setBackground(surface); return group;
    }

    static LinearLayout popupGroup(Context context) {
        LinearLayout group = new LinearLayout(context); group.setOrientation(LinearLayout.VERTICAL); int padding = pixels(context, 6); group.setPadding(padding, padding, padding, padding);
        GradientDrawable surface = new GradientDrawable(); surface.setColor(Color.rgb(38, 37, 35)); surface.setCornerRadius(pixels(context, 5)); group.setBackground(surface); return group;
    }

    static void downloadLabel(Button button, boolean audioOnly, String label, int glyph) {
        button.setText(label); button.setTextColor(Color.rgb(22, 15, 32)); button.setCompoundDrawablePadding(pixels(button.getContext(), 4));
        int resource = button.getResources().getIdentifier("shravanam_browser_" + (audioOnly ? "volume" : "video"), "drawable", button.getContext().getPackageName());
        android.graphics.drawable.Drawable icon = ContextCompat.getDrawable(button.getContext(), resource); if (icon != null) { icon = icon.mutate(); icon.setTint(Color.rgb(22, 15, 32)); icon.setBounds(0, 0, glyph, glyph); }
        button.setCompoundDrawables(icon, null, null, null);
    }

    static LinearLayout iconGroup(Context context) {
        LinearLayout group = new LinearLayout(context); group.setOrientation(LinearLayout.HORIZONTAL); group.setGravity(Gravity.CENTER_VERTICAL);
        group.setPadding(pixels(context, 2), 0, pixels(context, 2), 0); group.setBackgroundColor(Color.TRANSPARENT); return group;
    }

    static void iconSize(ImageButton button, int width, int height, int glyph) {
        LinearLayout.LayoutParams layout = (LinearLayout.LayoutParams) button.getLayoutParams();
        if (layout == null) layout = new LinearLayout.LayoutParams(width, height);
        if (layout.width != width || layout.height != height || button.getLayoutParams() == null) { layout.width = width; layout.height = height; button.setLayoutParams(layout); }
        int horizontal = Math.max(0, (width - glyph) / 2), vertical = Math.max(0, (height - glyph) / 2);
        button.setPadding(horizontal, vertical, horizontal, vertical);
    }

    static void label(TextView view, String value) { if (!value.contentEquals(view.getText())) view.setText(value); }

    static void notice(Activity activity, String message) {
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) return;
            Notice notice = NativeControls.notices.get(activity); if (notice == null) { notice = new Notice(); NativeControls.notices.put(activity, notice); }
            long now = android.os.SystemClock.elapsedRealtime();
            if (message.equals(notice.message) && now - notice.at < 5000) return;
            if (notice.toast != null) notice.toast.cancel();
            notice.message = message; notice.at = now;
            notice.toast = Toast.makeText(activity.getApplicationContext(), message, Toast.LENGTH_LONG); notice.toast.show();
        });
    }

    static void insets(View view) {
        ViewCompat.setOnApplyWindowInsetsListener(view, (target, windowInsets) -> {
            Insets safe = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            target.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(view);
    }
}

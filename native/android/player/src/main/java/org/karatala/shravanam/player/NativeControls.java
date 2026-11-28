package org.karatala.shravanam.player;

import android.content.Context;
import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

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

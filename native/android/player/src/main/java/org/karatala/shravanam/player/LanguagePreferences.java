package org.karatala.shravanam.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Resources;
import android.os.LocaleList;
import android.view.inputmethod.InputMethodManager;
import android.view.inputmethod.InputMethodSubtype;
import com.getcapacitor.JSObject;
import java.util.LinkedHashSet;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

final class LanguagePreferences {
    private static SharedPreferences settings(Context context) { return context.getSharedPreferences("shravanam-interface", Context.MODE_PRIVATE); }
    private static LocaleList deviceLocales() { return Resources.getSystem().getConfiguration().getLocales(); }

    static boolean save(Context context, String preference) {
        if (!"auto".equals(preference) && !"en".equals(preference) && !"ru".equals(preference)) return false;
        settings(context).edit().putString("language", preference).apply();
        return true;
    }

    static boolean russian(Context context) {
        String preference = settings(context).getString("language", "auto");
        if (!"auto".equals(preference)) return "ru".equals(preference);
        LocaleList locales = deviceLocales();
        for (int idx = 0; idx < locales.size(); idx++) {
            String language = locales.get(idx).getLanguage();
            if ("en".equals(language) || "ru".equals(language)) return "ru".equals(language);
        }
        return false;
    }

    @SuppressWarnings("deprecation") // Some keyboards provide a locale only through getLocale().
    static JSObject read(Context context) {
        LocaleList locales = deviceLocales();
        JSONArray device = new JSONArray();
        for (int idx = 0; idx < locales.size() && idx < 16; idx++) device.put(locales.get(idx).toLanguageTag());

        LinkedHashSet<String> keyboard = new LinkedHashSet<>();
        InputMethodManager input = context.getSystemService(InputMethodManager.class);
        if (input != null) try {
            for (InputMethodSubtype subtype : input.getEnabledInputMethodSubtypeList(null, false)) {
                if (subtype.isAuxiliary() || !"keyboard".equals(subtype.getMode())) continue;
                String tag = subtype.getLanguageTag();
                if (tag.isEmpty()) tag = subtype.getLocale().replace('_', '-');
                Locale locale = Locale.forLanguageTag(tag);
                if (!locale.getLanguage().isEmpty()) keyboard.add(locale.toLanguageTag());
                if (keyboard.size() >= 16) break;
            }
        } catch (SecurityException unavailable) { /* Device locales are still available. */ }
        String choice = settings(context).getString("language", null);
        return new JSObject().put("device", device).put("keyboard", new JSONArray(keyboard)).put("preference", choice == null ? JSONObject.NULL : choice);
    }
}

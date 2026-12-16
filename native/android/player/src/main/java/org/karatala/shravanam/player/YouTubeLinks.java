package org.karatala.shravanam.player;

import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.verify.domain.DomainVerificationManager;
import android.content.pm.verify.domain.DomainVerificationUserState;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import java.util.List;
import java.util.Map;

/** Opening of YouTube links in Shravanam: the manifest alias, its on/off state, the system "Open by default" page and the way back to another YouTube app. */
final class YouTubeLinks {
    static final String ALIAS = "org.karatala.shravanam.YouTubeLinks";
    private static final String[] PREFERRED = { "com.google.android.youtube", "app.revanced.android.youtube", "app.rvx.android.youtube", "com.vanced.android.youtube" };

    private YouTubeLinks() {}

    private static ComponentName alias(Context context) { return new ComponentName(context.getPackageName(), ALIAS); }

    /** enabled: Shravanam offers itself for YouTube links. selected: the user chose Shravanam in "Open by default" (null when Android cannot tell). */
    static JSObject state(Context context) {
        PackageManager packages = context.getPackageManager();
        int setting = packages.getComponentEnabledSetting(alias(context));
        JSObject result = new JSObject().put("supported", true).put("enabled", setting != PackageManager.COMPONENT_ENABLED_STATE_DISABLED);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                DomainVerificationUserState user = context.getSystemService(DomainVerificationManager.class).getDomainVerificationUserState(context.getPackageName());
                boolean selected = false;
                if (user != null) for (Map.Entry<String, Integer> host : user.getHostToStateMap().entrySet()) if (host.getValue() != DomainVerificationUserState.DOMAIN_STATE_NONE) selected = true;
                result.put("selected", user != null && user.isLinkHandlingAllowed() && selected);
            } catch (Exception | LinkageError unknown) { result.put("selected", (Object) null); }
        }
        return result;
    }

    static void setEnabled(Context context, boolean enabled) {
        context.getPackageManager().setComponentEnabledSetting(alias(context), enabled ? PackageManager.COMPONENT_ENABLED_STATE_DEFAULT : PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
    }

    /** The system page where the user selects which links open in Shravanam. Older Android versions show the app details page. */
    static Intent settings(Context context) {
        Uri app = Uri.parse("package:" + context.getPackageName());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return new Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, app);
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app);
    }

    /** Opens a YouTube video in another app (the YouTube app first), never in Shravanam, so the link cannot come back here. */
    static void openElsewhere(Context context, String url) {
        YouTubeSource source = YouTubeSource.parse(url);
        Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(source.url)).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        List<ResolveInfo> handlers = context.getPackageManager().queryIntentActivities(view, 0);
        String target = null;
        for (String preferred : PREFERRED) for (ResolveInfo handler : handlers) if (target == null && preferred.equals(handler.activityInfo.packageName)) target = preferred;
        if (target != null) {
            try { context.startActivity(view.setPackage(target)); return; }
            catch (ActivityNotFoundException ignored) { view.setPackage(null); }
        }
        Intent chooser = Intent.createChooser(view, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[] { alias(context), new ComponentName(context.getPackageName(), "org.karatala.shravanam.MainActivity") });
        context.startActivity(chooser);
    }
}

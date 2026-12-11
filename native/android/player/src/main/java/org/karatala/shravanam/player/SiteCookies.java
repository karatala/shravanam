package org.karatala.shravanam.player;

import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import androidx.webkit.ProfileStore;
import androidx.webkit.WebViewFeature;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Reads the built-in source browser's cookies for one address. Callers ask only after the shared site policy allows a
 * site-session host. The values are used for that request only and are never stored, logged or put in snapshots.
 */
final class SiteCookies {
    static final String PROFILE = "ShravanamSources";
    private SiteCookies() {}

    static CookieManager manager() {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return ProfileStore.getInstance().getOrCreateProfile(PROFILE).getCookieManager();
        return CookieManager.getInstance();
    }
    static String header(String address) {
        if (address == null || !address.startsWith("https://")) return null;
        AtomicReference<String> result = new AtomicReference<>();
        Runnable read = () -> { try { result.set(manager().getCookie(address)); } catch (RuntimeException | LinkageError failure) { PlaybackDiagnostics.record("site.cookies.failed", "Cannot read the site session; the page is read without it", failure); } };
        if (Looper.myLooper() == Looper.getMainLooper()) { read.run(); return result.get(); }
        CountDownLatch done = new CountDownLatch(1);
        new Handler(Looper.getMainLooper()).post(() -> { try { read.run(); } finally { done.countDown(); } });
        try { if (!done.await(5, TimeUnit.SECONDS)) return null; }
        catch (InterruptedException stopped) { Thread.currentThread().interrupt(); return null; }
        return result.get();
    }
    /** Writes pending cookie changes so background work sees a new sign-in. */
    static void flush() { try { manager().flush(); } catch (RuntimeException | LinkageError failure) { PlaybackDiagnostics.record("site.cookies.flush", "Cannot save the site session now", failure); } }
}

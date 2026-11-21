package org.karatala.shravanam.player;

import static org.junit.Assert.*;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 28)
public final class SharedYouTubeIntentTest {
    private static final String WATCH = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    @Test public void acceptsTitlesAndClipTextAndKeepsTheTimeOnlyOnce() {
        Intent shared = SharedYouTubeIntent.pending("Title\n(https://youtu.be/dQw4w9WgXcQ?si=tracking&t=1m2s).");
        shared.setClipData(ClipData.newPlainText("video", WATCH));
        assertEquals(WATCH + "&t=62", SharedYouTubeIntent.link(shared));
        shared.removeExtra(Intent.EXTRA_TEXT);
        assertEquals(WATCH, SharedYouTubeIntent.link(shared));
        shared.setClipData(ClipData.newRawUri("video", Uri.parse(WATCH + "#t=0")));
        assertEquals(WATCH + "&t=0", SharedYouTubeIntent.link(shared));
    }
    @Test public void leavesFilesAndUnsupportedOrSpoofedLinksAlone() {
        Uri audio = Uri.parse("content://media/audio/1");
        assertFalse(SharedYouTubeIntent.accepts(new Intent(Intent.ACTION_VIEW, audio)));
        assertFalse(SharedYouTubeIntent.accepts(new Intent(Intent.ACTION_SEND).setType("audio/*").putExtra(Intent.EXTRA_STREAM, audio).putExtra(Intent.EXTRA_TEXT, WATCH)));
        assertFalse(SharedYouTubeIntent.accepts(new Intent(Intent.ACTION_SEND_MULTIPLE).setType("video/mp4")));
        assertNull(SharedYouTubeIntent.link(SharedYouTubeIntent.pending("https://youtube.com.example/watch?v=dQw4w9WgXcQ")));
        assertNull(SharedYouTubeIntent.link(SharedYouTubeIntent.pending("https://www.youtube.com/playlist?list=test")));
    }
    @Test public void recreatingRestoresOnlyAnUndeliveredShare() {
        Activity activity = Robolectric.buildActivity(Activity.class).get();
        activity.setIntent(SharedYouTubeIntent.pending(WATCH + "&t=0"));
        Bundle state = new Bundle();
        SharedYouTubeIntent.save(activity, state);
        activity.setIntent(new Intent(Intent.ACTION_MAIN));
        SharedYouTubeIntent.restore(activity, state);
        assertEquals(WATCH + "&t=0", SharedYouTubeIntent.link(activity.getIntent()));
        activity.setIntent(new Intent(Intent.ACTION_MAIN));
        SharedYouTubeIntent.save(activity, state);
        activity.setIntent(SharedYouTubeIntent.pending(WATCH));
        SharedYouTubeIntent.restore(activity, state);
        assertEquals(Intent.ACTION_MAIN, activity.getIntent().getAction());
        activity.setIntent(SharedYouTubeIntent.pending(WATCH).addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY));
        SharedYouTubeIntent.restore(activity, null);
        assertEquals(Intent.ACTION_MAIN, activity.getIntent().getAction());
    }
}

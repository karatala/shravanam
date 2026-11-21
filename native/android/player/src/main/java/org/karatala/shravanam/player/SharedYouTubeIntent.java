package org.karatala.shravanam.player;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.os.Bundle;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class SharedYouTubeIntent {
    private static final String SAVED = "shravanam.pendingShare";
    private static final Pattern URL = Pattern.compile("(?i)https://[^\\s<>\\\"«»]+");

    static boolean accepts(Intent intent) {
        if (Intent.ACTION_VIEW.equals(intent.getAction())) return intent.getData() != null && "https".equalsIgnoreCase(intent.getData().getScheme());
        return Intent.ACTION_SEND.equals(intent.getAction()) && "text/plain".equalsIgnoreCase(intent.getType());
    }

    private static String find(CharSequence text) {
        if (text == null || text.length() > 16384) return null;
        Matcher matches = URL.matcher(text);
        while (matches.find()) {
            String candidate = matches.group().replaceFirst("[.,;:!?)\\]]+$", "");
            try {
                YouTubeSource source = YouTubeSource.parse(candidate);
                return source.start == null ? source.url : source.url + "&t=" + (source.start / 1000);
            } catch (IllegalArgumentException ignored) { /* Continue past unrelated links in a shared title. */ }
        }
        return null;
    }

    static String link(Intent intent) {
        if (!accepts(intent)) return null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) return find(intent.getDataString());
        String url = find(intent.getCharSequenceExtra(Intent.EXTRA_TEXT));
        ClipData clips = intent.getClipData();
        for (int idx = 0; url == null && clips != null && idx < Math.min(clips.getItemCount(), 32); idx++) {
            ClipData.Item item = clips.getItemAt(idx);
            url = find(item.getText());
            if (url == null && item.getUri() != null) url = find(item.getUri().toString());
        }
        return url;
    }

    static Intent pending(String link) { return new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, link); }

    // Android can recreate the activity with its original launch intent after a share was handled.
    public static void save(Activity activity, Bundle state) {
        Intent latest = activity.getIntent();
        if (latest != null && Intent.ACTION_MAIN.equals(latest.getAction())) state.putString(SAVED, null);
        else if (latest != null && accepts(latest)) state.putString(SAVED, link(latest));
    }

    public static void restore(Activity activity, Bundle state) {
        if (state != null && state.containsKey(SAVED)) {
            String link = state.getString(SAVED);
            activity.setIntent(link == null ? new Intent(Intent.ACTION_MAIN) : pending(link));
        } else if (activity.getIntent() != null && (activity.getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            activity.setIntent(new Intent(Intent.ACTION_MAIN));
        }
    }
}

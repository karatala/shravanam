package org.karatala.shravanam.player;

import java.util.Map;
import org.junit.Test;
import static org.junit.Assert.*;

public class MediaCacheTest {
    @Test public void keyUsesSourceFormatAndLengthWithoutSignedAddress() {
        YouTubeResolver.Stream stream = new YouTubeResolver.Stream("https://rr1.googlevideo.com/videoplayback?expire=1&sig=secret", "Title", Map.of(), "251", "webm", 12345);
        assertEquals("yt:dQw4w9WgXcQ:251:12345", MediaCache.key("dQw4w9WgXcQ", stream));
        YouTubeResolver.Stream refreshed = new YouTubeResolver.Stream("https://rr2.googlevideo.com/videoplayback?expire=2&sig=other", "Title", Map.of(), "251", "webm", 12345);
        assertEquals(MediaCache.key("dQw4w9WgXcQ", stream), MediaCache.key("dQw4w9WgXcQ", refreshed));
    }
    @Test public void unknownLengthFormatOrSourceHasNoKey() {
        assertNull(MediaCache.key("dQw4w9WgXcQ", new YouTubeResolver.Stream("https://rr1.googlevideo.com/x", "Title", Map.of())));
        assertNull(MediaCache.key("dQw4w9WgXcQ", new YouTubeResolver.Stream("https://rr1.googlevideo.com/x", "Title", Map.of(), "../251", "webm", 10)));
        assertNull(MediaCache.key("short", new YouTubeResolver.Stream("https://rr1.googlevideo.com/x", "Title", Map.of(), "251", "webm", 10)));
    }
}

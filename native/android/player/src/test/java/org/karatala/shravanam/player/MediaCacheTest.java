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
    @Test public void aKeyBelongsToOneRecording() throws Exception {
        String site = SiteMedia.id("https://audioveda.ru/audios/1762");
        assertTrue(MediaCache.belongs("yt:dQw4w9WgXcQ:251:12345", "dQw4w9WgXcQ")); assertFalse(MediaCache.belongs("yt:dQw4w9WgXcQ:251:12345", "jNQXAC9IVRw"));
        assertTrue(MediaCache.belongs(MediaCache.siteKey(site), site)); assertFalse(MediaCache.belongs(MediaCache.siteKey(site), "dQw4w9WgXcQ"));
    }
    @Test public void theTimelineGetsTheCachedPartsAsShares() throws Exception {
        org.json.JSONArray shares = MediaCache.savedShares(java.util.List.of(new long[] { 0, 100 }, new long[] { 103, 147 }, new long[] { 900, 100 }), 1000);
        assertEquals("[[0,0.25],[0.9,1]]", shares.toString());
    }
    @Test public void unknownLengthFormatOrSourceHasNoKey() {
        assertNull(MediaCache.key("dQw4w9WgXcQ", new YouTubeResolver.Stream("https://rr1.googlevideo.com/x", "Title", Map.of())));
        assertNull(MediaCache.key("dQw4w9WgXcQ", new YouTubeResolver.Stream("https://rr1.googlevideo.com/x", "Title", Map.of(), "../251", "webm", 10)));
        assertNull(MediaCache.key("short", new YouTubeResolver.Stream("https://rr1.googlevideo.com/x", "Title", Map.of(), "251", "webm", 10)));
    }
    @Test public void siteKeyUsesOnlyThePrivateRecordingId() throws Exception {
        String id = SiteMedia.id("https://audioveda.ru/audios/1762");
        assertEquals("site:" + id, MediaCache.siteKey(id));
        assertNull(MediaCache.siteKey("https://audioveda.ru/audios/1762"));
        assertNull(MediaCache.siteKey(null));
    }
    @Test public void videoAndAudioOfOneRecordingHaveSeparateKeys() {
        YouTubeResolver.Stream audio = new YouTubeResolver.Stream("https://rr1.googlevideo.com/a", "Title", Map.of(), "251", "webm", 100);
        YouTubeResolver.Stream video = new YouTubeResolver.Stream("https://rr1.googlevideo.com/v", "Title", Map.of(), "136", "mp4", 100);
        assertNotEquals(MediaCache.key("dQw4w9WgXcQ", audio), MediaCache.key("dQw4w9WgXcQ", video));
    }
}

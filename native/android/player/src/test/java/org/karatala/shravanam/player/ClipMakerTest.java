package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

public class ClipMakerTest {
    private static final List<String> MP3 = Arrays.asList("-c:a", "libmp3lame", "-q:a", "2", "-id3v2_version", "3", "-f", "mp3");

    @Test public void onlyKnownFiltersWithPlainValuesPass() {
        assertTrue(ClipMaker.validFilter(""));
        assertTrue(ClipMaker.validFilter("afftdn=nr=18:nf=-50:tn=0:nl=average:gs=3:nt=c:bn=-1.500|2.000,equalizer=f=125:t=q:w=0.7:g=3,acompressor=threshold=0.063:ratio=3:attack=10:release=180:makeup=1,alimiter=limit=0.89:level=false,aresample=48000,asetrate=38400,aresample=48000,afade=t=in:st=0:d=2.500,afade=t=out:st=20.000:d=5.000"));
        assertFalse(ClipMaker.validFilter("amovie=secret.mp3"));
        assertFalse(ClipMaker.validFilter("alimiter=limit=1,amovie=secret"));
        assertFalse(ClipMaker.validFilter("alimiter=limit=1[a];[a]anull"));
        assertFalse(ClipMaker.validFilter("equalizer=f=/data/secret"));
    }

    @Test public void theFadeWorksOnlyInsideTheClip() {
        double[] fade = { 10, 20, 2, 4 };
        double[] times = { 9, 10, 11, 14, 18, 20, 21 }, gains = { 1, 0, 0.5, 1, 0.5, 0, 1 };
        for (int idx = 0; idx < times.length; idx++) assertEquals(gains[idx], PlaybackLoops.fadeGain(fade, times[idx]), 1e-9);
    }

    @Test public void onlyKnownEncoderOptionsPass() {
        assertTrue(ClipMaker.validEncoder(MP3));
        assertFalse(ClipMaker.validEncoder(Collections.emptyList()));
        assertFalse(ClipMaker.validEncoder(Arrays.asList("-i", "secret")));
        assertFalse(ClipMaker.validEncoder(Arrays.asList("-f", "../secret")));
        assertFalse(ClipMaker.validEncoder(Arrays.asList("-c:a", "aac", "-f")));
    }

    @Test public void theRequestIsBounded() throws IOException {
        new ClipMaker.Request("media", 5, 20, "", ";FFMETADATA1\ntitle=x\n", "", "", MP3);
        assertThrows(IOException.class, () -> new ClipMaker.Request("media", -1, 20, "", ";FFMETADATA1\n", "", "", MP3));
        assertThrows(IOException.class, () -> new ClipMaker.Request("media", 0, 30000, "", ";FFMETADATA1\n", "", "", MP3));
        assertThrows(IOException.class, () -> new ClipMaker.Request("../media", 0, 20, "", ";FFMETADATA1\n", "", "", MP3));
        assertThrows(IOException.class, () -> new ClipMaker.Request("media", 0, 20, "", ";FFMETADATA1\n", "AAAA", "image/svg+xml", MP3));
    }
}

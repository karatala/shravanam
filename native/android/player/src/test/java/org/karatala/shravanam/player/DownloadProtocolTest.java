package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public final class DownloadProtocolTest {
    private static final String VIDEO = "dQw4w9WgXcQ";
    @Rule public final TemporaryFolder files = new TemporaryFolder();

    @Test public void limitsFormatsAndDecodesStructuredTitles() throws Exception {
        assertTrue(DownloadProtocol.format(false, 720).contains("[height<=720]"));
        assertTrue(DownloadProtocol.format(false, 480).contains("+bestaudio"));
        assertThrows(IllegalArgumentException.class, () -> DownloadProtocol.format(false, 2160));
        assertEquals("Title \"quoted\"\nNext line", DownloadProtocol.string("\"Title \\\"quoted\\\"\\nNext line\""));
        assertThrows(Exception.class, () -> DownloadProtocol.string("{\"url\":\"https://example.com\"}"));
    }

    @Test public void validatesCompleteFilesAndRejectsPartialFilesOrEscapedPaths() throws Exception {
        File directory = this.files.newFolder("owned");
        File ready = new File(directory, "media.mkv");
        Files.write(ready.toPath(), new byte[] { 1, 2, 3 });
        assertEquals(ready.getCanonicalFile(), DownloadProtocol.completedFile(directory, VIDEO, ready.getPath()));
        File partial = new File(directory, "media.mkv.part");
        Files.write(partial.toPath(), new byte[] { 1 });
        assertThrows(IOException.class, () -> DownloadProtocol.completedFile(directory, VIDEO, partial.getPath()));
        File outside = this.files.newFile("media.m4a");
        Files.write(outside.toPath(), new byte[] { 1 });
        assertThrows(IOException.class, () -> DownloadProtocol.completedFile(directory, VIDEO, outside.getPath()));
        File empty = new File(directory, "media.mp4");
        assertTrue(empty.createNewFile());
        assertThrows(IOException.class, () -> DownloadProtocol.completedFile(directory, VIDEO, empty.getPath()));
    }

    @Test public void acceptsTheExactSourceNameAndRejectsOtherOutputNames() throws Exception {
        File directory = this.files.newFolder("named");
        File audio = new File(directory, "yt_" + VIDEO + ".m4a");
        File other = new File(directory, "yt_12345678901.m4a");
        File partial = new File(directory, "yt_" + VIDEO + ".m4a.part");
        for (File file : new File[] { audio, other, partial }) Files.write(file.toPath(), new byte[] { 1 });
        assertEquals(audio.getCanonicalFile(), DownloadProtocol.completedFile(directory, VIDEO, audio.getPath()));
        assertThrows(IOException.class, () -> DownloadProtocol.completedFile(directory, VIDEO, other.getPath()));
        assertThrows(IOException.class, () -> DownloadProtocol.completedFile(directory, VIDEO, partial.getPath()));
    }

    @Test public void distinguishesRetryableAndDefinitiveDownloadFailures() {
        DownloadFailure format = DownloadFailure.from("verify-tracks", new IOException("No tracks"));
        assertEquals("format", format.code);
        assertEquals("permanent", format.reason());
        DownloadFailure network = DownloadFailure.from("transfer", new java.net.SocketTimeoutException());
        assertEquals("network", network.code);
        assertEquals("transient", network.reason());
        assertEquals("storage", DownloadFailure.from("verify-file", new IOException("No space left on device")).code);
        assertEquals("source", DownloadFailure.from("transfer", new IOException("HTTP Error 403")).code);
        assertEquals("permission", DownloadFailure.from("prepare", new SecurityException()).reason());
    }

    @Test public void handlesUnknownTotalsAndBoundsInvalidProgressValues() {
        DownloadProtocol.Progress known = new DownloadProtocol.Progress("downloading|512|1024|12|256|140");
        assertEquals(50, known.percent);
        assertEquals(12, known.eta);
        DownloadProtocol.Progress unknown = new DownloadProtocol.Progress("downloading|1024|NA|NA|NA|251");
        assertEquals(0, unknown.total);
        assertEquals(1024, unknown.downloaded);
        assertEquals(99, new DownloadProtocol.Progress("finished|2048|1024|0|0|140").percent);
        assertEquals(0, new DownloadProtocol.Progress("downloading|-1|NaN|Infinity|-3|140").downloaded);
        assertThrows(IllegalArgumentException.class, () -> new DownloadProtocol.Progress("https://example.com/private"));
    }

    @Test public void retainsOnlyBoundedActualFormatFacts() {
        DownloadProtocol.Facts video = new DownloadProtocol.Facts("720|128.5");
        assertEquals(720, video.height);
        assertEquals(128.5, video.audioBitrateKbps, 0.01);
        assertEquals(0, new DownloadProtocol.Facts("NA|NA").height);
        assertEquals(0, new DownloadProtocol.Facts("999999|Infinity").audioBitrateKbps, 0.01);
        assertEquals(3725.5, new DownloadProtocol.Facts("720|128|3725.5").duration, 0.01);
        assertEquals(0, new DownloadProtocol.Facts("720|128|private").duration, 0.01);
        assertEquals(0, new DownloadProtocol.Facts("720|128").duration, 0.01);
        assertThrows(IllegalArgumentException.class, () -> new DownloadProtocol.Facts("720|128|3725|extra"));
    }
}

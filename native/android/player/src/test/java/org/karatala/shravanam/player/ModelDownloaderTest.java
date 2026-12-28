package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import org.junit.Test;

public final class ModelDownloaderTest {
    @Test
    public void brokenConnectionIsTriedAgainThreeTimes() {
        assertEquals(5000, ModelDownloader.retryDelay(0, ModelDownloader.NETWORK));
        assertEquals(10000, ModelDownloader.retryDelay(1, ModelDownloader.NETWORK));
        assertEquals(20000, ModelDownloader.retryDelay(2, ModelDownloader.NETWORK));
        // After the third new attempt the state is failed and the person continues with a press.
        assertEquals(-1, ModelDownloader.retryDelay(3, ModelDownloader.NETWORK));
    }

    @Test
    public void spaceAndChecksumFailuresAreNotTriedAgain() {
        assertEquals(-1, ModelDownloader.retryDelay(0, ModelDownloader.SPACE));
        assertEquals(-1, ModelDownloader.retryDelay(0, ModelDownloader.CHECKSUM));
        assertEquals(-1, ModelDownloader.retryDelay(0, null));
    }
}

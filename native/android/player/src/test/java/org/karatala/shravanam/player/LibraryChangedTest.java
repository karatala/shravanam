package org.karatala.shravanam.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import org.junit.Test;

public final class LibraryChangedTest {
    @Test
    public void findsAWriteConflictInsideOtherFailures() {
        assertTrue(LibraryChanged.in(new RuntimeException("worker", new LibraryChanged("Library changed during background work"))));
        assertFalse(LibraryChanged.in(new IllegalStateException("Publication verification failed")));
        assertFalse(LibraryChanged.in(null));
    }

    @Test
    public void feedRetriesWaitLongerEachTimeAndStartAtOnce() {
        long[] delays = SourceFeedBackend.conflictDelaysMs;
        assertEquals(0, delays[0]);
        for (int idx = 1; idx < delays.length; idx++) assertTrue(delays[idx] > delays[idx - 1]);
    }
}

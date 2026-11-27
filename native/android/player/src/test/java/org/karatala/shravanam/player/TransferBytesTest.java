package org.karatala.shravanam.player;

import java.util.Map;
import org.junit.Test;
import static org.junit.Assert.*;

public class TransferBytesTest {
    @Test public void resumedAndSeparateFormatsCountOnlyNewBytes() {
        TransferBytes bytes = new TransferBytes(Map.of("251", 500L), 0);
        bytes.update("251", 500, 1000); bytes.update("251", 750, 1000); bytes.update("137", 200, 400);
        assertEquals(450, bytes.transferred()); assertEquals(950, bytes.bytes()); assertEquals(1400, bytes.total());
        bytes.update("137", 50, 400); bytes.update("137", 100, 400);
        assertEquals(550, bytes.transferred()); assertEquals(950, bytes.bytes());
    }
    @Test public void singlePartWithoutFormatIsConsumedOnlyOnce() {
        TransferBytes bytes = new TransferBytes(Map.of(), 600);
        bytes.update("251", 650, 1000); bytes.update("137", 200, 400); bytes.update("137", 200, 400);
        assertEquals(250, bytes.transferred());
    }
}

package org.karatala.shravanam.player;

import java.io.ByteArrayInputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import org.junit.Test;
import static org.junit.Assert.*;

public class TransferPrefixTest {
    @Test public void checkedPrefixContinuesAtTheExactByteAndKeepsTheFullDigest() throws Exception {
        byte[] bytes = new byte[200003]; for (int idx = 0; idx < bytes.length; idx++) bytes[idx] = (byte) (idx * 11);
        ByteArrayInputStream source = new ByteArrayInputStream(bytes); MessageDigest digest = MessageDigest.getInstance("SHA-256"); long[] checked = { 0 };
        TransferPrefix.verify(new ByteArrayInputStream(Arrays.copyOf(bytes, 100001)), source, 100001, digest, count -> checked[0] += count);
        assertEquals(100001, checked[0]); byte[] rest = source.readAllBytes(); assertEquals(bytes.length - 100001, rest.length); digest.update(rest);
        assertArrayEquals(MessageDigest.getInstance("SHA-256").digest(bytes), digest.digest());
    }
    @Test public void corruptOrTruncatedPrefixCannotBeAppended() throws Exception {
        byte[] source = {1, 2, 3, 4};
        assertThrows(IllegalArgumentException.class, () -> TransferPrefix.verify(new ByteArrayInputStream(new byte[] {1, 0, 3, 4}), new ByteArrayInputStream(source), 4, MessageDigest.getInstance("SHA-256"), count -> {}));
        assertThrows(IllegalArgumentException.class, () -> TransferPrefix.verify(new ByteArrayInputStream(new byte[] {1, 2}), new ByteArrayInputStream(source), 4, MessageDigest.getInstance("SHA-256"), count -> {}));
    }
    @Test public void stopIsCheckedBeforeReadingOrAppending() throws Exception {
        ByteArrayInputStream source = new ByteArrayInputStream(new byte[] {1, 2, 3, 4});
        assertThrows(InterruptedException.class, () -> TransferPrefix.verify(new ByteArrayInputStream(new byte[] {1, 2, 3, 4}), source, 4, MessageDigest.getInstance("SHA-256"), count -> { throw new InterruptedException("Stopped"); }));
        assertEquals(4, source.available());
    }
}

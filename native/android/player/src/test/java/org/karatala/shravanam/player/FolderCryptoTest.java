package org.karatala.shravanam.player;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Base64;
import org.json.JSONObject;
import org.junit.Test;

public final class FolderCryptoTest {
    private static final String PASSWORD = "четыре простых слова ﬁ", CONTEXT = "covers/yt-1.jpg";
    private static byte[] content(int length) { byte[] data = new byte[length]; for (int idx = 0; idx < length; idx++) data[idx] = (byte) (idx * 31 + idx / 251); return data; }
    private static byte[] bytes(JSONObject from, String name) throws Exception { return Base64.getDecoder().decode(from.getString(name)); }
    private static void code(String code, org.junit.function.ThrowingRunnable task) { assertEquals(code, assertThrows(FolderCrypto.CryptoException.class, task).code); }

    @Test public void filesOfTheDesktopApplicationOpen() throws Exception {
        JSONObject desktop = new JSONObject(new String(Files.readAllBytes(Path.of(System.getProperty("shravanam.fixtures"), "folder-crypto.json")), StandardCharsets.UTF_8)).getJSONObject("desktop");
        byte[] file = bytes(desktop, "keyFile"), key = FolderCrypto.open(file, PASSWORD);
        assertArrayEquals(key, FolderCrypto.openWithRecoveryKey(file, desktop.getString("recoveryKey").toLowerCase(java.util.Locale.ROOT).replace("-", " ")));
        for (int length : new int[] { 0, 64, 100 }) assertArrayEquals(content(length), FolderCrypto.decrypt(key, bytes(desktop, "data" + length), CONTEXT));
    }

    @Test public void dataOfEachLengthOpensOnlyInItsPlace() throws Exception {
        byte[] key = content(32);
        for (int length : new int[] { 0, 1, FolderCrypto.CHUNK - 1, FolderCrypto.CHUNK, FolderCrypto.CHUNK + 1, FolderCrypto.CHUNK * 2 }) {
            byte[] sealed = FolderCrypto.encrypt(key, content(length), CONTEXT);
            assertArrayEquals(content(length), FolderCrypto.decrypt(key, sealed, CONTEXT));
            code("data", () -> FolderCrypto.decrypt(key, sealed, "covers/other.jpg"));
            code("data", () -> FolderCrypto.decrypt(key, Arrays.copyOf(sealed, sealed.length - 1), CONTEXT));
        }
        byte[] long2 = FolderCrypto.encrypt(key, content(FolderCrypto.CHUNK * 2), CONTEXT);
        code("data", () -> FolderCrypto.decrypt(key, Arrays.copyOf(long2, long2.length - FolderCrypto.CHUNK - 16), CONTEXT));
    }

    @Test public void thePasswordChangesAndTheRecoveryKeyStays() throws IOException {
        FolderCrypto.NewKey created = FolderCrypto.create(PASSWORD, 100000);
        assertArrayEquals(created.raw, FolderCrypto.open(created.file, PASSWORD));
        code("wrong-password", () -> FolderCrypto.open(created.file, "other")); code("empty-password", () -> FolderCrypto.open(created.file, ""));
        code("recovery-key-text", () -> FolderCrypto.openWithRecoveryKey(created.file, created.recoveryKey.substring(1)));
        code("wrong-recovery-key", () -> FolderCrypto.openWithRecoveryKey(created.file, FolderCrypto.create("x", 100000).recoveryKey));
        byte[] next = FolderCrypto.withPassword(created.file, created.raw, "new password", 100000);
        assertArrayEquals(created.raw, FolderCrypto.open(next, "new password")); assertArrayEquals(created.raw, FolderCrypto.openWithRecoveryKey(next, created.recoveryKey));
        assertEquals(FolderCrypto.keyId(created.file), FolderCrypto.keyId(next));
        String output = System.getProperty("shravanam.cryptoOutput");
        if (output != null) { try { Files.write(Path.of(output), new JSONObject().put("password", PASSWORD).put("recoveryKey", created.recoveryKey).put("keyFile", Base64.getEncoder().encodeToString(created.file)).put("data0", Base64.getEncoder().encodeToString(FolderCrypto.encrypt(created.raw, content(0), CONTEXT))).put("data100", Base64.getEncoder().encodeToString(FolderCrypto.encrypt(created.raw, content(100), CONTEXT))).toString().getBytes(StandardCharsets.UTF_8)); } catch (org.json.JSONException impossible) { throw new IOException(impossible); } }
    }
}

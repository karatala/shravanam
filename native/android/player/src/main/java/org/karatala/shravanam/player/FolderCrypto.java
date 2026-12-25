package org.karatala.shravanam.player;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.Arrays;
import java.util.Locale;
import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Encryption of the files that this device puts in the shared folder. The byte layouts are the ones of @karatala/karatala-ts/encryption (KTKE key file and KTKS chunked data),
 * so the desktop application and this one read the files of each other. tests/fixtures/folder-crypto.json has data that each side made.
 */
final class FolderCrypto {
    static final int KEY_FILE_LENGTH = 146, ITERATIONS = 600000, CHUNK = 65536, MEDIA_CHUNK = 1048576;
    private static final int KEY = 32, NONCE = 12, TAG = 16, WRAPPED = KEY + TAG, KEY_HEADER = 26, RECOVERY_START = KEY_HEADER + NONCE + WRAPPED, STREAM_FIXED = 9, STREAM_HEADER = STREAM_FIXED + NONCE + WRAPPED;
    private static final String ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    private static final byte[] KEY_MAGIC = { 'K', 'T', 'K', 'E', 1 }, STREAM_MAGIC = { 'K', 'T', 'K', 'S', 1 };
    private static final SecureRandom RANDOM = new SecureRandom();
    private FolderCrypto() { }

    /** `code` selects the text for the person: empty-password, wrong-password, wrong-recovery-key, recovery-key-text, unsupported-format or data. */
    static final class CryptoException extends IOException {
        final String code;
        CryptoException(String code) { super("Folder encryption: " + code); this.code = code; }
    }
    static final class NewKey { final byte[] file, raw; final String recoveryKey; NewKey(byte[] file, byte[] raw, String recoveryKey) { this.file = file; this.raw = raw; this.recoveryKey = recoveryKey; } }

    static boolean validKeyFile(byte[] file) {
        if (file == null || file.length != KEY_FILE_LENGTH || !Arrays.equals(Arrays.copyOf(file, 4), Arrays.copyOf(KEY_MAGIC, 4))) return false;
        int iterations = iterations(file);
        return file[4] != 1 || file[5] != 1 || iterations >= 100000 && iterations <= 10000000;
    }
    /** The part with the recovery key stays the same when the password changes, so it names the data key. */
    static String keyId(byte[] file) { return hex(sha256(Arrays.copyOfRange(file, RECOVERY_START, KEY_FILE_LENGTH))); }

    static NewKey create(String password, int iterations) throws IOException {
        byte[] raw = random(KEY), recovery = random(KEY), first = wrap(raw, password, iterations), nonce = random(NONCE);
        try { return new NewKey(join(first, nonce, seal(recovery, nonce, Arrays.copyOf(first, 5), raw, 0, raw.length)), raw, recoveryText(recovery)); }
        finally { Arrays.fill(recovery, (byte) 0); }
    }
    static byte[] open(byte[] file, String password) throws IOException {
        check(file);
        byte[] raw = unseal(passwordKey(password, Arrays.copyOfRange(file, 10, KEY_HEADER), iterations(file)), Arrays.copyOfRange(file, KEY_HEADER, KEY_HEADER + NONCE), Arrays.copyOf(file, KEY_HEADER), file, KEY_HEADER + NONCE, WRAPPED);
        if (raw == null) throw new CryptoException("wrong-password");
        return raw;
    }
    static byte[] openWithRecoveryKey(byte[] file, String text) throws IOException {
        check(file);
        byte[] recovery = readRecoveryText(text);
        try { byte[] raw = unseal(recovery, Arrays.copyOfRange(file, RECOVERY_START, RECOVERY_START + NONCE), Arrays.copyOf(file, 5), file, RECOVERY_START + NONCE, WRAPPED); if (raw == null) throw new CryptoException("wrong-recovery-key"); return raw; }
        finally { Arrays.fill(recovery, (byte) 0); }
    }
    /** A key file for another password. The data key and the recovery key stay the same. */
    static byte[] withPassword(byte[] file, byte[] raw, String password, int iterations) throws IOException { return join(wrap(raw, password, iterations), Arrays.copyOfRange(file, RECOVERY_START, KEY_FILE_LENGTH)); }

    static byte[] encrypt(byte[] key, byte[] data, String context) throws IOException { ByteArrayOutputStream output = new ByteArrayOutputStream(data.length + 256); encrypt(key, new ByteArrayInputStream(data), output, context, CHUNK); return output.toByteArray(); }
    static byte[] decrypt(byte[] key, byte[] data, String context) throws IOException { ByteArrayOutputStream output = new ByteArrayOutputStream(data.length); decrypt(key, new ByteArrayInputStream(data), output, context); return output.toByteArray(); }
    /** The caller closes the streams. */
    /** The exact size of encrypted data: a header, and a mark after each part. */
    static long encryptedSize(long size, int chunk) { return 69 + size + 16 * Math.max(1, (size + chunk - 1) / chunk); }
    static void encrypt(byte[] key, InputStream input, OutputStream output, String context, int chunk) throws IOException {
        byte[] fixed = join(STREAM_MAGIC, ByteBuffer.allocate(4).putInt(chunk).array()), nonce = random(NONCE), item = random(KEY);
        output.write(fixed); output.write(nonce); output.write(seal(key, nonce, join(fixed, context.getBytes(StandardCharsets.UTF_8)), item, 0, KEY));
        byte[] current = new byte[chunk], next = new byte[chunk];
        int length = fill(input, current);
        for (int number = 0; ; number++) {
            int following = length < chunk ? 0 : fill(input, next); boolean last = following == 0;
            output.write(seal(item, chunkNonce(number), new byte[] { (byte) (last ? 1 : 0) }, current, 0, length));
            if (last) break;
            byte[] used = current; current = next; next = used; length = following;
        }
        Arrays.fill(item, (byte) 0);
    }
    /** The output is complete and correct only when this method returns without an error. */
    static void decrypt(byte[] key, InputStream input, OutputStream output, String context) throws IOException {
        byte[] header = new byte[STREAM_HEADER];
        if (fill(input, header) != STREAM_HEADER || !Arrays.equals(Arrays.copyOf(header, 4), Arrays.copyOf(STREAM_MAGIC, 4))) throw new CryptoException("data");
        if (header[4] != 1) throw new CryptoException("unsupported-format");
        int chunk = ByteBuffer.wrap(header, 5, 4).getInt(); if (chunk < 16 || chunk > 4194304) throw new CryptoException("data");
        byte[] item = unseal(key, Arrays.copyOfRange(header, STREAM_FIXED, STREAM_FIXED + NONCE), join(Arrays.copyOf(header, STREAM_FIXED), context.getBytes(StandardCharsets.UTF_8)), header, STREAM_FIXED + NONCE, WRAPPED);
        if (item == null) throw new CryptoException("data");
        byte[] current = new byte[chunk + TAG], next = new byte[chunk + TAG];
        int length = fill(input, current);
        for (int number = 0; ; number++) {
            if (length < TAG) throw new CryptoException("data");
            int following = length < current.length ? 0 : fill(input, next); boolean last = following == 0;
            byte[] data = unseal(item, chunkNonce(number), new byte[] { (byte) (last ? 1 : 0) }, current, 0, length);
            if (data == null) throw new CryptoException("data");
            output.write(data);
            if (last) break;
            byte[] used = current; current = next; next = used; length = following;
        }
        Arrays.fill(item, (byte) 0);
    }

    private static void check(byte[] file) throws CryptoException { if (!validKeyFile(file)) throw new CryptoException("data"); if (file[4] != 1 || file[5] != 1) throw new CryptoException("unsupported-format"); }
    private static int iterations(byte[] file) { return ByteBuffer.wrap(file, 6, 4).getInt(); }
    private static byte[] wrap(byte[] raw, String password, int iterations) throws IOException {
        byte[] salt = random(16), header = join(KEY_MAGIC, new byte[] { 1 }, ByteBuffer.allocate(4).putInt(iterations).array(), salt), nonce = random(NONCE);
        return join(header, nonce, seal(passwordKey(password, salt, iterations), nonce, header, raw, 0, raw.length));
    }
    /** PBKDF2-HMAC-SHA-256. Android 7 has no ready implementation of it. */
    private static byte[] passwordKey(String password, byte[] salt, int iterations) throws IOException {
        String text = Normalizer.normalize(password, Normalizer.Form.NFKC); if (text.isEmpty()) throw new CryptoException("empty-password");
        try {
            Mac mac = Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec(text.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] block = mac.doFinal(join(salt, new byte[] { 0, 0, 0, 1 })), result = block.clone();
            for (int round = 1; round < iterations; round++) { mac.update(block); mac.doFinal(block, 0); for (int idx = 0; idx < KEY; idx++) result[idx] ^= block[idx]; }
            return result;
        } catch (GeneralSecurityException failure) { throw new IOException("Password encryption is not available", failure); }
    }
    private static String recoveryText(byte[] key) {
        byte[] bytes = join(key, Arrays.copyOf(sha256(key), 2)); StringBuilder text = new StringBuilder(); int buffer = 0, bits = 0;
        for (byte part : bytes) { buffer = buffer << 8 | part & 255; bits += 8; while (bits >= 5) { bits -= 5; text.append(ALPHABET.charAt(buffer >> bits & 31)); } buffer &= (1 << bits) - 1; }
        text.append(ALPHABET.charAt(buffer << 5 - bits & 31));
        for (int idx = 50; idx > 0; idx -= 5) text.insert(idx, '-');
        return text.toString();
    }
    private static byte[] readRecoveryText(String value) throws CryptoException {
        String text = value.toUpperCase(Locale.ROOT).replaceAll("[\\s-]", "").replace('O', '0').replaceAll("[IL]", "1");
        if (text.length() != 55) throw new CryptoException("recovery-key-text");
        byte[] bytes = new byte[KEY + 2]; int buffer = 0, bits = 0, offset = 0;
        for (char part : text.toCharArray()) { int digit = ALPHABET.indexOf(part); if (digit < 0) throw new CryptoException("recovery-key-text"); buffer = buffer << 5 | digit; bits += 5; if (bits >= 8) { bits -= 8; bytes[offset++] = (byte) (buffer >> bits); buffer &= (1 << bits) - 1; } }
        byte[] key = Arrays.copyOf(bytes, KEY);
        if (buffer != 0 || !Arrays.equals(Arrays.copyOf(sha256(key), 2), Arrays.copyOfRange(bytes, KEY, KEY + 2))) throw new CryptoException("recovery-key-text");
        return key;
    }
    private static byte[] seal(byte[] key, byte[] nonce, byte[] context, byte[] data, int offset, int length) throws IOException {
        try { Cipher cipher = cipher(Cipher.ENCRYPT_MODE, key, nonce, context); return cipher.doFinal(data, offset, length); } catch (GeneralSecurityException failure) { throw new IOException("Encryption is not available", failure); }
    }
    /** Null when the key, the context or the bytes are not the right ones. */
    private static byte[] unseal(byte[] key, byte[] nonce, byte[] context, byte[] data, int offset, int length) throws IOException {
        try { return cipher(Cipher.DECRYPT_MODE, key, nonce, context).doFinal(data, offset, length); } catch (AEADBadTagException wrong) { return null; } catch (GeneralSecurityException failure) { throw new IOException("Encryption is not available", failure); }
    }
    private static Cipher cipher(int mode, byte[] key, byte[] nonce, byte[] context) throws GeneralSecurityException { Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce)); cipher.updateAAD(context); return cipher; }
    private static byte[] chunkNonce(int number) throws IOException { if (number < 0) throw new IOException("The file is too large"); return ByteBuffer.allocate(NONCE).putLong(0).putInt(number).array(); }
    private static int fill(InputStream input, byte[] target) throws IOException { int length = 0; while (length < target.length) { int read = input.read(target, length, target.length - length); if (read < 0) break; length += read; } return length; }
    private static byte[] random(int length) { byte[] bytes = new byte[length]; RANDOM.nextBytes(bytes); return bytes; }
    static byte[] join(byte[]... parts) { int length = 0; for (byte[] part : parts) length += part.length; ByteBuffer result = ByteBuffer.allocate(length); for (byte[] part : parts) result.put(part); return result.array(); }
    static byte[] sha256(byte[] data) { try { return MessageDigest.getInstance("SHA-256").digest(data); } catch (GeneralSecurityException impossible) { throw new IllegalStateException(impossible); } }
    static String hex(byte[] data) { StringBuilder text = new StringBuilder(data.length * 2); for (byte part : data) text.append(Character.forDigit(part >>> 4 & 15, 16)).append(Character.forDigit(part & 15, 16)); return text.toString(); }
}

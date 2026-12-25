package org.karatala.shravanam.player;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.File;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Keeps the key of the library folder, or the login of the WebDAV server, for "remember on this device". Android keeps the key that locks it, outside the application. The password of the folder is never saved. */
interface KeyVault {
    /** Null: nothing is saved, or Android cannot open it. */
    byte[] read();
    void store(byte[] key) throws Exception;
    void remove();

    final class Device implements KeyVault {
        private static final String STORE = "AndroidKeyStore", CIPHER = "AES/GCM/NoPadding";
        private static final int NONCE = 12;
        private final File file;
        private final String name;
        /** `name` is the Android name of the locking key. */
        Device(File file, String name) { this.file = file; this.name = name; }
        @Override public byte[] read() {
            try {
                KeyStore store = KeyStore.getInstance(STORE); store.load(null); SecretKey lock = (SecretKey) store.getKey(this.name, null);
                if (lock == null || !this.file.isFile()) return null;
                byte[] saved = LibraryFiles.read(this.file); Cipher cipher = Cipher.getInstance(CIPHER); cipher.init(Cipher.DECRYPT_MODE, lock, new GCMParameterSpec(128, saved, 0, NONCE));
                return cipher.doFinal(saved, NONCE, saved.length - NONCE);
            } catch (Exception failure) { PlaybackDiagnostics.record("exchange.key.unavailable", "Android cannot open the saved key of the library folder; the password is needed", failure); return null; }
        }
        @Override public void store(byte[] key) throws Exception {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
            generator.init(new KeyGenParameterSpec.Builder(this.name, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
            Cipher cipher = Cipher.getInstance(CIPHER); cipher.init(Cipher.ENCRYPT_MODE, generator.generateKey());
            byte[] nonce = cipher.getIV(); if (nonce.length != NONCE) throw new IllegalStateException("Unexpected protection format");
            byte[] locked = cipher.doFinal(key), saved = Arrays.copyOf(nonce, NONCE + locked.length); System.arraycopy(locked, 0, saved, NONCE, locked.length);
            LibraryFiles.write(this.file, saved);
        }
        @Override public void remove() {
            LibraryFiles.remove(this.file);
            try { KeyStore store = KeyStore.getInstance(STORE); store.load(null); store.deleteEntry(this.name); } catch (Exception failure) { PlaybackDiagnostics.record("exchange.key.forget", "Cannot remove the protection of the saved folder key", failure); }
        }
    }
}

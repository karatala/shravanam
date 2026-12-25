package org.karatala.shravanam.player;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.json.JSONObject;

/**
 * The key of the shared folder, the same as desktop/sync-key.js. `sync/library.key` in the folder holds it, locked with the password and with the recovery key, and this device has its own copy.
 * The key stays in memory. The exchange runs these actions one after another.
 */
final class FolderKey {
    static final String NAME = "library.key";
    /** Tells if a key opens an encrypted library in the folder. Null: there is none. */
    interface Fits { Boolean test(byte[] key) throws Exception; }
    static final class KeyException extends Exception { KeyException(String message) { super(message); } }
    private final File file, settings;
    private final KeyVault vault;
    private final int iterations;
    private byte[] envelope, key;
    private boolean remember = true, remembered;
    /** new, locked, waiting, key-damaged or open. */
    private String status = "new";

    FolderKey(File state, KeyVault vault, int iterations) throws Exception {
        this.file = new File(state, "sync.key"); this.settings = new File(state, "sync-key.json"); this.vault = vault; this.iterations = iterations;
        String saved = LibraryFiles.readText(this.settings); String keyId = "";
        if (saved != null) { JSONObject values = new JSONObject(saved); this.remember = values.optBoolean("remember", true); keyId = values.optString("key"); }
        if (this.file.isFile()) { byte[] bytes = LibraryFiles.read(this.file); if (FolderCrypto.validKeyFile(bytes)) this.envelope = bytes; }
        if (this.envelope != null && this.remember && FolderCrypto.keyId(this.envelope).equals(keyId)) { this.key = this.vault.read(); this.remembered = this.key != null; }
    }
    String status() { return this.status; }
    byte[] key() { return this.status.equals("open") ? this.key : null; }
    /** Another value means another key: all files of the folder must be written again. */
    String id() { return this.envelope == null ? "" : FolderCrypto.keyId(this.envelope); }
    /** The key of the folder itself. Empty: it has no key file, or a damaged one. */
    static String idOf(SharedFolder folder) throws Exception { byte[] shared = read(folder); return FolderCrypto.validKeyFile(shared) ? FolderCrypto.keyId(shared) : ""; }
    void state(JSONObject target) throws Exception { target.put("remember", this.remember).put("rememberSupported", true).put("remembered", this.remembered); }

    private static KeyException problem(String code) {
        switch (code) {
            case "empty-password": return new KeyException("The password is empty. Type a password, for example four words that only you know. / Пароль пустой. Введите пароль, например четыре слова, которые знаете только вы.");
            case "wrong-password": return new KeyException("The password is wrong. Type the password that you set for the shared folder on the first device. If you forgot it, use the recovery key. / Неверный пароль. Введите пароль, который вы задали для общей папки на первом устройстве. Если вы его забыли, используйте ключ восстановления.");
            case "wrong-recovery-key": return new KeyException("This recovery key does not fit the shared folder. Use the key that was shown when you set its password. / Этот ключ восстановления не подходит к общей папке. Используйте ключ, который был показан, когда вы задавали её пароль.");
            case "recovery-key-text": return new KeyException("The recovery key has a typing mistake. It has 11 groups of 5 letters and digits, for example ABCDE-FGHJK-... Compare each group with your copy. / В ключе восстановления опечатка. В нём 11 групп по 5 букв и цифр, например ABCDE-FGHJK-... Сравните каждую группу с вашей копией.");
            case "unsupported-format": return new KeyException("The key file of the shared folder was made by a newer version of Shravanam. Install the newest version on this device. / Файл ключа общей папки создан более новой версией Shravanam. Установите на это устройство последнюю версию.");
            default: return new KeyException("This action is not available now. Close this window, look at the state of the folder and try again. / Сейчас это действие недоступно. Закройте это окно, посмотрите состояние папки и повторите.");
        }
    }
    private static Exception shown(Exception failure) { return failure instanceof FolderCrypto.CryptoException && !((FolderCrypto.CryptoException) failure).code.equals("data") ? problem(((FolderCrypto.CryptoException) failure).code) : failure; }
    private static byte[] read(SharedFolder folder) throws Exception {
        try (InputStream input = folder.open("sync", NAME)) {
            if (input == null) return null;
            ByteArrayOutputStream output = new ByteArrayOutputStream(); byte[] buffer = new byte[4096]; int count;
            while ((count = input.read(buffer)) != -1 && output.size() <= 65536) output.write(buffer, 0, count);
            return output.toByteArray();
        }
    }
    private void save(boolean remember) throws Exception { this.remember = remember; LibraryFiles.write(this.settings, new JSONObject().put("remember", remember).put("key", this.id()).toString().getBytes(StandardCharsets.UTF_8)); }
    private void accept(byte[] file, byte[] raw, boolean remember) throws Exception {
        LibraryFiles.write(this.file, file);
        this.envelope = file; this.key = raw; this.status = "open"; this.remembered = false; this.save(remember);
        if (!remember) { this.vault.remove(); return; }
        try { this.vault.store(raw); this.remembered = true; }
        catch (Exception failure) { PlaybackDiagnostics.record("exchange.key.store", "Android did not save the key of the library folder; the password is needed after a restart", failure); }
    }
    /** The shared file is first: when this step fails, the old password still works on each device. */
    private void replace(SharedFolder folder, byte[] next) throws Exception { folder.write("sync", NAME, next.length, output -> output.write(next)); LibraryFiles.write(this.file, next); this.envelope = next; }

    /** Compares the key file of the folder with the copy of this device. Another device could set or change the password. `needed`: this device encrypts its library. */
    void attach(SharedFolder folder, boolean needed, Fits fits) throws Exception {
        byte[] shared = read(folder);
        if (shared != null) {
            if (!FolderCrypto.validKeyFile(shared)) { this.status = "key-damaged"; return; }
            if (this.envelope == null || !FolderCrypto.keyId(shared).equals(FolderCrypto.keyId(this.envelope))) { this.envelope = shared; this.key = null; this.remembered = false; }
            else if (!Arrays.equals(shared, this.envelope)) { LibraryFiles.write(this.file, shared); this.envelope = shared; }
            this.status = this.key == null ? "locked" : "open";
            return;
        }
        Boolean other = fits.test(this.key);
        // Without encryption the folder needs no key file. A later password makes a new one.
        if (this.envelope == null || other == null && !needed) this.status = other == null ? "new" : "waiting";
        else if (this.key == null) this.status = "locked";
        else if (Boolean.FALSE.equals(other)) this.status = "waiting";
        else { byte[] own = this.envelope; folder.write("sync", NAME, own.length, output -> output.write(own)); this.status = "open"; }
    }
    private void need(boolean allowed) throws KeyException { if (!allowed) throw problem("state"); }
    /** Sets the first password. The result is the recovery key: it is shown one time and not saved. */
    String create(SharedFolder folder, String password, boolean remember) throws Exception {
        this.need(this.status.equals("new") && read(folder) == null);
        try {
            FolderCrypto.NewKey created = FolderCrypto.create(password, this.iterations);
            folder.write("sync", NAME, created.file.length, output -> output.write(created.file)); this.accept(created.file, created.raw, remember);
            return created.recoveryKey;
        } catch (Exception failure) { throw shown(failure); }
    }
    void unlock(String password, boolean remember) throws Exception { this.need(this.status.equals("locked") && this.envelope != null); try { this.accept(this.envelope, FolderCrypto.open(this.envelope, password), remember); } catch (Exception failure) { throw shown(failure); } }
    void change(SharedFolder folder, String current, String next) throws Exception { this.need(this.status.equals("open")); try { this.replace(folder, FolderCrypto.withPassword(this.envelope, FolderCrypto.open(this.envelope, current), next, this.iterations)); } catch (Exception failure) { throw shown(failure); } }
    void reset(SharedFolder folder, String recoveryKey, String password) throws Exception {
        this.need((this.status.equals("open") || this.status.equals("locked")) && this.envelope != null);
        try { byte[] raw = FolderCrypto.openWithRecoveryKey(this.envelope, recoveryKey); this.replace(folder, FolderCrypto.withPassword(this.envelope, raw, password, this.iterations)); this.accept(this.envelope, raw, this.remember); } catch (Exception failure) { throw shown(failure); }
    }
    void remember(boolean value, String password) throws Exception {
        if (value) { this.need(this.status.equals("open")); try { this.accept(this.envelope, FolderCrypto.open(this.envelope, password), true); } catch (Exception failure) { throw shown(failure); } }
        else { this.save(false); this.remembered = false; this.vault.remove(); }
    }
}

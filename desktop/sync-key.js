import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { changePassword, createKeyEnvelope, EncryptionError, resetPassword } from "@karatala/karatala-ts/encryption";
import { keyFileId, makeKeyCheck, openKeyFileForDevice, rememberedKey, validKeyFile } from "./library-key.js";

export const syncKeyName = "library.key";
const messages = {
  "empty-password": "The password is empty. Type a password, for example four words that only you know. / Пароль пустой. Введите пароль, например четыре слова, которые знаете только вы.",
  "wrong-password": "The password is wrong. Type the password that you set for the shared folder on the first device. If you forgot it, use the recovery key. / Неверный пароль. Введите пароль, который вы задали для общей папки на первом устройстве. Если вы его забыли, используйте ключ восстановления.",
  "wrong-recovery-key": "This recovery key does not fit the shared folder. Use the key that was shown when you set its password. / Этот ключ восстановления не подходит к общей папке. Используйте ключ, который был показан, когда вы задавали её пароль.",
  "recovery-key-text": "The recovery key has a typing mistake. It has 11 groups of 5 letters and digits, for example ABCDE-FGHJK-... Compare each group with your copy. / В ключе восстановления опечатка. В нём 11 групп по 5 букв и цифр, например ABCDE-FGHJK-... Сравните каждую группу с вашей копией.",
  "unsupported-format": "The key file of the shared folder was made by a newer version of Shravanam. Install the newest version on this device. / Файл ключа общей папки создан более новой версией Shravanam. Установите на это устройство последнюю версию.",
  state: "This action is not available now. Close this window, look at the state of the folder and try again. / Сейчас это действие недоступно. Закройте это окно, посмотрите состояние папки и повторите.",
};
const failure = code => Object.assign(new Error(messages[code]), { code });
const shown = error => error instanceof EncryptionError && Object.hasOwn(messages, error.code) ? failure(error.code) : error;
async function readKey(path) { try { return new Uint8Array(await readFile(path)); } catch (error) { if (error.code === "ENOENT") return null; throw error; } }

/**
 * The key of the shared folder. `sync/library.key` in the folder holds it, locked with the password and with the recovery key, and each device has its own copy in `state`.
 * The key stays in memory. Only the key, never the password, can go to the protected storage of the operating system for "remember on this device".
 * The caller runs these actions one after another.
 * @param {string} state The private folder of this device.
 * @param {{ secrets: import("../src/device-secret.ts").DeviceSecretStore, iterations?: number }} options
 */
export async function createSyncKey(state, { secrets, iterations }) {
  const localPath = join(state, "sync.key"), settingsPath = join(state, "sync-key.json"), options = iterations ? { iterations } : {};
  /** @type {{ remember: boolean, check: string | null }} */
  let settings = { remember: true, check: null };
  /** @type {Uint8Array | null} */
  let envelope = await readKey(localPath);
  /** @type {CryptoKey | null} */
  let key = null;
  let remembered = false, sharedPath = "";
  /** @type {"new" | "locked" | "waiting" | "key-damaged" | "open"} */
  let status = "locked";
  try { const saved = JSON.parse(await readFile(settingsPath, "utf8")); settings = { remember: saved.remember !== false, check: typeof saved.check === "string" ? saved.check : null }; }
  catch (error) { if (error.code !== "ENOENT") console.warn("Cannot read the settings of the folder key", error.name); }
  if (!envelope || !validKeyFile(envelope)) envelope = null;
  else if (settings.remember) { key = await rememberedKey(secrets, envelope, settings.check); remembered = key !== null; }

  const save = next => { settings = next; return writeFileAtomic(settingsPath, JSON.stringify(settings)); };
  async function forget() { remembered = false; await secrets.remove().catch(() => {}); }
  /** Opens a key file with the password. The key goes to the protected storage only when the person wants that. */
  async function open(file, password, remember) {
    const { raw, dataKey } = await openKeyFileForDevice(file, password);
    try {
      await writeFileAtomic(localPath, file);
      envelope = file; key = dataKey; status = "open";
      await save({ remember, check: await makeKeyCheck(file, dataKey) });
      if (!remember || !secrets.supported) { await forget(); return; }
      try { await secrets.store(raw); remembered = true; }
      catch (error) { remembered = false; console.warn("Cannot save the folder key in the protected storage of this device", error?.code ?? error?.name); }
    } finally { raw.fill(0); }
  }
  /** A new password. The shared file is first: when this step fails, the old password still works on each device. */
  async function replace(next) {
    await mkdir(dirname(sharedPath), { recursive: true });
    await writeFileAtomic(sharedPath, next);
    await writeFileAtomic(localPath, next);
    envelope = next;
  }

  return {
    get status() { return status; },
    get key() { return status === "open" ? key : null; },
    /** Another value means another key: all files of the folder must be written again. */
    get id() { return envelope ? keyFileId(envelope) : null; },
    state: () => ({ remember: settings.remember, rememberSupported: secrets.supported, remembered }),
    /**
     * Compares the key file of the folder with the copy of this device. Another device could set or change the password.
     * @param {string} directory The `sync` folder.
     * @param {(key: CryptoKey) => Promise<boolean | null>} fits Tells if the key opens the library of another device. Null: there is none.
     */
    async attach(directory, fits) {
      sharedPath = join(directory, syncKeyName);
      const shared = await readKey(sharedPath);
      if (shared) {
        if (!validKeyFile(shared)) { status = "key-damaged"; return; }
        if (!envelope || keyFileId(shared) !== keyFileId(envelope)) { envelope = shared; key = null; remembered = false; }
        else if (Buffer.compare(shared, envelope) !== 0) { await writeFileAtomic(localPath, shared); envelope = shared; }
        status = key ? "open" : "locked";
        return;
      }
      const other = await fits(/** @type {CryptoKey} */ (key));
      if (!envelope) status = other === null ? "new" : "waiting";
      else if (!key) status = "locked";
      else if (other === false) status = "waiting";
      else { await mkdir(directory, { recursive: true }); await writeFileAtomic(sharedPath, envelope); status = "open"; }
    },
    /** Sets the first password. The result is the recovery key: it is shown one time and not saved. @param {string} password @param {boolean} remember */
    async create(password, remember) {
      if (status !== "new" || await readKey(sharedPath)) throw failure("state");
      try {
        await mkdir(dirname(sharedPath), { recursive: true });
        const created = await createKeyEnvelope(password, options);
        await writeFileAtomic(sharedPath, created.envelope);
        await open(created.envelope, password, remember);
        return created.recoveryKey;
      } catch (error) { throw shown(error); }
    },
    /** @param {string} password @param {boolean} remember */
    async unlock(password, remember) {
      if (status !== "locked" || !envelope) throw failure("state");
      try { await open(envelope, password, remember); } catch (error) { throw shown(error); }
    },
    /** @param {string} current @param {string} next */
    async change(current, next) {
      if (status !== "open" || !envelope) throw failure("state");
      try { await replace(await changePassword(envelope, current, next, options)); } catch (error) { throw shown(error); }
    },
    /** @param {string} recoveryKey @param {string} password */
    async reset(recoveryKey, password) {
      if (status !== "open" && status !== "locked" || !envelope) throw failure("state");
      try { await replace(await resetPassword(envelope, recoveryKey, password, options)); await open(envelope, password, settings.remember); } catch (error) { throw shown(error); }
    },
    /** @param {boolean} value @param {string} password */
    async remember(value, password) {
      if (value) { if (status !== "open" || !envelope) throw failure("state"); try { await open(envelope, password, true); } catch (error) { throw shown(error); } }
      else { await save({ ...settings, remember: false }); await forget(); }
    },
  };
}

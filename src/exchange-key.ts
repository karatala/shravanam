import { changePassword, createKeyEnvelope, EncryptionError, openWithPasswordForDevice, resetPassword } from "@karatala/karatala-ts/encryption";
import type { ExchangeDevice, ExchangeFolder } from "./exchange-device";
import type { ExchangeKeyStatus } from "./library-exchange";
import { keyFileId, makeKeyCheck, rememberedKey, validKeyFile } from "./library-key";

export const syncKeyPath = "sync/library.key";
const localName = "sync.key", settingsName = "sync-key.json";
const messages: Record<string, string> = {
  "empty-password": "The password is empty. Type a password, for example four words that only you know. / Пароль пустой. Введите пароль, например четыре слова, которые знаете только вы.",
  "wrong-password": "The password is wrong. Type the password that you set for the shared folder on the first device. If you forgot it, use the recovery key. / Неверный пароль. Введите пароль, который вы задали для общей папки на первом устройстве. Если вы его забыли, используйте ключ восстановления.",
  "wrong-recovery-key": "This recovery key does not fit the shared folder. Use the key that was shown when you set its password. / Этот ключ восстановления не подходит к общей папке. Используйте ключ, который был показан, когда вы задавали её пароль.",
  "recovery-key-text": "The recovery key has a typing mistake. It has 11 groups of 5 letters and digits, for example ABCDE-FGHJK-... Compare each group with your copy. / В ключе восстановления опечатка. В нём 11 групп по 5 букв и цифр, например ABCDE-FGHJK-... Сравните каждую группу с вашей копией.",
  "unsupported-format": "The key file of the shared folder was made by a newer version of Shravanam. Install the newest version on this device. / Файл ключа общей папки создан более новой версией Shravanam. Установите на это устройство последнюю версию.",
  state: "This action is not available now. Close this window, look at the state of the folder and try again. / Сейчас это действие недоступно. Закройте это окно, посмотрите состояние папки и повторите.",
};
const failure = (code: string) => Object.assign(new Error(messages[code]), { code });
const shown = (error: unknown) => error instanceof EncryptionError && Object.hasOwn(messages, error.code) ? failure(error.code) : error;
const sameBytes = (first: Uint8Array, second: Uint8Array) => first.length === second.length && first.every((value, idx) => value === second[idx]);

/**
 * The key of the shared folder. `sync/library.key` in the folder holds it, locked with the password and with the recovery key, and each device has its own private copy.
 * The key stays in memory. Only the key, never the password, can go to the protected storage of the operating system for "remember on this device".
 * The caller runs these actions one after another.
 */
export async function createExchangeKey({ readState, writeState, secrets }: Pick<ExchangeDevice, "readState" | "writeState" | "secrets">, iterations?: number) {
  const options = iterations ? { iterations } : {};
  let settings: { remember: boolean; check: string | null } = { remember: true, check: null };
  let envelope = await readState(localName), key: CryptoKey | null = null, remembered = false, folder: ExchangeFolder | null = null;
  let status: ExchangeKeyStatus = "new";
  try { const text = await readState(settingsName); if (text) { const saved = JSON.parse(new TextDecoder().decode(text)); settings = { remember: saved.remember !== false, check: typeof saved.check === "string" ? saved.check : null }; } }
  catch (error) { console.warn("Cannot read the settings of the folder key", (error as Error).name); }
  if (!validKeyFile(envelope)) envelope = null;
  else if (settings.remember) { key = await rememberedKey(secrets, envelope, settings.check); remembered = key !== null; }

  const save = (next: typeof settings) => { settings = next; return writeState(settingsName, JSON.stringify(settings)); };
  async function forget() { remembered = false; await secrets.remove().catch(() => {}); }
  /** Opens a key file with the password. The key goes to the protected storage only when the person wants that. */
  async function open(file: Uint8Array, password: string, remember: boolean) {
    const { raw, dataKey } = await openWithPasswordForDevice(file, password);
    try {
      await writeState(localName, file);
      envelope = file; key = dataKey; status = "open";
      await save({ remember, check: await makeKeyCheck(file, dataKey) });
      if (!remember || !secrets.supported) { await forget(); return; }
      try { await secrets.store(raw); remembered = true; }
      catch (error) { remembered = false; const { code, name } = error as Error & { code?: string }; console.warn("Cannot save the folder key in the protected storage of this device", code ?? name); }
    } finally { raw.fill(0); }
  }
  /** A new password. The shared file is first: when this step fails, the old password still works on each device. */
  async function replace(next: Uint8Array) {
    await folder!.write(syncKeyPath, next);
    await writeState(localName, next);
    envelope = next;
  }

  return {
    get status() { return status; },
    get key() { return status === "open" ? key : null; },
    /** Another value means another key: all files of the folder must be written again. */
    get id() { return envelope ? keyFileId(envelope) : null; },
    state: () => ({ remember: settings.remember, rememberSupported: secrets.supported, remembered }),
    /** Compares the key file of the folder with the copy of this device. Another device could set or change the password. `fits` tells if the key opens an encrypted library in the folder. Null: there is none. `needed`: this device encrypts its library. */
    async attach(place: ExchangeFolder, needed: boolean, fits: (key: CryptoKey | null) => Promise<boolean | null>) {
      folder = place;
      const shared = await place.read(syncKeyPath);
      if (shared) {
        if (!validKeyFile(shared)) { status = "key-damaged"; return; }
        if (!envelope || keyFileId(shared) !== keyFileId(envelope)) { envelope = shared; key = null; remembered = false; }
        else if (!sameBytes(shared, envelope)) { await writeState(localName, shared); envelope = shared; }
        status = key ? "open" : "locked";
        return;
      }
      const other = await fits(key);
      // Without encryption the folder needs no key file. A later password makes a new one.
      if (!envelope || other === null && !needed) status = other === null ? "new" : "waiting";
      else if (!key) status = "locked";
      else if (other === false) status = "waiting";
      else { await place.write(syncKeyPath, envelope); status = "open"; }
    },
    /** Sets the first password. The result is the recovery key: it is shown one time and not saved. */
    async create(password: string, remember: boolean) {
      if (status !== "new" || await folder!.stat(syncKeyPath)) throw failure("state");
      try {
        const created = await createKeyEnvelope(password, options);
        await folder!.write(syncKeyPath, created.envelope);
        await open(created.envelope, password, remember);
        return created.recoveryKey;
      } catch (error) { throw shown(error); }
    },
    async unlock(password: string, remember: boolean) {
      if (status !== "locked" || !envelope) throw failure("state");
      try { await open(envelope, password, remember); } catch (error) { throw shown(error); }
    },
    async change(current: string, next: string) {
      if (status !== "open" || !envelope) throw failure("state");
      try { await replace(await changePassword(envelope as Uint8Array<ArrayBuffer>, current, next, options)); } catch (error) { throw shown(error); }
    },
    async reset(recoveryKey: string, password: string) {
      if (status !== "open" && status !== "locked" || !envelope) throw failure("state");
      try { await replace(await resetPassword(envelope as Uint8Array<ArrayBuffer>, recoveryKey, password, options)); await open(envelope, password, settings.remember); } catch (error) { throw shown(error); }
    },
    async remember(value: boolean, password: string) {
      if (value) { if (status !== "open" || !envelope) throw failure("state"); try { await open(envelope, password, true); } catch (error) { throw shown(error); } }
      else { await save({ ...settings, remember: false }); await forget(); }
    },
  };
}

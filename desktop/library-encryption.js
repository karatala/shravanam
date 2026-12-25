import { existsSync } from "node:fs";
import { readFile, unlink } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { changePassword, createKeyEnvelope, decryptBytes, encryptBytes, EncryptionError, KEY_ENVELOPE_LENGTH, openWithPassword, readEncryptedKind, resetPassword } from "@karatala/karatala-ts/encryption";
import { unsupportedDeviceSecrets } from "../src/device-secret.ts";
import { validLibraryEncryptionRequest } from "../src/library-encryption.ts";
import { databaseName } from "./library-database.js";
import { createLibraryFiles } from "./library-files.js";
import { importDataKey, openKeyFileForDevice } from "./library-key.js";

const messages = {
  "empty-password": "The password is empty. Type a password, for example four words that only you know. / Пароль пустой. Введите пароль, например четыре слова, которые знаете только вы.",
  "wrong-password": "The password is wrong. Type it again. If you forgot it, use the recovery key. / Неверный пароль. Введите его снова. Если вы его забыли, используйте ключ восстановления.",
  "wrong-recovery-key": "This recovery key does not open the library. Use the key that was shown when you turned encryption on. / Этот ключ восстановления не открывает библиотеку. Используйте ключ, который был показан при включении шифрования.",
  "recovery-key-text": "The recovery key has a typing mistake. It has 11 groups of 5 letters and digits, for example ABCDE-FGHJK-... Compare each group with your copy. / В ключе восстановления опечатка. В нём 11 групп по 5 букв и цифр, например ABCDE-FGHJK-... Сравните каждую группу с вашей копией.",
  "key-file-format": "The key file library.key is damaged. Restore it from a copy of the app data folder. / Файл ключа library.key повреждён. Восстановите его из копии папки данных приложения.",
  "unsupported-format": "The key file was made by a newer version of Shravanam. Install the new version. / Файл ключа создан более новой версией Shravanam. Установите новую версию.",
  "data-damaged": "A library file cannot be decrypted. It is damaged or belongs to another key. Restore it from a copy of the app data folder. / Файл библиотеки не расшифровывается. Он повреждён или относится к другому ключу. Восстановите его из копии папки данных приложения.",
  database: "The new library file shravanam.db has no encryption yet, so encryption cannot be turned on. Nothing was changed. / Новый файл библиотеки shravanam.db пока не шифруется, поэтому шифрование нельзя включить. Ничего не изменено.",
  "password-needed": "Type the library password to save the key on this device. / Введите пароль библиотеки, чтобы сохранить ключ на этом устройстве.",
  state: "This action is not available now. Reload the page and try again. / Сейчас это действие недоступно. Обновите страницу и повторите.",
  request: "Cannot use this encryption action. Reload the page and try again. / Не удалось выполнить действие с шифрованием. Обновите страницу и повторите.",
  storage: "Cannot write the library files. Check free disk space and access to the app data folder, then try again. Your data is not lost: each file stays readable. / Не удалось записать файлы библиотеки. Проверьте свободное место и доступ к папке данных приложения, затем повторите. Данные не потеряны: каждый файл остаётся читаемым.",
};
/** An error with a text for the person in the form "English / Русский". It never has a password, a key or data. */
function failure(code, cause) {
  const known = Object.hasOwn(messages, code) ? code : "storage";
  return Object.assign(new Error(messages[known], cause ? { cause } : undefined), { code: known });
}
const shown = error => error instanceof EncryptionError ? failure(error.code) : error?.code && Object.hasOwn(messages, error.code) && error.message === messages[error.code] ? error : failure("storage", error);

/**
 * Owns the encryption state of the desktop library: the key file `library.key`, the settings file `encryption.json`, the key in memory and the passes that turn encryption on and off.
 * The library files themselves belong to `files` (library-files.js). `secrets` is the protected storage of the operating system for "remember on this device".
 * Order that survives a crash at any point: turning on writes the key file first and then encrypts each file; turning off decrypts each file and removes the key file last. Between these steps every file is readable with the key.
 * @param {string} profile
 * @param {{ files?: ReturnType<typeof createLibraryFiles>, secrets?: import("../src/device-secret.ts").DeviceSecretStore, iterations?: number }} [options]
 */
export async function createLibraryEncryption(profile, { files = createLibraryFiles(profile), secrets = unsupportedDeviceSecrets, iterations } = {}) {
  const keyPath = join(profile, "library.key"), settingsPath = join(profile, "encryption.json");
  const options = iterations ? { iterations } : {};
  let settings = { offer: false, remember: true, turningOff: false, check: null };
  let envelope = null, dataKey = null, damagedFile = null, remembered = false, incomplete = false;
  /** @type {import("../src/library-encryption.ts").LibraryEncryptionStatus} */
  let status = "off";
  /** Reads the status after an action changed it. */
  const currentStatus = () => status;
  let opened = () => {};
  /** @type {Promise<void>} */
  const open = new Promise(resolve => { opened = resolve; });
  let serial = Promise.resolve();
  /**
   * @template Result
   * @param {() => Result | Promise<Result>} task
   * @returns {Promise<Result>}
   */
  function run(task) {
    const result = serial.then(task);
    serial = result.then(() => {}, () => {});
    return result;
  }
  const saveSettings = next => { settings = next; return writeFileAtomic(settingsPath, JSON.stringify(settings)); };
  const state = () => ({ status, offer: settings.offer && status === "off", remember: settings.remember, rememberSupported: secrets.supported, remembered, incomplete, damagedFile, folder: profile });

  // The check value tells if a remembered key belongs to this key file. Its context is the recovery part of the key file, which a password change keeps and another key file does not have.
  const checkContext = () => `key-check:${createHash("sha256").update(envelope.subarray(86)).digest("hex")}`;
  const checkText = new TextEncoder().encode("shravanam library key");
  const makeCheck = async key => Buffer.from(await encryptBytes(key, checkText, checkContext())).toString("base64");
  async function checked(key) {
    if (typeof settings.check !== "string") return false;
    try { await decryptBytes(key, Uint8Array.from(Buffer.from(settings.check, "base64")), checkContext()); return true; } catch { return false; }
  }
  async function storeSecret(raw, key) {
    try {
      await saveSettings({ ...settings, check: await makeCheck(key) });
      await secrets.store(raw);
      remembered = true;
    } catch (error) { remembered = false; console.warn("Cannot save the library key in the protected storage of this device", error?.code ?? error?.name); }
  }
  async function forgetSecret() { remembered = false; await secrets.remove().catch(() => {}); }

  /** Finishes turning off: every file becomes plain, then the remembered key and the key file are removed. */
  async function finishOff() {
    await files.setKey(dataKey, false);
    await files.convert();
    await forgetSecret();
    await unlink(keyPath).catch(error => { if (error.code !== "ENOENT") throw error; });
    envelope = null;
    await saveSettings({ ...settings, turningOff: false, check: null });
    await files.setKey(null);
    dataKey = null; incomplete = false;
    status = "off";
  }
  /** Takes a key that opens the key file. Checks that every library file decrypts before the library is opened, then continues a pass that was interrupted. */
  async function openWith(key) {
    await files.setKey(key, !settings.turningOff);
    const damaged = await files.firstDamaged();
    if (damaged) { await files.setKey(null); status = "data-damaged"; damagedFile = damaged; return; }
    dataKey = key; damagedFile = null;
    if (settings.turningOff) await finishOff();
    else {
      status = "unlocked";
      try { await files.convert(); incomplete = false; }
      catch (error) { incomplete = true; console.warn("Cannot finish the encryption of the library files", error?.code ?? error?.name); }
    }
    opened();
  }

  async function unlock(password) {
    if (status !== "locked" && status !== "data-damaged") throw failure("state");
    let raw = null, key;
    if (settings.remember && secrets.supported) ({ raw, dataKey: key } = await openKeyFileForDevice(envelope, password));
    else key = await openWithPassword(envelope, password);
    try {
      await openWith(key);
      if (raw && currentStatus() === "unlocked") await storeSecret(raw, key);
    } finally { raw?.fill(0); }
  }
  async function enable(password, remember) {
    if (status !== "off") throw failure("state");
    if (existsSync(join(profile, databaseName))) throw failure("database");
    const created = await createKeyEnvelope(password, options);
    await writeFileAtomic(keyPath, created.envelope);
    envelope = created.envelope; dataKey = created.dataKey;
    await files.setKey(dataKey, true);
    status = "unlocked";
    try {
      await saveSettings({ offer: false, remember, turningOff: false, check: await makeCheck(dataKey) });
      await files.convert();
      incomplete = false;
    } catch (error) { incomplete = true; console.warn("Cannot finish the encryption of the library files", error?.code ?? error?.name); }
    if (remember && secrets.supported) {
      const { raw } = await openKeyFileForDevice(envelope, password);
      try { await storeSecret(raw, dataKey); } finally { raw.fill(0); }
    }
    // The recovery key leaves the host only here, one time. It is not saved.
    return { ...state(), recoveryKey: created.recoveryKey };
  }
  async function disable(password) {
    if (status !== "unlocked") throw failure("state");
    await openWithPassword(envelope, password);
    await saveSettings({ ...settings, turningOff: true });
    await finishOff();
  }
  async function newPassword(current, next) {
    if (status !== "unlocked") throw failure("state");
    const changed = await changePassword(envelope, current, next, options);
    await writeFileAtomic(keyPath, changed);
    envelope = changed;
  }
  async function reset(recoveryKey, password) {
    if (!envelope) throw failure("state");
    const changed = await resetPassword(envelope, recoveryKey, password, options);
    await writeFileAtomic(keyPath, changed);
    envelope = changed;
    if (status !== "unlocked") await unlock(password);
  }
  async function remember(value, password) {
    if (!value) { await saveSettings({ ...settings, remember: false }); await forgetSecret(); return; }
    if (status === "unlocked" && secrets.supported) {
      if (!password) throw failure("password-needed");
      const { raw, dataKey: key } = await openKeyFileForDevice(envelope, password);
      try { await saveSettings({ ...settings, remember: true }); await storeSecret(raw, key); } finally { raw.fill(0); }
    } else await saveSettings({ ...settings, remember: true });
  }

  // Start: read the settings and the key file, then open the library when it is plain or the key is remembered.
  let firstStart = false;
  try {
    const saved = JSON.parse(await readFile(settingsPath, "utf8"));
    settings = { offer: saved.offer === true, remember: saved.remember !== false, turningOff: saved.turningOff === true, check: typeof saved.check === "string" ? saved.check : null };
  } catch (error) { firstStart = error.code === "ENOENT"; }
  try { envelope = new Uint8Array(await readFile(keyPath)); } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (!envelope) {
    const encrypted = await files.encryptedNames();
    if (encrypted.length) { status = "key-missing"; damagedFile = encrypted[0]; }
    else {
      // Only a new installation gets the offer. A library that exists stays plain until the person turns encryption on in Settings.
      if (firstStart && await files.kind("library.json") === "missing" && !existsSync(join(profile, databaseName))) await saveSettings({ ...settings, offer: true });
      else if (settings.turningOff) await saveSettings({ ...settings, turningOff: false, check: null });
      opened();
    }
  } else if (envelope.length !== KEY_ENVELOPE_LENGTH || readEncryptedKind(envelope) !== "key-envelope") status = "key-damaged";
  else {
    status = "locked";
    if (settings.remember && secrets.supported) {
      const raw = await secrets.load().catch(() => null);
      if (raw?.length === 32) {
        const key = await importDataKey(raw);
        raw.fill(0);
        // A key that does not belong to this key file is ignored, and the password is asked.
        if (await checked(key)) { remembered = true; await openWith(key); }
      }
    }
  }

  return {
    state,
    /** Resolves when the library can be opened: it is plain, or the key is in memory and every file decrypts. */
    whenOpen: () => open,
    request(request) {
      return run(async () => {
        if (!validLibraryEncryptionRequest(request)) throw failure("request");
        try {
          if (request.type === "enable") return await enable(request.password, request.remember);
          if (request.type === "unlock") await unlock(request.password);
          else if (request.type === "disable") await disable(request.password);
          else if (request.type === "change-password") await newPassword(request.current, request.next);
          else if (request.type === "reset-password") await reset(request.recoveryKey, request.password);
          else if (request.type === "remember") await remember(request.value, request.password);
          else if (request.type === "decline") await saveSettings({ ...settings, offer: false });
          return state();
        } catch (error) { throw shown(error); }
      });
    },
  };
}

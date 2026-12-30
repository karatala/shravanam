import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { EncryptionError, openWithPassword, openWithRecoveryKey } from "@karatala/karatala-ts/encryption";
import { validLibraryEncryptionRequest } from "../src/library-encryption.ts";
import { databaseName } from "./library-database.js";
import { createLibraryFiles } from "./library-files.js";
import { rememberedKey, validKeyFile } from "../src/library-key.ts";
import { errorFacts } from "./error-facts.js";

const messages = {
  "empty-password": "The password is empty. Type the password of the library. / Пароль пустой. Введите пароль библиотеки.",
  "wrong-password": "The password is wrong. Type it again. If you forgot it, use the recovery key. / Неверный пароль. Введите его снова. Если вы его забыли, используйте ключ восстановления.",
  "wrong-recovery-key": "This recovery key does not open the library. Use the key that was shown when you turned encryption on. / Этот ключ восстановления не открывает библиотеку. Используйте ключ, который был показан при включении шифрования.",
  "recovery-key-text": "The recovery key has a typing mistake. It has 11 groups of 5 letters and digits, for example ABCDE-FGHJK-... Compare each group with your copy. / В ключе восстановления опечатка. В нём 11 групп по 5 букв и цифр, например ABCDE-FGHJK-... Сравните каждую группу с вашей копией.",
  "key-file-format": "The key file library.key is damaged. Restore it from a copy of the app data folder. / Файл ключа library.key повреждён. Восстановите его из копии папки данных приложения.",
  "unsupported-format": "The key file was made by a newer version of Shravanam. Install the new version. / Файл ключа создан более новой версией Shravanam. Установите новую версию.",
  state: "This action is not available now. Reload the page and try again. / Сейчас это действие недоступно. Обновите страницу и повторите.",
  storage: "Cannot read the library files. Check access to the app data folder, then try again. Nothing was changed. / Не удалось прочитать файлы библиотеки. Проверьте доступ к папке данных приложения и повторите. Ничего не изменено.",
};
/** An error with a text for the person in the form "English / Русский". It never has a password, a key or data. */
const failure = (/** @type {keyof typeof messages} */ code, /** @type {unknown} */ cause = undefined) => Object.assign(new Error(messages[code], cause ? { cause } : undefined), { code });

/**
 * Opens libraries that an earlier version encrypted, one time, so they can move to `shravanam.db`. The old files are only read.
 * The key comes from the protected storage of the operating system when the earlier version remembered it there, else from the password or the recovery key.
 * @param {string} profile
 * @param {{ sources?: string[], secretsOf: (source: string) => import("../src/device-secret.ts").DeviceSecretStore }} options `sources`: the old profiles that become one library.
 */
export async function createLibraryEncryption(profile, { sources = [profile], secretsOf }) {
  /** @type {Map<string, ReturnType<typeof createLibraryFiles>>} */
  const opened = new Map();
  const waiting = existsSync(join(profile, databaseName)) ? [] : [...sources];
  /** @type {import("../src/library-encryption.ts").LibraryEncryptionState} */
  let current = { status: "open", damagedFile: null, folder: profile };
  /** @type {Uint8Array | null} */
  let envelope = null;
  let finish = (/** @type {typeof opened} */ value) => {};
  /** @type {Promise<typeof opened>} */
  const open = new Promise(resolve => { finish = resolve; });
  /** @type {Promise<unknown>} */
  let serial = Promise.resolve();

  /** Takes a key that opens the key file. Each file must decrypt before the library moves. @param {CryptoKey} key */
  async function openWith(key) {
    const folder = waiting[0], files = createLibraryFiles(folder);
    await files.setKey(key);
    const damagedFile = await files.firstDamaged();
    if (damagedFile) { current = { status: "data-damaged", damagedFile, folder }; return; }
    opened.set(folder, files);
    waiting.shift();
    await next();
  }
  /** Looks at the next old profile. A plain one needs nothing. */
  async function next() {
    for (; waiting.length; waiting.shift()) {
      const folder = waiting[0], encrypted = await createLibraryFiles(folder).encryptedNames();
      if (!encrypted.length) continue;
      try { envelope = new Uint8Array(await readFile(join(folder, "library.key"))); }
      catch (error) { if (errorFacts(error).code !== "ENOENT") throw error; current = { status: "key-missing", damagedFile: encrypted[0], folder }; return; }
      if (!validKeyFile(envelope)) { current = { status: "key-damaged", damagedFile: null, folder }; return; }
      current = { status: "locked", damagedFile: null, folder };
      const { check = null } = await readFile(join(folder, "encryption.json"), "utf8").then(JSON.parse).catch(() => ({})), key = await rememberedKey(secretsOf(folder), envelope, check);
      if (key) await openWith(key);
      return;
    }
    current = { status: "open", damagedFile: null, folder: profile };
    finish(opened);
  }
  await next();

  return {
    state: () => current,
    /** Resolves when each old library can be read. The result has the readers of the encrypted ones. */
    whenOpen: () => open,
    /** @param {import("../src/library-encryption.ts").LibraryEncryptionRequest} request */
    request(request) {
      const result = serial.then(async () => {
        if (!validLibraryEncryptionRequest(request)) throw failure("state");
        if (request.type === "state") return current;
        if (!envelope || current.status !== "locked" && current.status !== "data-damaged") throw failure("state");
        try { await openWith(await (request.type === "unlock" ? openWithPassword(envelope, request.password) : openWithRecoveryKey(envelope, request.recoveryKey))); }
        catch (error) { throw error instanceof EncryptionError && Object.hasOwn(messages, error.code) ? failure(/** @type {keyof typeof messages} */ (error.code)) : failure("storage", error); }
        return current;
      });
      serial = result.catch(() => {});
      return result;
    },
  };
}

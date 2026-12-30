import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { decryptChunkedBytes, readEncryptedKind } from "@karatala/karatala-ts/encryption";
import { errorFacts } from "./error-facts.js";

/** The files with library data in JSON form. An earlier version could keep them encrypted. */
export const libraryFileNames = ["library.json", "progress.json", "backup.json", "playback.json", "sleep.json"];

const decoder = new TextDecoder();

/** A library file is encrypted, but the application has no key in memory. */
export class LibraryLockedError extends Error {
  constructor(/** @type {string} */ name) {
    super(`The file ${name} is encrypted and the library is locked. Type the library password first.`);
    this.name = "LibraryLockedError";
    this.code = "locked";
  }
}

/**
 * The one reader and writer of the JSON library files of one folder.
 * It writes plain text. With a key it also reads the encrypted files of an earlier version, for their move to `shravanam.db`.
 * All actions run one after another. Each write replaces the complete file.
 */
export function createLibraryFiles(/** @type {string} */ profile) {
  let /** @type {CryptoKey | null} */ key = null;
  /** @type {Promise<unknown>} */
  let serial = Promise.resolve();
  const path = (/** @type {string} */ name) => { if (!libraryFileNames.includes(name)) throw new Error(`"${name}" is not a library file.`); return join(profile, name); };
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
  async function decode(/** @type {string} */ name, /** @type {Uint8Array} */ bytes) {
    if (readEncryptedKind(bytes) === null) return decoder.decode(bytes);
    if (!key) throw new LibraryLockedError(name);
    // The file name binds the encrypted data to its place: a file that was renamed to another library file does not open.
    return decoder.decode(await decryptChunkedBytes(key, bytes, name));
  }
  async function storedKind(/** @type {string} */ name) {
    try { return readEncryptedKind(await readFile(path(name))) === null ? "plain" : "encrypted"; }
    catch (error) { if (errorFacts(error).code === "ENOENT") return "missing"; throw error; }
  }
  return {
    /** Sets the key that reads encrypted files. */
    setKey(/** @type {CryptoKey | null} */ next) { return run(() => { key = next; }); },
    /** Gives the text of a file. A missing file gives the usual ENOENT error. */
    read(/** @type {string} */ name) { const file = path(name); return run(async () => decode(name, await readFile(file))); },
    write(/** @type {string} */ name, /** @type {string} */ text) { const file = path(name); return run(() => writeFileAtomic(file, text)); },
    remove(/** @type {string} */ name) { const file = path(name); return run(() => unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; })); },
    /** Names of the files that are stored encrypted now. */
    async encryptedNames() {
      const names = [];
      for (const name of libraryFileNames) if (await run(() => storedKind(name)) === "encrypted") names.push(name);
      return names;
    },
    /** Decrypts each encrypted file one time and returns the name of the first file that does not open, or null. Nothing is written. */
    async firstDamaged() {
      for (const name of libraryFileNames) {
        try { await this.read(name); }
        catch (error) { if (errorFacts(error).code !== "ENOENT") return name; }
      }
      return null;
    },
  };
}

import { readdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { decryptChunkedBytes, encryptChunkedBytes, readEncryptedKind } from "@karatala/karatala-ts/encryption";

/** The profile files that hold library data. Only these files are encrypted; settings files and media stay plain. */
export const libraryFileNames = ["library.json", "progress.json", "backup.json", "playback.json", "sleep.json"];

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const escaped = name => name.replace(/[.]/g, "\\.");
/** Unfinished copies that an interrupted save can leave beside a library file. */
const leftover = new RegExp(`^(${libraryFileNames.map(escaped).join("|")})\\.(pending|[0-9a-f-]{36}\\.tmp)$`);

/** A library file is encrypted, but the application has no key in memory. */
export class LibraryLockedError extends Error {
  constructor(name) {
    super(`The file ${name} is encrypted and the library is locked. Type the library password first.`);
    this.name = "LibraryLockedError";
    this.code = "locked";
  }
}

/**
 * The one reader and writer of the library files of a desktop profile.
 * Without a key it reads and writes plain text, as before. With a key it writes each file encrypted and reads both forms, so a pass that was interrupted leaves every file readable.
 * All actions run one after another. Each write replaces the complete file.
 */
export function createLibraryFiles(profile) {
  let key = null;
  let encryptWrites = false;
  let serial = Promise.resolve();
  const path = name => { if (!libraryFileNames.includes(name)) throw new Error(`"${name}" is not a library file.`); return join(profile, name); };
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
  async function decode(name, bytes) {
    if (readEncryptedKind(bytes) === null) return decoder.decode(bytes);
    if (!key) throw new LibraryLockedError(name);
    return decoder.decode(await decryptChunkedBytes(key, bytes, name));
  }
  /** The file name binds the encrypted data to its place: a file that was renamed to another library file does not open. */
  const encode = async (name, text) => encryptWrites && key ? encryptChunkedBytes(key, encoder.encode(text), name) : text;
  async function storedKind(name) {
    try { return readEncryptedKind(await readFile(path(name))) === null ? "plain" : "encrypted"; }
    catch (error) { if (error.code === "ENOENT") return "missing"; throw error; }
  }
  return {
    /** Sets the key that reads encrypted files. With `encrypt` false new writes are plain: this is the state while encryption is turned off. */
    setKey(next, encrypt = Boolean(next)) { return run(() => { key = next; encryptWrites = Boolean(next) && encrypt; }); },
    /** Gives the text of a file. A missing file gives the usual ENOENT error. */
    read(name) { const file = path(name); return run(async () => decode(name, await readFile(file))); },
    write(name, text) { const file = path(name); return run(async () => writeFileAtomic(file, await encode(name, text))); },
    remove(name) { const file = path(name); return run(() => unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; })); },
    kind(name) { return run(() => storedKind(name)); },
    /** Names of the files that are stored encrypted now. */
    async encryptedNames() {
      const names = [];
      for (const name of libraryFileNames) if (await this.kind(name) === "encrypted") names.push(name);
      return names;
    },
    /** Decrypts each encrypted file one time and returns the name of the first file that does not open, or null. Nothing is written. */
    async firstDamaged() {
      for (const name of libraryFileNames) {
        try { await this.read(name); }
        catch (error) { if (error.code !== "ENOENT") return name; }
      }
      return null;
    },
    /**
     * Writes each file in the form that new writes have now: encrypted, or plain. A file that already has this form is not touched, so the pass can run again after an interruption.
     * Each file is one step between other reads and writes, and it is replaced as a whole. `step` is called before each file; tests use it to stop in the middle.
     */
    async convert(step) {
      for (const name of libraryFileNames) {
        await step?.(name);
        await run(async () => {
          const file = path(name);
          let bytes;
          try { bytes = await readFile(file); } catch (error) { if (error.code === "ENOENT") return; throw error; }
          const encrypted = readEncryptedKind(bytes) !== null;
          if (encrypted === encryptWrites) return;
          await writeFileAtomic(file, await encode(name, await decode(name, bytes)));
        });
      }
      // An interrupted save of an earlier time can leave a plain copy of a library file. No save runs inside this step, so every such file is old.
      if (encryptWrites) await run(async () => {
        for (const entry of await readdir(profile)) if (leftover.test(entry)) await unlink(join(profile, entry)).catch(() => {});
      });
    },
  };
}

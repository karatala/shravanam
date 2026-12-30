import { mkdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";

// CRYPTPROTECT_UI_FORBIDDEN: never show a system window; fail instead.
const noWindow = 1;
// Binds the protected data to this use, so another blob of the same Windows user does not open here.
const purpose = new TextEncoder().encode("org.karatala.shravanam library key v1");

/** DATA_BLOB of 64-bit Windows: 4 bytes length, 4 bytes padding, 8 bytes pointer. */
function blob(/** @type {typeof import("bun:ffi")} */ ffi, /** @type {Uint8Array} */ bytes) {
  const structure = Buffer.alloc(16);
  structure.writeUInt32LE(bytes.length, 0);
  structure.writeBigUInt64LE(BigInt(ffi.ptr(bytes)), 8);
  return structure;
}

/**
 * Windows Data Protection API for the current Windows user. The protected bytes are in `library.key.device` in the profile.
 * Another Windows user and another computer cannot open this file. A program that runs as the same Windows user can.
 */
export function createWindowsDeviceSecrets(/** @type {string} */ profile) {
  const path = join(profile, "library.key.device");
  async function transform(/** @type {"CryptProtectData" | "CryptUnprotectData"} */ name, /** @type {Uint8Array} */ input) {
    const ffi = await import("bun:ffi");
    const arguments_ = [ffi.FFIType.ptr, ffi.FFIType.ptr, ffi.FFIType.ptr, ffi.FFIType.ptr, ffi.FFIType.ptr, ffi.FFIType.u32, ffi.FFIType.ptr];
    const crypt = ffi.dlopen("crypt32.dll", { [name]: { args: arguments_, returns: ffi.FFIType.i32 } });
    const kernel = ffi.dlopen("kernel32.dll", { LocalFree: { args: [ffi.FFIType.ptr], returns: ffi.FFIType.ptr } });
    try {
      const data = Buffer.from(input), entropy = Buffer.from(purpose), output = Buffer.alloc(16);
      const source = blob(ffi, data), extra = blob(ffi, entropy);
      const done = crypt.symbols[name](source, null, extra, null, null, noWindow, output);
      data.fill(0);
      if (!done) throw new Error(`Windows refused ${name}.`);
      const address = /** @type {import("bun:ffi").Pointer} */ (Number(output.readBigUInt64LE(8))), length = output.readUInt32LE(0);
      try { return new Uint8Array(ffi.toArrayBuffer(address, 0, length)).slice(); }
      finally { new Uint8Array(ffi.toArrayBuffer(address, 0, length)).fill(0); kernel.symbols.LocalFree(address); }
    } finally { crypt.close(); kernel.close(); }
  }
  return {
    supported: process.arch === "x64" || process.arch === "arm64",
    async load() {
      let stored;
      try { stored = await readFile(path); } catch { return null; }
      try { return await transform("CryptUnprotectData", stored); } catch { return null; }
    },
    async store(/** @type {Uint8Array} */ secret) { await mkdir(profile, { recursive: true, mode: 0o700 }); await writeFileAtomic(path, await transform("CryptProtectData", secret)); },
    async remove() { await unlink(path).catch(error => { if (error.code !== "ENOENT") throw error; }); },
  };
}

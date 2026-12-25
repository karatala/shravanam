import { decryptBytes, encryptBytes, EncryptionError, KEY_ENVELOPE_LENGTH, MAXIMUM_ITERATIONS, MINIMUM_ITERATIONS, readEncryptedKind } from "@karatala/karatala-ts/encryption";
import { ContentHash } from "./data/content-identity";
import { byteText } from "./data/db/bytes";
import type { DeviceSecretStore } from "./device-secret";

type Bytes = Uint8Array<ArrayBuffer>;
/** Makes the data key from its 32 bytes, in the same form as the shared encryption module: AES-256-GCM, not exportable. */
export const importDataKey = (raw: Uint8Array) => globalThis.crypto.subtle.importKey("raw", raw as Bytes, "AES-GCM", false, ["encrypt", "decrypt"]);

/**
 * Opens the key file with the password and also gives the 32 bytes of the data key, for the protected storage of the operating system.
 * The shared module gives only a key that cannot be exported, so "remember on this device" reads the password part of the key file here, from the byte layout of format version 1 in the module README.
 * Use it only when the bytes go to the protected storage, and set them to zero after that. Every other unlock uses `openWithPassword` of the module.
 */
export async function openKeyFileForDevice(envelope: Uint8Array, password: string) {
  if (envelope.length !== KEY_ENVELOPE_LENGTH || readEncryptedKind(envelope as Bytes) !== "key-envelope") throw new EncryptionError("key-file-format", "This is not a key file.");
  if (envelope[4] !== 1 || envelope[5] !== 1) throw new EncryptionError("unsupported-format", "The key file has a newer format.");
  const iterations = new DataView(envelope.buffer, envelope.byteOffset, envelope.length).getUint32(6);
  if (iterations < MINIMUM_ITERATIONS || iterations > MAXIMUM_ITERATIONS) throw new EncryptionError("key-file-format", "The key file is damaged.");
  const text = password.normalize("NFKC");
  if (!text) throw new EncryptionError("empty-password", "The password is empty.");
  const { subtle } = globalThis.crypto, part = (start: number, end: number) => envelope.slice(start, end) as Bytes;
  const material = await subtle.importKey("raw", new TextEncoder().encode(text), "PBKDF2", false, ["deriveKey"]);
  const passwordKey = await subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: part(10, 26), iterations }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  let raw: Uint8Array;
  try { raw = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: part(26, 38), additionalData: part(0, 26), tagLength: 128 }, passwordKey, part(38, 86))); }
  catch { throw new EncryptionError("wrong-password", "The password is wrong, or the key file is damaged."); }
  return { raw, dataKey: await importDataKey(raw) };
}

/** Tells key files apart. A password change keeps the recovery part, and another key file has a different one. */
export function keyFileId(envelope: Uint8Array) { const hash = new ContentHash(); hash.update(envelope.subarray(86)); return hash.digest(); }
export const validKeyFile = (envelope: Uint8Array | null): envelope is Uint8Array => envelope?.length === KEY_ENVELOPE_LENGTH && readEncryptedKind(envelope as Bytes) === "key-envelope";

// The check value tells if a remembered key belongs to a key file.
const checkText = new TextEncoder().encode("shravanam library key"), checkContext = (envelope: Uint8Array) => `key-check:${keyFileId(envelope)}`;
export const makeKeyCheck = async (envelope: Uint8Array, key: CryptoKey) => byteText.encode(await encryptBytes(key, checkText, checkContext(envelope)));
/** Gives the key that this device remembers for a key file, or null. */
export async function rememberedKey(secrets: DeviceSecretStore, envelope: Uint8Array, check: unknown): Promise<CryptoKey | null> {
  if (!secrets.supported || typeof check !== "string") return null;
  const raw = await secrets.load().catch(() => null);
  if (raw?.length !== 32) return null;
  try {
    const key = await importDataKey(raw);
    await decryptBytes(key, byteText.decode(check) as Bytes, checkContext(envelope));
    return key;
  } catch { return null; }
  finally { raw.fill(0); }
}

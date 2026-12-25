import { EncryptionError, KEY_ENVELOPE_LENGTH, MAXIMUM_ITERATIONS, MINIMUM_ITERATIONS, readEncryptedKind } from "@karatala/karatala-ts/encryption";

/** Makes the data key from its 32 bytes, in the same form as the shared encryption module: AES-256-GCM, not exportable. */
export function importDataKey(raw) {
  return globalThis.crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/**
 * Opens the key file with the password and also gives the 32 bytes of the data key, for the protected storage of the operating system.
 * The shared module gives only a key that cannot be exported, so "remember on this device" reads the password part of the key file here, from the byte layout of format version 1 in the module README.
 * Use it only when the bytes go to the protected storage, and set them to zero after that. Every other unlock uses `openWithPassword` of the module.
 */
export async function openKeyFileForDevice(envelope, password) {
  if (envelope.length !== KEY_ENVELOPE_LENGTH || readEncryptedKind(envelope) !== "key-envelope") throw new EncryptionError("key-file-format", "This is not a key file.");
  if (envelope[4] !== 1 || envelope[5] !== 1) throw new EncryptionError("unsupported-format", "The key file has a newer format.");
  const iterations = new DataView(envelope.buffer, envelope.byteOffset, envelope.length).getUint32(6);
  if (iterations < MINIMUM_ITERATIONS || iterations > MAXIMUM_ITERATIONS) throw new EncryptionError("key-file-format", "The key file is damaged.");
  const text = password.normalize("NFKC");
  if (!text) throw new EncryptionError("empty-password", "The password is empty.");
  const subtle = globalThis.crypto.subtle;
  const material = await subtle.importKey("raw", new TextEncoder().encode(text), "PBKDF2", false, ["deriveKey"]);
  const passwordKey = await subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: envelope.slice(10, 26), iterations }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  let raw;
  try { raw = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: envelope.slice(26, 38), additionalData: envelope.slice(0, 26), tagLength: 128 }, passwordKey, envelope.slice(38, 86))); }
  catch { throw new EncryptionError("wrong-password", "The password is wrong, or the key file is damaged."); }
  return { raw, dataKey: await importDataKey(raw) };
}

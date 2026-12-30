import { decryptBytes, encryptBytes, importDataKey, KEY_ENVELOPE_LENGTH, readEncryptedKind } from "@karatala/karatala-ts/encryption";
import { ContentHash } from "./data/content-identity";
import { byteText } from "./data/db/bytes";
import type { DeviceSecretStore } from "./device-secret";

type Bytes = Uint8Array<ArrayBuffer>;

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

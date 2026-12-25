/**
 * The protocol between the interface and the desktop host for a library that an earlier version encrypted. The host needs its password one time, to move it to `shravanam.db`.
 * `open`: nothing to ask. `locked`: the password is needed.
 * `key-damaged` and `key-missing`: the key file library.key cannot be used. `data-damaged`: the key is correct, but the file `damagedFile` does not decrypt.
 * In the last three states the host does not open the library and never replaces a file.
 */
export type LibraryEncryptionStatus = "open" | "locked" | "key-damaged" | "key-missing" | "data-damaged";

export interface LibraryEncryptionState {
  status: LibraryEncryptionStatus;
  /** The file that does not decrypt, for example "library.json". */
  damagedFile: string | null;
  /** The folder of the old library, for messages that tell the person what to restore. */
  folder: string;
}

export type LibraryEncryptionRequest = { type: "state" } | { type: "unlock"; password: string } | { type: "recover"; recoveryKey: string };

const fieldOf = { state: null, unlock: "password", recover: "recoveryKey" };
export function validLibraryEncryptionRequest(value: unknown): value is LibraryEncryptionRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const request = value as Record<string, unknown>;
  if (typeof request.type !== "string" || !Object.hasOwn(fieldOf, request.type)) return false;
  const field = fieldOf[request.type as LibraryEncryptionRequest["type"]], item = field && request[field];
  return Object.keys(request).length === (field ? 2 : 1) && (!field || typeof item === "string" && item.length <= 1024);
}

/** Host messages have the form "English / Русский". */
export function encryptionMessage(message: string, russian: boolean): string {
  const parts = message.split(" / ");
  return parts.length === 2 ? parts[russian ? 1 : 0] : message;
}

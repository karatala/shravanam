/**
 * The protocol between the interface and the desktop host for the encryption of the library.
 * `off`: the library is plain. `locked`: the password is needed. `unlocked`: the key is in host memory.
 * `key-damaged` and `key-missing`: the key file library.key cannot be used. `data-damaged`: the key is correct, but the file `damagedFile` does not decrypt.
 * In the last three states the host does not open the library and never replaces a file.
 */
export type LibraryEncryptionStatus = "off" | "locked" | "unlocked" | "key-damaged" | "key-missing" | "data-damaged";

export interface LibraryEncryptionState {
  status: LibraryEncryptionStatus;
  /** A new installation has not selected yet between an encrypted and a plain library. */
  offer: boolean;
  /** The setting "remember on this device". */
  remember: boolean;
  /** This computer has a protected storage for the key. When false, the password is asked at each start. */
  rememberSupported: boolean;
  /** The key is in the protected storage of this device now, so the next start does not ask for the password. */
  remembered: boolean;
  /** A pass over the library files did not finish (for example the disk is full). The files stay readable and the next start continues it. */
  incomplete: boolean;
  /** The file that does not decrypt, for example "library.json". */
  damagedFile: string | null;
  /** The folder of the key file and the library files, for messages that tell the person what to restore. */
  folder: string;
}

export type LibraryEncryptionRequest =
  | { type: "state" }
  | { type: "decline" }
  | { type: "enable"; password: string; remember: boolean }
  | { type: "unlock"; password: string }
  | { type: "disable"; password: string }
  | { type: "change-password"; current: string; next: string }
  | { type: "reset-password"; recoveryKey: string; password: string }
  | { type: "remember"; value: boolean; password?: string };

/** The forms of the encryption window: the first-start choice, turning on in Settings, the password at start, a new password with the recovery key, turning off, a password change and saving the key on the device. */
export type EncryptionDialogMode = "offer" | "enable" | "unlock" | "recover" | "disable" | "change" | "remember";

export type LibraryEncryptionReply =LibraryEncryptionState & { recoveryKey?: string };

const fieldsOf: Record<LibraryEncryptionRequest["type"], string[]> = {
  state: [], decline: [], enable: ["password", "remember"], unlock: ["password"], disable: ["password"],
  "change-password": ["current", "next"], "reset-password": ["recoveryKey", "password"], remember: ["value", "password"],
};
const booleans = ["remember", "value"];

export function validLibraryEncryptionRequest(value: unknown): value is LibraryEncryptionRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const request = value as Record<string, unknown>;
  const fields = typeof request.type === "string" && Object.hasOwn(fieldsOf, request.type) ? fieldsOf[request.type as LibraryEncryptionRequest["type"]] : null;
  if (!fields || Object.keys(request).some(key => key !== "type" && !fields.includes(key))) return false;
  return fields.every(field => {
    const item = request[field];
    if (booleans.includes(field)) return typeof item === "boolean";
    if (request.type === "remember" && field === "password" && item === undefined) return true;
    return typeof item === "string" && item.length <= 1024;
  });
}

/** Host messages have the form "English / Русский". */
export function encryptionMessage(message: string, russian: boolean): string {
  const parts = message.split(" / ");
  return parts.length === 2 ? parts[russian ? 1 : 0] : message;
}

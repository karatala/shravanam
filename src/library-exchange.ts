/**
 * The protocol between the interface and the desktop host for the exchange with other devices through the shared folder.
 * `off`: no folder. `unavailable`: the folder cannot be read. `signed-out`: the WebDAV server needs its password. `open`: the exchange works.
 */
export type ExchangeStatus = "off" | "unavailable" | "signed-out" | "open";
/**
 * The key of the encrypted libraries in the folder. `new`: no password yet. `locked`: the password is needed. `open`: the key is here.
 * `waiting`: the folder has encrypted libraries, but not their key file yet. `key-damaged`: the key file cannot be used.
 */
export type ExchangeKeyStatus = "new" | "locked" | "waiting" | "key-damaged" | "open";

/** Copies of audio and video in the folder. */
export interface MediaCopies {
  /** Each local file is copied to the folder after an exchange. */
  auto: boolean;
  /** `convert`: an encrypted copy of an earlier version becomes a usual file. */
  job: { direction: "copy" | "restore" | "convert"; title: string; bytes: number; total: number } | null;
  /** `here`: this device has a file of the recording already. `locked`: an encrypted copy of an earlier version that needs the password. */
  copies: { name: string; mediaId: string; title: string; size: number; here: boolean; locked: boolean }[];
  /** Recordings with a file on this device and without a copy. */
  available: { mediaId: string; title: string; size: number }[];
  problem: string;
}

export interface ExchangeState {
  status: ExchangeStatus;
  running: boolean;
  device: string;
  /** Minutes between automatic exchanges. 0: only by the button. */
  minutes: number;
  /** The end of the last complete exchange. */
  finishedAt: number | null;
  /** Changes of other devices wait until playback stops. */
  waitingForPause: boolean;
  /** The exchange of this device is on pause (`Sync.Hold`), for example after the library was replaced from a file only on this device. The command `resume` ends it. */
  held: boolean;
  /** Grows when the exchange changes the library, so the interface reads it again. */
  merged: number;
  /** Texts in the form "English / Русский". */
  problems: string[];
  /** The library of this device goes to the folder encrypted. Each device has its own choice. */
  encrypt: boolean;
  key: ExchangeKeyStatus;
  /** Encrypted files that this device cannot read without the password: libraries of these devices, and the number of other files. */
  locked: { devices: string[]; files: number };
  remember: boolean;
  rememberSupported: boolean;
  remembered: boolean;
  media: MediaCopies;
}
export type ExchangeReply = ExchangeState & { /** Only after a new password is set, one time. */ recoveryKey?: string };

export type ExchangeCommand =
  | { type: "state" | "sync" | "media" | "cancel-media" | "resume" }
  | { type: "media-mode"; auto: boolean }
  | { type: "encrypt"; value: boolean }
  | { type: "copy-media"; mediaId: string }
  | { type: "restore-media" | "remove-media"; name: string }
  | { type: "settings"; device: string; minutes: number }
  | { type: "webdav"; url: string; user: string; password: string; remember: boolean }
  | { type: "set-password" | "unlock"; password: string; remember: boolean }
  | { type: "change-password"; current: string; next: string }
  | { type: "reset-password"; recoveryKey: string; password: string }
  | { type: "remember"; value: boolean; password: string };

const fields: Record<ExchangeCommand["type"], string[]> = { state: [], sync: [], media: [], "cancel-media": [], resume: [], "media-mode": ["auto"], encrypt: ["value"], "copy-media": ["mediaId"], "restore-media": ["name"], "remove-media": ["name"], settings: ["device", "minutes"], webdav: ["password", "remember", "url", "user"], "set-password": ["password", "remember"], unlock: ["password", "remember"], "change-password": ["current", "next"], "reset-password": ["password", "recoveryKey"], remember: ["password", "value"] };
export function validExchangeCommand(value: unknown): value is ExchangeCommand {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const command = value as Record<string, unknown>, names = typeof command.type === "string" && Object.hasOwn(fields, command.type) ? fields[command.type as ExchangeCommand["type"]] : null;
  if (!names || Object.keys(command).filter(name => name !== "type").sort().join() !== names.join()) return false;
  return names.every(name => name === "minutes" ? Number.isInteger(command[name]) && Number(command[name]) >= 0 && Number(command[name]) <= 10080 : ["remember", "value", "auto"].includes(name) ? typeof command[name] === "boolean" : typeof command[name] === "string" && command[name].length <= 1024);
}

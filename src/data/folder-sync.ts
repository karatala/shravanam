import { validExchangeCommand, type ExchangeCommand } from "../library-exchange";

export type LibraryFacts = { recordings: number; /** 0: unknown. */ changed: number };
/** Earlier libraries in a folder and the library of this phone. Only the person chooses between them. */
export type EarlierLibrary = { here: LibraryFacts; there: (LibraryFacts & { folder: string; /** False: another device, or this one with another signature of the application. */ own: boolean; readable: boolean })[]; /** After the answer the folder is used for the exchange. False: it is only read. */ exchange: boolean };
export type DataFolderState = { /** The chosen folder has an earlier library, so nothing changed until the answer. */ earlier?: EarlierLibrary; supported: boolean; configured: boolean; label: string | null; prompted: boolean; available: boolean; /** The WebDAV server that this device exchanges with. An empty address: none. */ webdav?: { url: string; user: string; rememberSupported: boolean } };
export type FolderRequest = { type: "exchange"; command: ExchangeCommand } | { type: "state" | "choose" | "dismiss" | "disconnect" | "profile" | "open-profile" | "not-moved" };
export function validFolderRequest(value: unknown): value is FolderRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const request = value as FolderRequest;
  const keys = Object.keys(request).sort().join(",");
  if (request.type === "exchange") return keys === "command,type" && validExchangeCommand(request.command);
  return keys === "type" && ["state", "choose", "dismiss", "disconnect", "profile", "open-profile", "not-moved"].includes(request.type);
}

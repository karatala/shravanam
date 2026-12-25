import { validExchangeCommand, type ExchangeCommand } from "../library-exchange";

export type DataFolderState = { supported: boolean; configured: boolean; label: string | null; prompted: boolean; available: boolean; /** The WebDAV server that this device exchanges with. An empty address: none. */ webdav?: { url: string; user: string; rememberSupported: boolean } };
export type FolderRequest = { type: "exchange"; command: ExchangeCommand } | { type: "state" | "choose" | "dismiss" | "disconnect" | "profile" | "open-profile" | "not-moved" };
export function validFolderRequest(value: unknown): value is FolderRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const request = value as FolderRequest;
  const keys = Object.keys(request).sort().join(",");
  if (request.type === "exchange") return keys === "command,type" && validExchangeCommand(request.command);
  return keys === "type" && ["state", "choose", "dismiss", "disconnect", "profile", "open-profile", "not-moved"].includes(request.type);
}

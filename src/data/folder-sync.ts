import {validMediaFolderCommand,type MediaFolderCommand} from "./media-folder";
import { validExchangeCommand, type ExchangeCommand } from "../library-exchange";
import { decodeArchive, encodeArchive, hashText, mergeLibraries } from "./archive";
import { canonical, DataError, MAX_BYTES, type Library } from "./model";

export type DataFolderState = { supported: boolean; configured: boolean; label: string | null; prompted: boolean; available: boolean; /** This device exchanges database snapshots, not JSON archives. library-exchange.ts has the protocol. */ database?: boolean; /** The WebDAV server that this device exchanges with. An empty address: none. */ webdav?: { url: string; user: string; rememberSupported: boolean } };
export type FolderFile = { name: string; size: number };
export type FolderRequest = { type: "exchange"; command: ExchangeCommand } | {type:"media";command:MediaFolderCommand}| { type: "state" | "choose" | "dismiss" | "disconnect" | "list" | "profile" | "open-profile" } | { type: "read"; name: string } | { type: "write"; name: string; text: string } | {type:"remove";deviceId:string;names:string[]};
export type FolderBridge = { state(): Promise<DataFolderState>; choose(): Promise<DataFolderState>; dismissSetup(): Promise<DataFolderState>; disconnect(): Promise<DataFolderState>; list(): Promise<{ files: FolderFile[] }>; read(input: { name: string }): Promise<{ text: string }>; write(input: { name: string; text: string }): Promise<unknown>; remove(input:{deviceId:string;names:string[]}):Promise<unknown> };
export const folderFilePattern = /^([db][a-f0-9]{32})-([1-9][0-9]{0,15})\.json$/;
export function validFolderName(value: unknown): value is string { return typeof value === "string" && folderFilePattern.test(value) && Number.isSafeInteger(Number(folderFilePattern.exec(value)![2])); }
export function validFolderRequest(value: unknown): value is FolderRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const request = value as FolderRequest;
  const keys = Object.keys(request).sort().join(",");
  if (request.type === "exchange") return keys === "command,type" && validExchangeCommand(request.command);
  if(request.type === "media") return keys === "command,type" && validMediaFolderCommand(request.command);
  if (request.type === "remove") return keys === "deviceId,names,type" && /^[db][a-f0-9]{32}$/.test(request.deviceId) && Array.isArray(request.names) && request.names.length > 0 && request.names.length <= 500 && new Set(request.names).size === request.names.length && request.names.every(name => validFolderName(name) && name.startsWith(request.deviceId + "-"));
  if (request.type === "read") return keys === "name,type" && validFolderName(request.name);
  if (request.type === "write") return keys === "name,text,type" && validFolderName(request.name) && typeof request.text === "string" && new TextEncoder().encode(request.text).length <= MAX_BYTES;
  return keys === "type" && ["state", "choose", "dismiss", "disconnect", "list", "profile", "open-profile"].includes(request.type);
}
export function latestFolderFiles(files: FolderFile[]) {
  if (!Array.isArray(files) || files.length > 16384) throw new DataError("size");
  const latest = new Map<string, { file: FolderFile; sequence: number }>();
  for (const file of files) {
    if (!validFolderName(file.name)) continue;
    const match = folderFilePattern.exec(file.name)!;
    const sequence = Number(match[2]);
    if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > MAX_BYTES) throw new DataError("size");
    if (sequence > (latest.get(match[1])?.sequence ?? 0)) latest.set(match[1], { file, sequence });
  }
  if (latest.size > 128) throw new DataError("size");
  return latest;
}

// The folder synchronizer moves complete, immutable publications. A cloud client
// can deliver them in any order; record revisions, not file dates, decide ancestry.
export async function inspectFolder(bridge: FolderBridge, local: Library) {
  const files = (await bridge.list()).files;
  const latest = latestFolderFiles(files);
  let incoming: Library = { schemaVersion: 1, records: [] };
  const versions: string[] = [];
  let incomplete = 0;
  for (const [device, entry] of [...latest].sort(([first], [second]) => first.localeCompare(second))) {
    const candidates = files.filter(file => folderFilePattern.exec(file.name)?.[1] === device).sort((first, second) => Number(folderFilePattern.exec(second.name)![2]) - Number(folderFilePattern.exec(first.name)![2])).slice(0, 10);
    let found = false;
    for (const candidate of candidates) {
      try {
        const archive = await decodeArchive((await bridge.read({ name: candidate.name })).text);
        versions.push(`${candidate.name}:${archive.sha256}`);
        incoming = mergeLibraries(incoming, archive.payload).library;
        found = true;
        break;
      } catch (error) {
        if (!(error instanceof DataError)) throw error;
        versions.push(`${candidate.name}:incomplete:${candidate.size}`);
        incomplete++;
      }
    }
    if (!found) versions.push(`${device}:waiting`);
  }
  const merged = mergeLibraries(local, incoming);
  return { incoming, ...merged, incomplete, devices: latest.size, token: await hashText(canonical({ local, versions })), latest };
}

export async function publishFolder(bridge: Pick<FolderBridge, "list" | "read" | "write">, deviceId: string, archiveText: string) {
  if (!/^[db][a-f0-9]{32}$/.test(deviceId)) throw new DataError("identity");
  const archive = await decodeArchive(archiveText);
  const latest = latestFolderFiles((await bridge.list()).files).get(deviceId);
  if (latest) {
    const previousText = (await bridge.read({ name: latest.file.name })).text;
    try {
      const previous = await decodeArchive(previousText);
      if (canonical(previous.payload) === canonical(archive.payload)) return { written: false, name: latest.file.name };
    } catch (error) { if (!(error instanceof DataError)) throw error; /* Publish a new checked copy after a failed own write; keep the damaged copy. */ }
  }
  const sequence = (latest?.sequence ?? 0) + 1;
  if (!Number.isSafeInteger(sequence)) throw new DataError("size");
  const name = `${deviceId}-${sequence}.json`;
  await bridge.write({ name, text: archiveText });
  const stored = await decodeArchive((await bridge.read({ name })).text);
  if (stored.sha256 !== archive.sha256) throw new DataError("integrity");
  return { written: true, name };
}

export async function applyFolder(bridge: FolderBridge, local: Library, expected: string, preferIncoming = false) {
  const preview = await inspectFolder(bridge, local);
  if (preview.token !== expected) throw new DataError("changed");
  return encodeArchive(mergeLibraries(local, preview.incoming, preferIncoming).library);
}

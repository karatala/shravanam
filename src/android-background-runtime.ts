import { backgroundRequest, type BackgroundRequest } from "./data/android-background";
import { utf8Bytes } from "./data/utf8";
import { expiredCache, keptLongEnough, type CachedFile } from "./storage-policy";

export type BackgroundHost = (operation: "sha256" | "url", value: string) => string;
export function prepareRuntime(host: BackgroundHost) {
  const target = globalThis as any;
  if (!target.structuredClone) target.structuredClone = (value: unknown) => JSON.parse(JSON.stringify(value));
  if (!Object.hasOwn) Object.hasOwn = (value: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(value, key);
  if (!Object.entries) Object.entries = (value: {}) => Object.keys(value).map(key => [key, (value as any)[key]] as [string, any]);
  if (!Object.values) Object.values = (value: {}) => Object.keys(value).map(key => (value as any)[key]);
  if (!Array.prototype.at) Array.prototype.at = function(index: number) { const position = Math.trunc(Number(index)) || 0; return this[position < 0 ? this.length + position : position]; };
  if (!Array.prototype.flatMap) Array.prototype.flatMap = function(callback: (value: any, index: number, array: any[]) => any) { return this.reduce((result: any[], value: any, index: number, array: any[]) => result.concat(callback(value, index, array)), []); };
  if (!target.TextEncoder) target.TextEncoder = class { encode(value: string) { return utf8Bytes(value); } };
  if (!target.URL) target.URL = class { constructor(value: string) { Object.assign(this, JSON.parse(host("url", value))); } };
  if (!target.atob) target.atob = (value: string) => {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"; let bits = 0, count = 0, output = "";
    for (const char of value) { if (char === "=") break; const digit = alphabet.indexOf(char); if (digit < 0) throw new Error("Invalid base64"); bits = bits * 64 + digit; count += 6; if (count >= 8) { count -= 8; output += String.fromCharCode(bits >>> count & 255); bits &= (1 << count) - 1; } }
    return output;
  };
}

export function runBackground(raw: string, host: BackgroundHost): string {
  prepareRuntime(host);
  const hash = (text: string) => { const result = String(host("sha256", text)); if (!/^[a-f0-9]{64}$/.test(result)) throw new Error("Cannot verify library data"); return result; };
  return JSON.stringify(backgroundRequest(JSON.parse(raw) as BackgroundRequest, hash));
}
type StorageRequest = { cache: CachedFile[]; trash: { id: string; trashedAt: number }[]; keepDays: number; limitBytes: number; trashDays: number; now: number };
/** The positions of the cached files and the IDs of the files in Trash that Android deletes now. */
export function runExpiredStorage(raw: string): string {
  const { cache, trash, trashDays, ...limits } = JSON.parse(raw) as StorageRequest;
  return JSON.stringify({ cache: expiredCache(cache, limits).map(file => cache.indexOf(file)), trash: trash.filter(file => keptLongEnough(file.trashedAt, trashDays, limits.now)).map(file => file.id) });
}
Object.assign(globalThis as any, { shravanamBackground: runBackground, shravanamPrepareRuntime: prepareRuntime, shravanamExpiredStorage: runExpiredStorage });

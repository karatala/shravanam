import { backgroundRequest, type BackgroundRequest } from "./data/android-background";
import { utf8Bytes } from "./data/utf8";
import { expiredCache, keptLongEnough, type CachedFile } from "./storage-policy";

/** The query of an address, as in a browser. Only the functions that the shared rules use are here. */
class QueryValues {
  constructor(private pairs: string[]) {}
  private static text(value: string) { const plain = value.replace(/\+/g, " "); try { return decodeURIComponent(plain); } catch { return plain; } }
  private static named(pair: string, name: string) { return QueryValues.text(pair.split("=")[0]) === name; }
  get(name: string): string | null { const pair = this.pairs.find(item => QueryValues.named(item, name)); return pair === undefined ? null : QueryValues.text(pair.slice(pair.split("=")[0].length + 1)); }
  has(name: string) { return this.get(name) !== null; }
  delete(name: string) { this.pairs = this.pairs.filter(item => !QueryValues.named(item, name)); }
  toString() { return this.pairs.join("&"); }
}
type AddressParts = Record<"protocol" | "username" | "password" | "hostname" | "port" | "pathname" | "search" | "hash", string>;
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
  if (!target.URL) target.URL = class {
    searchParams: QueryValues;
    constructor(value: string) { const { search, ...parts } = JSON.parse(host("url", value)) as AddressParts; Object.assign(this, parts); this.searchParams = new QueryValues((search ?? "").slice(1).split("&").filter(Boolean)); }
    get search() { const query = this.searchParams.toString(); return query && `?${query}`; }
    get href() { const parts = this as unknown as AddressParts, login = parts.username || parts.password ? `${parts.username}${parts.password && `:${parts.password}`}@` : ""; return `${parts.protocol}//${login}${parts.hostname}${parts.port && `:${parts.port}`}${parts.pathname}${this.search}${parts.hash}`; }
  };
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

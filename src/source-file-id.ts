import { browserDownloadUrl } from "./download-choice";

// Rules match a hostname exactly and read either a query parameter or a path segment.
export type SourceIdRule = { host: string; prefix: string; query?: string; segment?: number };

export function validSourceIdRules(value: unknown): value is SourceIdRule[] {
  if (!Array.isArray(value) || value.length > 32) return false;
  const prefixes = new Set(["yt"]);
  for (const rule of value) {
    if (!rule || typeof rule !== "object" || Object.keys(rule).length !== 3 ||
        typeof rule.host !== "string" || !/^[a-z0-9.-]{3,100}$/.test(rule.host) ||
        typeof rule.prefix !== "string" || !/^[a-z][a-z0-9]{0,15}$/.test(rule.prefix) || prefixes.has(rule.prefix)) return false;
    if (rule.query !== undefined ? typeof rule.query !== "string" || !/^[\w-]{1,48}$/.test(rule.query) || rule.segment !== undefined
        : !Number.isInteger(rule.segment) || rule.segment < 0 || rule.segment > 15) return false;
    prefixes.add(rule.prefix);
  }
  return true;
}

export function sourceFileId(address: string, rules: readonly SourceIdRule[] = []) {
  const youtube = browserDownloadUrl(address);
  if (youtube) return "yt_" + new URL(youtube).searchParams.get("v");
  try {
    const url = new URL(address);
    if (url.protocol !== "https:" || url.username || url.password) return undefined;
    for (const rule of rules) {
      if (rule.host !== url.hostname) continue;
      const id = rule.query ? url.searchParams.get(rule.query) : url.pathname.split("/").filter(Boolean)[rule.segment!];
      if (id && /^[A-Za-z0-9_-]{1,80}$/.test(id)) return rule.prefix + "_" + id;
    }
  } catch { /* An unknown address has no filename identity. */ }
}

export function filenameSourceId(filename: string) {
  return /^([a-z][a-z0-9]{0,15}_[A-Za-z0-9_-]{1,80})(?=\s+-\s+|\.[A-Za-z0-9]{1,8}$|$)/.exec(filename)?.[1];
}

const idRulesKey = "shravanam-source-id-rules";
export function readSourceIdRules(storage: Pick<Storage, "getItem">) {
  try { const rules: unknown = JSON.parse(storage.getItem(idRulesKey) ?? "[]"); if (validSourceIdRules(rules)) return rules; } catch { /* Ignore invalid preferences. */ }
  return [];
}
export function saveSourceIdRules(storage: Pick<Storage, "setItem">, rules: SourceIdRule[]) {
  if (!validSourceIdRules(rules)) throw new Error("Invalid filename ID rules");
  storage.setItem(idRulesKey, JSON.stringify(rules));
}

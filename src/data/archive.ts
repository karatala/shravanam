import { mergeCausal } from "./causal";
import { canonical, DataError, MAX_ARCHIVE_BYTES, recordKinds, validateLibrary, type Library } from "./model";
import { utf8Length } from "./utf8";

/** `skipped`: records and removal marks of kinds that a newer version made. Reading leaves them out and counts them; they are not a part of the written form. */
export type Archive = { format: "shravanam-library"; version: 1; createdAt: number; mediaIncluded: false; payload: Library; sha256: string; skipped?: number };
export async function hashText(text: string) {
  if (!globalThis.crypto?.subtle && typeof window !== "undefined") {
    const { Capacitor } = await import("@capacitor/core");
    if (Capacitor.getPlatform() !== "android") throw new Error("Open Shravanam over HTTPS or localhost to verify library archives. / Откройте Shravanam через HTTPS или localhost для проверки архива.");
    const { androidData } = await import("../android-data");
    return (await androidData.sha256({ text })).hash;
  }
  const result = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(result), value => value.toString(16).padStart(2, "0")).join("");
}
const archiveBody = (library: Library, now: number) => ({ format: "shravanam-library" as const, version: 1 as const, createdAt: now, mediaIncluded: false as const, payload: validateLibrary(library) });
function archiveText(body: ReturnType<typeof archiveBody>, hash: string) {
  const result = JSON.stringify({ ...body, sha256: hash });
  if (utf8Length(result) > MAX_ARCHIVE_BYTES) throw new DataError("size");
  return result;
}
export async function encodeArchive(library: Library): Promise<string> { const body = archiveBody(library, Date.now()); return archiveText(body, await hashText(canonical(body))); }
export function encodeArchiveSync(library: Library, hash: (text: string) => string, now = Date.now()): string { const body = archiveBody(library, now); return archiveText(body, hash(canonical(body))); }
function archiveFrom(source: string): Archive {
  if (utf8Length(source) > MAX_ARCHIVE_BYTES) throw new DataError("size");
  let archive: Archive;
  try { archive = JSON.parse(source); } catch { throw new DataError("format"); }
  if (!archive || typeof archive !== "object" || Object.keys(archive).sort().join(",") !== "createdAt,format,mediaIncluded,payload,sha256,version" || archive.format !== "shravanam-library" || archive.mediaIncluded !== false) throw new DataError("format");
  if (archive.version !== 1) throw new DataError("version");
  if (!Number.isSafeInteger(archive.createdAt) || archive.createdAt < 0 || archive.createdAt > 8640000000000000 || typeof archive.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(archive.sha256)) throw new DataError("format");
  return archive;
}
/** Leaves out the records and removal marks of kinds that this version does not know, so a file of a newer version still opens; then checks the rest as usual. */
function knownPayload(archive: Archive): Archive {
  const payload = archive.payload as unknown as { records?: unknown; tombstones?: unknown };
  if (!payload || typeof payload !== "object") throw new DataError("format");
  const known = (item: unknown) => !item || typeof item !== "object" || recordKinds.includes((item as { kind?: unknown }).kind as never);
  let skipped = 0;
  const keep = (list: unknown) => { if (!Array.isArray(list)) return list; const kept = list.filter(known); skipped += list.length - kept.length; return kept; };
  const library = validateLibrary({ ...payload, records: keep(payload.records), ...(payload.tombstones === undefined ? {} : { tombstones: keep(payload.tombstones) }) });
  return skipped ? { ...archive, payload: library, skipped } : { ...archive, payload: library };
}
function checkedArchive(archive: Archive, hash: string): Archive { if (hash !== archive.sha256) throw new DataError("integrity"); return knownPayload(archive); }
function archiveHashBody(archive: Archive) { const { sha256, ...body } = archive; return canonical(body); }
export async function decodeArchive(source: string): Promise<Archive> { const archive = archiveFrom(source); return checkedArchive(archive, await hashText(archiveHashBody(archive))); }
export function decodeArchiveSync(source: string, hash: (text: string) => string): Archive { const archive = archiveFrom(source); return checkedArchive(archive, hash(archiveHashBody(archive))); }
export function mergeLibraries(local: Library, incoming: Library, preferIncoming = false) {
  validateLibrary(local); validateLibrary(incoming);
  const current = new Map(local.records.map(record => [record.id, record.kind]));
  const known = new Set(local.records.map(canonical));
  const conflicts = new Set<string>();
  const added = new Set<string>();
  let duplicates = 0;
  for (const record of incoming.records) {
    if (current.has(record.id) && current.get(record.id) !== record.kind) throw new DataError("identity");
    if (known.has(canonical(record))) duplicates++;
    else if (current.has(record.id)) conflicts.add(record.id);
    else added.add(record.id);
  }
  const merged = mergeCausal(local, incoming, preferIncoming);
  const library = merged.library;
  return { library, added: added.size, conflicts: merged.conflicts, duplicates, changed: canonical(library) !== canonical(local) };
}

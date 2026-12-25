import type { BrowserRecent } from "./browser-store";
import { DataError, defaultSettings, validFile, validSettings, validateLibrary, type FileIdentity, type Library, type LibraryRecord, type Tombstone } from "./model";

/** `bindings` and `tapeRates` use the text of the file identity as their key. `skipped` counts old parts that cannot be read. The records of `library` are not checked: the conversion leaves out and counts the ones that break a rule. */
export type EarlierLibrary = { deviceId: string; library: Library; previous: { createdAt: number; library: Library } | null; bindings: { file: string; mediaId: string; progressId: string }[]; tapeRates: Record<string, number>; recent: BrowserRecent[]; skipped: number };
export const fileText = (file: FileIdentity) => JSON.stringify([file.name, file.size, file.lastModified]);
export const newDeviceId = () => "d" + Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");

/** Opens the IndexedDB library of earlier versions. Null: this browser does not have it, and it is not created. */
function openEarlier(): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("shravanam-library");
    let absent = false;
    request.onupgradeneeded = () => { absent = true; request.transaction!.abort(); };
    request.onblocked = () => reject(new DataError("storage"));
    request.onerror = () => { if (absent) resolve(null); else reject(request.error); };
    request.onsuccess = () => resolve(request.result);
  });
}
/** The positions and settings that the first browser version kept in localStorage. */
function readLegacy(): EarlierLibrary {
  const records: LibraryRecord[] = [], bindings: EarlierLibrary["bindings"] = [], now = Date.now();
  let settings = { ...defaultSettings }, skipped = 0;
  const savedSettings = localStorage.getItem("shravanam.playback.settings");
  if (savedSettings !== null) {
    try { const value = JSON.parse(savedSettings); if (!validSettings(value)) throw new Error(); settings = value; }
    catch { skipped++; }
  }
  records.push({ id: "playback-settings", kind: "settings", updatedAt: now, value: settings });
  for (let idx = 0; idx < localStorage.length; idx++) {
    const key = localStorage.key(idx);
    if (!key?.startsWith("shravanam.position.")) continue;
    try {
      const tuple = JSON.parse(key.slice("shravanam.position.".length));
      if (!Array.isArray(tuple) || tuple.length !== 3) throw new Error();
      const file = { name: tuple[0], size: tuple[1], lastModified: tuple[2] }, raw = localStorage.getItem(key), position = Number(raw);
      if (!validFile(file) || raw === null || raw.trim() === "" || !Number.isFinite(position) || position < 0 || position > Number.MAX_SAFE_INTEGER) throw new Error();
      const mediaId = `old-m${idx}`, progressId = `old-p${idx}`;
      records.push({ id: mediaId, kind: "media", updatedAt: now, value: { title: file.name, mediaType: /\.(mp4|m4v|webm|mkv|mov)$/i.test(file.name) ? "video" : "audio", file, sourceId: null } }, { id: progressId, kind: "progress", updatedAt: now, value: { mediaId, position, duration: 0, completed: false } });
      bindings.push({ file: fileText(file), mediaId, progressId });
    } catch { skipped++; }
  }
  return { deviceId: newDeviceId(), library: validateLibrary({ schemaVersion: 1, records }), previous: null, bindings, tapeRates: {}, recent: [], skipped };
}

/** The library of earlier browser versions. It is only read: the old data stays as it is. */
export async function readEarlierLibrary(): Promise<EarlierLibrary> {
  const db = await openEarlier();
  if (!db) return readLegacy();
  try {
    const tx = db.transaction(["records", "meta", "bindings", "recovery"], "readonly");
    const read = <Value>(request: IDBRequest<Value>) => new Promise<Value>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const meta = tx.objectStore("meta"), saved = tx.objectStore("bindings");
    const [rows, metaKeys, metaValues, files, links, previous] = await Promise.all([read(tx.objectStore("records").getAll()) as Promise<{ record: LibraryRecord }[]>, read(meta.getAllKeys()), read(meta.getAll()), read(saved.getAllKeys()), read(saved.getAll()) as Promise<{ mediaId: string; progressId: string }[]>, read(tx.objectStore("recovery").get("previous")) as Promise<EarlierLibrary["previous"] | undefined>]);
    const facts = new Map(metaKeys.map((key, idx) => [String(key), metaValues[idx]])), identity = facts.get("identity") as { prefix: string; skippedLegacy: number } | undefined, tombstones = facts.get("tombstones") as Tombstone[] | undefined;
    if (!identity) return readLegacy();
    const library: Library = { schemaVersion: 1, records: rows.map(row => row.record), ...(tombstones?.length ? { tombstones } : {}) }, recent = facts.get("recent") as BrowserRecent[] | undefined;
    const rates = new Map([...facts].flatMap(([key, value]) => key.startsWith("tape-rate.") && typeof value === "number" ? [[key.slice("tape-rate.".length), value] as const] : []));
    const bindings = files.flatMap((file, idx) => typeof links[idx]?.mediaId === "string" ? [{ file: String(file), mediaId: links[idx].mediaId, progressId: links[idx].progressId }] : []);
    return {
      deviceId: /^b[a-f0-9]{32}$/.test(identity.prefix) ? `d${identity.prefix.slice(1)}` : newDeviceId(), library, previous: previous ?? null, bindings, recent: Array.isArray(recent) ? recent.filter(entry => validFile(entry?.file)) : [], skipped: (Number.isSafeInteger(identity.skippedLegacy) ? identity.skippedLegacy : 0) + files.length - bindings.length,
      tapeRates: Object.fromEntries(bindings.flatMap(({ file, mediaId }) => { const rate = rates.get(mediaId); return rate === undefined ? [] : [[file, rate]]; })),
    };
  } finally { db.close(); }
}

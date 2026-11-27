import { publicationChanges, conflictChoices } from "./causal";
import { canonical, DataError, MAX_BYTES, type Library, type LibraryRecord } from "./model";
import { decodeArchive, encodeArchive, hashText, mergeLibraries } from "./archive";

export type DavSettings = { url: string; username: string; lastSync: number | null };
type Preview = { added: number; conflicts: number; autoConflicts: number; duplicates: number; incoming: Library; progress: Map<string, LibraryRecord>; published: Set<string>; base: string; ownName: string; ownEtag: string | null; devices: number; token: string };
type Store = { snapshot(): Library; deviceId(): string; importLibrary(incoming: Library, preferIncoming: boolean, exact?: boolean): Promise<unknown>; pendingChanges?(): number; acknowledge?(changes: string[]): Promise<unknown> };
export type DavTransport = (url: URL, options: RequestInit) => Promise<Response>;
const message = (english: string, russian: string) => new Error(`${english} / ${russian}`);
const failure = () => message("Cannot synchronize with WebDAV. Check the address, login, network, and folder permissions, then retry.", "Не удалось выполнить синхронизацию WebDAV. Проверьте адрес, логин, сеть и права на папку, затем повторите попытку.");
function destination(value: string) {
  let url;
  try { url = new URL(value); } catch { throw failure(); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw message("Use an HTTPS WebDAV folder address without a password or query, for example https://cloud.example.com/dav/books/.", "Укажите HTTPS-адрес папки WebDAV без пароля и параметров, например https://cloud.example.com/dav/books/.");
  url.pathname = url.pathname.replace(/\/*$/, "/") + "shravanam-v1/";
  return url;
}
async function boundedText(response: Response, maximum = MAX_BYTES) {
  if (Number(response.headers.get("content-length")) > maximum) throw failure();
  const reader = response.body?.getReader();
  if (!reader) return "";
  let content = "";
  const decoder = new TextDecoder();
  let size = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.length;
      if (size > maximum) throw failure();
      content += decoder.decode(result.value, { stream: true });
    }
  } finally { await reader.cancel().catch(() => {}); }
  return content + decoder.decode();
}
function filesFromListing(xml: string, base: URL) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || !/^\s*(?:<\?xml[^?]*\?>\s*)?<((?:[\w.-]+:)?multistatus)\b[^>]*(?:\/\s*>|>[\s\S]*<\/\1\s*>)\s*$/i.test(xml)) throw failure();
  const files = new Set<string>();
  for (const match of xml.matchAll(/<(?:[\w.-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?href\s*>/gi)) {
    const href = match[1].trim().replace(/&(?:amp|lt|gt|quot|apos);/g, entity => ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" } as Record<string, string>)[entity]);
    let url;
    try { url = new URL(href, base); } catch { throw failure(); }
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) continue;
    const name = url.pathname.slice(base.pathname.length);
    if (/^d[a-f0-9]{32}\.json$/.test(name) && !url.search && !url.hash) files.add(name);
  }
  if (files.size > 128) throw message("This folder has more than 128 devices. Use a separate WebDAV folder.", "В папке больше 128 устройств. Выберите отдельную папку WebDAV.");
  return [...files].sort();
}

// Only the file of the device that owns a progress record can establish a new position.
// Other devices can carry old copies of that same record after a rewind.
async function ownedProgress(owner: string, snapshot: Library, result: Map<string, LibraryRecord>) {
  const media = new Map<string, string>();
  const seen = new Set<string>();
  for (const record of snapshot.records) {
    if (record.kind !== "progress" || seen.has(record.id) || !/^p-[a-f0-9]{64}$/.test(record.id)) continue;
    seen.add(record.id);
    const mediaId = record.value.mediaId;
    const id = media.get(mediaId) ?? "p-" + await hashText(owner + ":" + mediaId);
    media.set(mediaId, id);
    if (record.id === id) result.set(id, record);
  }
}

async function automaticMerge(owner: string, local: Library, incoming: Library, remoteProgress: Map<string, LibraryRecord>, published: Set<string>) {
  const authoritative = new Map(remoteProgress);
  await ownedProgress(owner, local, authoritative);
  const active = new Map<string, LibraryRecord>(authoritative);
  const merged = mergeLibraries(local, incoming).library;
  const localVersions = new Set(local.records.map(canonical));
  const localIds = new Set(local.records.map(record => record.id));
  const conflicts = new Set<string>();
  for (const record of merged.records) {
    const chosen = active.get(record.id);
    if (!chosen) { active.set(record.id, record); continue; }
    if (authoritative.has(record.id) || canonical(chosen.value) === canonical(record.value)) continue;
    const version = canonical(record);
    // Already retained alternatives and our own last upload need no new decision.
    if (!localVersions.has(version) && !(localIds.has(record.id) && published.has(version))) conflicts.add(record.id);
  }
  const ordered: LibraryRecord[] = [];
  const emitted = new Set<string>();
  for (const record of merged.records) {
    const chosen = active.get(record.id)!;
    if (!emitted.has(record.id)) { ordered.push(chosen); emitted.add(record.id); }
    if (!authoritative.has(record.id) && canonical(record) !== canonical(chosen)) ordered.push(record);
  }
  const known = new Set([...local.records, ...(local.tombstones ?? [])].map(canonical));
  for (const id of new Set([...(merged.tombstones ?? []).map(marker => marker.id), ...local.records.map(record => record.id)])) {
    if (authoritative.has(id)) continue;
    const choices = conflictChoices(merged, id);
    if (choices.length > 1 && choices.some(choice => !known.has(canonical(choice)) && !published.has(canonical(choice)))) conflicts.add(id);
  }
  return { library: { ...merged, records: ordered }, conflicts: conflicts.size };
}

export function webDavSession(saved: DavSettings, persist: (value: DavSettings) => Promise<void>, library: Store, fetcher: DavTransport) {
  if (typeof saved.url !== "string" || typeof saved.username !== "string" || !(saved.lastSync === null || Number.isSafeInteger(saved.lastSync))) throw failure();
  if (saved.url) destination(saved.url);
  let password: string | null = null;
  let preview: Preview | null = null;
  let busy = false;
  const state = () => ({ ...saved, connected: password !== null, pendingChanges: library.pendingChanges?.() ?? 0, offline: typeof navigator !== "undefined" && !navigator.onLine, busy, preview: preview ? { added: preview.added, conflicts: preview.conflicts, autoConflicts: preview.autoConflicts, duplicates: preview.duplicates, devices: preview.devices, token: preview.token } : null });
  async function request(url: URL, options: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
    let response;
    try { response = await fetcher(url, { ...options, redirect: "error", signal: AbortSignal.timeout(30000), headers: { ...options.headers, Authorization: `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${saved.username}:${password}`)))}` } }); }
    catch { throw failure(); }
    if (response.status === 401 || response.status === 403) throw message("WebDAV denied access. Check the login, app password, and read/write permission for this folder.", "WebDAV не разрешил доступ. Проверьте логин, пароль приложения и права чтения и записи в эту папку.");
    return response;
  }
  return {
    state,
    async configure({ url, username, password: nextPassword }: { url: string; username: string; password: string }) {
      if (busy) throw message("Wait for WebDAV synchronization to finish, then change the connection.", "Дождитесь завершения синхронизации WebDAV, затем измените подключение.");
      destination(url);
      if (typeof username !== "string" || username.includes(":") || username.length > 1024 || typeof nextPassword !== "string" || nextPassword.length > 4096) throw failure();
      const next = { url, username, lastSync: saved.url === url && saved.username === username ? saved.lastSync : null };
      busy = true;
      try {
        await persist(next);
        saved = next;
        password = nextPassword;
        preview = null;
      } finally { busy = false; }
      return state();
    },
    disconnect() {
      if (busy) throw message("Wait for WebDAV synchronization to finish, then disconnect.", "Дождитесь завершения синхронизации WebDAV, затем отключитесь.");
      password = null;
      preview = null;
      return state();
    },
    async inspect() {
      if (busy || password === null) throw message("Enter the WebDAV password and connect before synchronization.", "Перед синхронизацией введите пароль WebDAV и подключитесь.");
      busy = true;
      preview = null;
      try {
        const base = destination(saved.url);
        const created = await request(base, { method: "MKCOL" });
        if (![201, 405].includes(created.status)) throw failure();
        const listing = await request(base, { method: "PROPFIND", headers: { Depth: "1", "Content-Type": "application/xml" }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>' });
        if (listing.status !== 207) throw failure();
        const names = filesFromListing(await boundedText(listing, 1024 * 1024), base);
        const local = library.snapshot();
        let incoming: Library = { schemaVersion: 1, records: [] };
        const progress = new Map<string, LibraryRecord>();
        let published = new Set<string>();
        let ownEtag: string | null = null;
        const ownName = `${library.deviceId()}.json`;
        for (const name of names) {
          const response = await request(new URL(name, base));
          if (!response.ok) throw failure();
          const archive = await decodeArchive(await boundedText(response));
          incoming = mergeLibraries(incoming, archive.payload).library;
          await ownedProgress(name.slice(0, -5), archive.payload, progress);
          if (name === ownName) {
            published = new Set(archive.payload.records.map(canonical));
            ownEtag = response.headers.get("etag");
            if (!ownEtag || ownEtag.length > 1024 || !/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(ownEtag)) throw message("This WebDAV server does not provide a strong file version. Use a server with ETag and conditional-write support.", "WebDAV-сервер не сообщает надёжную версию файла. Используйте сервер с поддержкой ETag и условной записи.");
          }
        }
        const automatic = await automaticMerge(library.deviceId(), local, incoming, progress, published);
        preview = { ...mergeLibraries(local, incoming), autoConflicts: automatic.conflicts, incoming, progress, published, base: base.href, ownName, ownEtag, devices: names.length, token: await hashText(canonical({ incoming, base: base.href, ownEtag, progress: [...progress.values()] })) };
      } finally { busy = false; }
      return state();
    },
    async apply(preferIncoming = false, onlyConflictFree = false) {
      if (busy || !preview || password === null) throw message("Preview WebDAV data before applying synchronization.", "Перед синхронизацией откройте предпросмотр данных WebDAV.");
      busy = true;
      try {
        const selected = preview;
        const current = library.snapshot();
        const merged = onlyConflictFree ? await automaticMerge(library.deviceId(), current, selected.incoming, selected.progress, selected.published) : mergeLibraries(current, selected.incoming, preferIncoming);
        if (onlyConflictFree && merged.conflicts) throw new DataError("changed");
        const response = await request(new URL(selected.ownName, selected.base), { method: "PUT", headers: { "Content-Type": "application/json", ...(selected.ownEtag ? { "If-Match": selected.ownEtag } : { "If-None-Match": "*" }) }, body: await encodeArchive(merged.library) });
        if (response.status === 412) { preview = null; throw message("WebDAV data changed during synchronization. Preview and synchronize again. Local data is unchanged.", "Данные WebDAV изменились во время синхронизации. Откройте предпросмотр и повторите синхронизацию. Локальные данные не изменены."); }
        if (!response.ok) throw failure();
        if (onlyConflictFree && canonical(library.snapshot()) !== canonical(current)) { preview = null; throw new DataError("changed"); }
        await library.importLibrary(onlyConflictFree ? merged.library : selected.incoming, preferIncoming, onlyConflictFree);
        await library.acknowledge?.(publicationChanges(merged.library));
        const next = { ...saved, lastSync: Date.now() };
        preview = null;
        await persist(next);
        saved = next;
      } finally { busy = false; }
      return state();
    },
  };
}

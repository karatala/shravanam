import type { ExchangeFolder, FileFact, PendingFile } from "./exchange-device";
import type { DeviceSecretStore } from "./device-secret";

/** The library folder on a WebDAV server, with the same files as a folder on the disk. `DavFolder.java` has the same rules on Android. */

export type DavLogin = { url: string; user: string; password: string };
export type DavFetch = (url: string, options: RequestInit) => Promise<Response>;
/** `signed-out`: the server needs the password. Null: the server or the folder is not available now. */
export type DavPlace = ExchangeFolder | "signed-out" | null;
export interface WebDavConnection {
  readonly rememberSupported: boolean;
  open(url: string, user: string): Promise<DavPlace>;
  /** Checks the login, creates the folder on the server when it is missing and gives the address in its final form. */
  connect(login: DavLogin, remember: boolean): Promise<string>;
  forget(): Promise<void>;
}

const addressExample = "https://cloud.example.com/remote.php/dav/files/anna/Shravanam/";
const problem = {
  address: (value: string) => `The WebDAV address "${value}" is not correct. Type the HTTPS address of the folder without a password in it, for example ${addressExample} / Адрес WebDAV «${value}» не подходит. Введите HTTPS-адрес папки без пароля внутри, например ${addressExample}`,
  login: (user: string) => `The server did not accept the user name "${user}" or the password. Check both. Many servers need a separate application password: create it in the security settings of your account there. / Сервер не принял имя «${user}» или пароль. Проверьте их. Многим серверам нужен отдельный пароль приложения: создайте его там в настройках безопасности вашего аккаунта.`,
  folder: (url: string) => `The server answers, but the folder ${url} cannot be used. Check the address in the WebDAV section of your server settings and create the parent folder, for example ${addressExample} / Сервер отвечает, но папку ${url} использовать нельзя. Сверьте адрес с разделом WebDAV в настройках сервера и создайте родительскую папку, например ${addressExample}`,
  server: (host: string) => `Cannot connect to the server ${host}. Check the internet connection and the address, then try again. / Не удалось подключиться к серверу ${host}. Проверьте интернет и адрес, затем повторите.`,
  certificate: (host: string) => `The server ${host} answers, but its security certificate is not trusted, so the password was not sent. Put a valid certificate for ${host} on the server, for example a free one from Let's Encrypt, then try again. / Сервер ${host} отвечает, но его сертификат безопасности не доверенный, поэтому пароль не отправлен. Установите на сервере действующий сертификат для ${host}, например бесплатный от Let's Encrypt, и повторите.`,
};
const requestLimit = 30_000, stallLimit = 120_000, listingLimit = 32 * 1024 * 1024;
class DavStatus extends Error { constructor(readonly status: number) { super(`The WebDAV server answered ${status}`); } }

/** The address of the folder with a slash at the end. */
export function davAddress(value: string) {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error(problem.address(value)); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error(problem.address(url.password ? url.host : value));
  url.pathname = url.pathname.replace(/\/*$/, "/");
  return url.href;
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const plain = (text: string) => text.trim().replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (_all, decimal, hexadecimal, name) => name ? entities[name.toLowerCase()] : String.fromCodePoint(decimal ? Number(decimal) : Number.parseInt(hexadecimal, 16)));
const tag = (xml: string, name: string) => { const found = new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}\\s*>`, "i").exec(xml); return found ? plain(found[1]) : ""; };
/** The files directly in `directory` from an answer to PROPFIND. The address of a file is never used for a request, only its name. */
export function davListing(xml: string, directory: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || !/<(?:[\w.-]+:)?multistatus[\s>/]/i.test(xml)) throw new Error("The server did not send a WebDAV list");
  const files = new Map<string, FileFact>(), parent = decodeURIComponent(new URL(directory).pathname);
  for (const [, response] of xml.matchAll(/<(?:[\w.-]+:)?response(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?response\s*>/gi)) {
    if (/<(?:[\w.-]+:)?collection[\s>/]/i.test(response)) continue;
    const path = decodeURIComponent(new URL(tag(response, "href"), directory).pathname), name = path.startsWith(parent) ? path.slice(parent.length) : "";
    if (!name || name.includes("/")) continue;
    const size = Number(tag(response, "getcontentlength")) || 0, time = Date.parse(tag(response, "getlastmodified")) || 0;
    // Some servers mark a new file as "weak" for a second. The value after the mark does not change.
    files.set(name, { fact: tag(response, "getetag").replace(/^W\//i, "") || `${size}:${time}`, size, time });
  }
  return files;
}

/** The files of the folder through requests to the server. */
export function webDavFolder({ url, user, password }: DavLogin, fetcher: DavFetch = fetch): ExchangeFolder & { check(create: boolean): Promise<void> } {
  const authorization = `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${password}`)))}`;
  const address = (path: string) => url + path.split("/").map(encodeURIComponent).join("/"), created = new Set<string>();
  const send = (target: string, method: string, options: RequestInit = {}, signal: AbortSignal = AbortSignal.timeout(requestLimit)) => fetcher(target, { method, ...options, headers: { ...options.headers, Authorization: authorization }, redirect: "error", signal });
  /** The answer without its text. */
  async function done(reply: Response, ...allowed: number[]) { await reply.body?.cancel(); if (!reply.ok && !allowed.includes(reply.status)) throw new DavStatus(reply.status); return reply.status; }
  /** Stops a long transfer that does not move. */
  function watch() {
    const control = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    return { signal: control.signal, moved() { clearTimeout(timer); timer = setTimeout(() => control.abort(new Error("The server does not answer")), stallLimit); }, end() { clearTimeout(timer); }, stop() { clearTimeout(timer); control.abort(new Error("The transfer was stopped")); } };
  }
  async function properties(target: string, depth: "0" | "1") {
    const reply = await send(target, "PROPFIND", { headers: { Depth: depth, "Content-Type": "application/xml" }, body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getetag/></d:prop></d:propfind>' });
    if (reply.status !== 207) { await done(reply, 404); if (reply.status === 404) return null; throw new Error("The server did not send a WebDAV list"); }
    const text = await reply.text();
    if (text.length > listingLimit) throw new Error("The list of files is too large");
    return text;
  }
  const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
  async function directory(path: string) { const name = parentOf(path); if (created.has(name)) return; await done(await send(`${address(name)}/`, "MKCOL"), 405); created.add(name); }
  async function stat(path: string) { const xml = await properties(address(path), "0"); return xml === null ? null : davListing(xml, `${address(parentOf(path))}/`).get(path.slice(path.lastIndexOf("/") + 1)) ?? null; }
  async function saved(path: string, size: number) { const fact = await stat(path); if (fact?.size !== size) throw new Error("The file on the server is not complete"); return fact; }
  async function remove(path: string) { await done(await send(address(path), "DELETE"), 404); }
  async function stream(path: string) {
    const transfer = watch(); transfer.moved();
    const reply = await send(address(path), "GET", {}, transfer.signal);
    if (!reply.ok || !reply.body) { transfer.end(); await done(reply); throw new DavStatus(reply.status); }
    const reader = reply.body.getReader();
    return new ReadableStream<Uint8Array>({
      async pull(control) { try { const part = await reader.read(); if (part.done) { transfer.end(); control.close(); } else { transfer.moved(); control.enqueue(part.value); } } catch (error) { transfer.end(); throw error; } },
      async cancel() { transfer.stop(); await reader.cancel().catch(() => {}); },
    }, { highWaterMark: 0 });
  }
  async function move(from: string, to: string) { await done(await send(address(from), "MOVE", { headers: { Destination: address(to), Overwrite: "T" } })); const fact = await stat(to); if (!fact) throw new Error("The server did not keep the file"); return fact; }
  return {
    id: `webdav:${url}`,
    async check(create) {
      if (await properties(url, "0") !== null) return;
      if (!create) throw new DavStatus(404);
      await done(await send(url, "MKCOL"));
    },
    async list(name) { const target = `${address(name)}/`, xml = await properties(target, "1"); return xml === null ? new Map() : davListing(xml, target); },
    stat, remove, move,
    async read(path) {
      try { return new Uint8Array(await new Response(await stream(path)).arrayBuffer()); }
      catch (error) { if (error instanceof DavStatus && error.status === 404) return null; throw error; }
    },
    async write(path, data) {
      const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
      await directory(path);
      // A library is checked when it is read. Another incomplete file must not get the final name.
      const direct = path.startsWith("sync/"), target = direct ? path : `${path}.${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}.pending`;
      // A slow connection gets one second more for each 16 KiB.
      try {
        await done(await send(address(target), "PUT", { headers: { "Content-Type": "application/octet-stream" }, body: bytes as Uint8Array<ArrayBuffer> }, AbortSignal.timeout(requestLimit + bytes.length / 16)));
        const written = await saved(target, bytes.length);
        return direct ? written : await move(target, path);
      } catch (error) { if (!direct) await remove(target).catch(() => {}); throw error; }
    },
    stream,
    async create(path, device, size) {
      const pending = `${path}.${device}.pending`, { readable, writable } = new TransformStream<Uint8Array, Uint8Array>(), writer = writable.getWriter(), transfer = watch();
      await directory(path);
      transfer.moved();
      const sent = send(address(pending), "PUT", { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(size) }, body: readable }, transfer.signal).then(done);
      // The request closes the stream itself after `size` bytes, so only its answer tells if the file arrived.
      let given = 0;
      const refused = sent.then(() => { if (given < size) throw new Error("The server closed the file before its end"); });
      refused.catch(() => {});
      const output: PendingFile = {
        async write(bytes) { given += bytes.length; await Promise.race([writer.write(bytes).catch(() => sent), refused]); transfer.moved(); },
        async finish() {
          try {
            await writer.close().catch(() => {}); await sent; await saved(pending, size);
            await move(pending, path);
          } catch (error) { await output.drop(); throw error; }
          finally { transfer.end(); }
        },
        async drop() { transfer.stop(); await writer.abort().catch(() => {}); await sent.catch(() => {}); await remove(pending).catch(() => {}); },
      };
      return output;
    },
  };
}

/** The connection of this device with its server. The password is in memory, and in the protected storage of the operating system when the person allows it. */
export function createWebDavConnection(secrets: DeviceSecretStore, fetcher?: DavFetch): WebDavConnection {
  let login: DavLogin | null = null, loaded = false;
  /** A password goes only to the address and the user that it was typed for. */
  const fits = (value: DavLogin | null, url: string, user: string) => value?.url === url && value.user === user;
  return {
    rememberSupported: secrets.supported,
    async open(url, user) {
      if (!loaded) {
        loaded = true;
        const stored = secrets.supported ? await secrets.load() : null;
        if (stored && !login) try { login = JSON.parse(new TextDecoder().decode(stored)); } catch { console.warn("Cannot read the saved WebDAV login; the password is needed"); }
      }
      if (!fits(login, url, user)) return "signed-out";
      const folder = webDavFolder(login!, fetcher);
      try { await folder.check(false); return folder; }
      catch (error) { console.warn("The WebDAV folder is not available", (error as Error).message); return error instanceof DavStatus && error.status === 401 ? "signed-out" : null; }
    },
    async connect({ url, user, password }, remember) {
      const next = { url: davAddress(url), user: user.trim(), password };
      try { await webDavFolder(next, fetcher).check(true); }
      catch (error) {
        console.warn("Cannot connect to the WebDAV folder", (error as Error).message);
        if (error instanceof DavStatus) throw new Error(error.status === 401 || error.status === 403 ? problem.login(next.user) : problem.folder(next.url));
        const host = new URL(next.url).host;
        throw new Error(/CERT|LEAF_SIGNATURE/.test(String((error as { code?: unknown }).code)) ? problem.certificate(host) : problem.server(host));
      }
      login = next; loaded = true;
      if (remember && secrets.supported) await secrets.store(new TextEncoder().encode(JSON.stringify(next))); else await secrets.remove();
      return next.url;
    },
    async forget() { login = null; loaded = true; await secrets.remove(); },
  };
}

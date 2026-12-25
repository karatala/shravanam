/** A small WebDAV server in memory for tests. It answers only on this computer. */
export function davServer({ user = "anna", password = "app password", root = "/dav/Shravanam/" } = {}) {
  const files = new Map<string, { data: Uint8Array; tag: string; time: Date }>(), folders = new Set(["/dav/"]), requests: { method: string; path: string; length: string | null }[] = [];
  const state = { password, offline: false, /** A next PUT keeps only this many bytes. */ cut: -1 };
  let version = 0;
  const entry = (path: string) => { const file = files.get(path); return `<D:response><D:href>${encodeURI(path).replaceAll("&", "&amp;")}</D:href><D:propstat><D:prop>${file ? `<D:resourcetype/><D:getcontentlength>${file.data.length}</D:getcontentlength><D:getlastmodified>${file.time.toUTCString()}</D:getlastmodified><D:getetag>W/&quot;${file.tag}&quot;</D:getetag>` : "<D:resourcetype><D:collection/></D:resourcetype>"}</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`; };
  const parent = (path: string) => path.slice(0, path.replace(/\/$/, "").lastIndexOf("/") + 1);
  const server = Bun.serve({
    port: 0, hostname: "127.0.0.1", maxRequestBodySize: 1024 ** 3,
    async fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname), { method } = request, answer = (status: number, text = "") => new Response(text || null, { status });
      requests.push({ method, path, length: request.headers.get("content-length") });
      if (request.headers.get("authorization") !== `Basic ${Buffer.from(`${user}:${state.password}`).toString("base64")}`) return answer(401);
      const present = files.has(path) || folders.has(path);
      if (method === "PROPFIND") {
        if (!present) return answer(404);
        const inside = request.headers.get("depth") === "1" ? [...files.keys(), ...folders].filter(name => name !== path && parent(name) === path) : [];
        return new Response(`<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">${[path, ...inside].map(entry).join("")}</D:multistatus>`, { status: 207 });
      }
      if (method === "MKCOL") { if (present) return answer(405); if (!folders.has(parent(path))) return answer(409); folders.add(path); return answer(201); }
      if (method === "PUT") {
        if (!folders.has(parent(path))) return answer(409);
        let data = new Uint8Array(await request.arrayBuffer());
        if (state.cut >= 0) { data = data.slice(0, state.cut); state.cut = -1; }
        files.set(path, { data, tag: String(++version), time: new Date() });
        return answer(201);
      }
      if (method === "MOVE") { const file = files.get(path), target = decodeURIComponent(new URL(request.headers.get("destination")!).pathname); if (!file) return answer(404); files.delete(path); files.set(target, file); return answer(201); }
      if (!present) return answer(404);
      if (method === "DELETE") { files.delete(path); return answer(204); }
      return new Response(files.get(path)!.data as Uint8Array<ArrayBuffer>);
    },
  });
  return {
    url: `https://dav.test${root}`, user, password, files, requests, state,
    names: () => [...files.keys()].map(name => name.slice(root.length)).sort(),
    /** Sends the requests for https://dav.test to this server. */
    fetch(url: string, options: RequestInit) { if (state.offline) return Promise.reject(new Error("Unable to connect")); return fetch(url.replace("https://dav.test", `http://127.0.0.1:${server.port}`), options); },
    stop: () => server.stop(true),
  };
}

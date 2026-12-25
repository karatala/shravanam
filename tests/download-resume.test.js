import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDownloads } from "../desktop/downloads.js";
import { closeLibraryStore, downloadMedia } from "./open-library.ts";
import { contentRange } from "../desktop/site-media.js";

const root = join(tmpdir(), "codex", "shravanam", "download-resume");
afterAll(() => rm(root, { recursive: true, force: true }));
const fileOf = letter => Buffer.from(Array.from({ length: 50000 }, (unused, idx) => letter.charCodeAt(0) + idx % 7));
const first = fileOf("a"), second = fileOf("n");

/** A local media server whose answer each test chooses, and a download store that reads from it. */
async function setup(answer, size) {
  await mkdir(root, { recursive: true });
  const profile = await mkdtemp(join(root, "profile-"));
  const requests = [];
  const server = createServer((request, response) => { requests.push({ range: request.headers.range, ifRange: request.headers["if-range"] }); answer(request, response, requests.length); });
  await new Promise(ready => server.listen(0, "127.0.0.1", ready));
  const url = `http://127.0.0.1:${server.address().port}/a.mp3`;
  const downloads = await createDownloads(profile, await downloadMedia(profile), undefined, { resolveSite: async () => ({ url, title: "Talk", headers: [], mediaType: "audio", ...(size ? { size } : {}) }) });
  const settled = async () => { for (let attempt = 0; attempt < 200 && !["ready", "failed"].includes(downloads.snapshot()[0]?.status); attempt++) await Bun.sleep(10); return downloads.snapshot()[0]; };
  const folder = () => join(profile, "downloads", downloads.snapshot()[0].id);
  return {
    requests, settled, folder,
    start: async () => { await downloads.download("https://example.org/a.mp3", true, 720); return settled(); },
    retry: async () => { await downloads.retry(downloads.snapshot()[0].id); return settled(); },
    contents: async () => readFile(join(folder(), (await readdir(folder())).find(name => name.endsWith(".mp3")))),
    close: async () => { await downloads.close(); closeLibraryStore(profile); server.closeAllConnections(); await new Promise(done => server.close(done)); },
  };
}
/** Announces the whole file, sends only a part of it and drops the connection. */
function interrupted(response, data, headers = {}) {
  response.writeHead(200, { "content-type": "audio/mpeg", "content-length": data.length, ...headers });
  response.write(data.subarray(0, 20000), () => setTimeout(() => response.destroy(), 20));
}
function partial(response, data, start, headers = {}) {
  response.writeHead(206, { "content-type": "audio/mpeg", "content-range": `bytes ${start}-${data.length - 1}/${data.length}`, "content-length": data.length - start, ...headers });
  response.end(data.subarray(start));
}
const startOf = request => Number(/^bytes=(\d+)-$/.exec(request.headers.range ?? "")?.[1]);

test("Content-Range accepts only a complete and consistent header", () => {
  expect(contentRange("bytes 5-9/10")).toEqual({ start: 5, total: 10 });
  expect(contentRange("bytes 5-9/*")).toEqual({ start: 5, total: undefined });
  for (const value of [null, "", "bytes 5-4/10", "bytes 5-10/10", "bytes */10", "items 1-2/3"]) expect(contentRange(value)).toBeNull();
});

test("Retry continues the same file from the finished bytes", async () => {
  const host = await setup((request, response, count) => count === 1 ? interrupted(response, first, { etag: '"one"' }) : partial(response, first, startOf(request), { etag: '"one"' }));
  try {
    expect((await host.start()).status).toBe("failed");
    const kept = (await stat(join(host.folder(), "media.part"))).size;
    expect(kept).toBeGreaterThan(0);
    expect((await host.retry()).status).toBe("ready");
    expect(host.requests).toEqual([{ range: undefined, ifRange: undefined }, { range: `bytes=${kept}-`, ifRange: '"one"' }]);
    expect(first.equals(await host.contents())).toBe(true);
    expect((await readdir(host.folder())).length).toBe(1);
  } finally { await host.close(); }
});

for (const [name, answer] of [
  ["a range that starts at another byte", (request, response) => partial(response, first, 0)],
  ["a partial answer without Content-Range", (request, response) => { response.writeHead(206, { "content-type": "audio/mpeg" }); response.end(second.subarray(startOf(request))); }],
  ["a file with another size", (request, response) => partial(response, Buffer.concat([second, second]), startOf(request))],
  ["a file with another version", (request, response) => partial(response, second, startOf(request), { etag: '"two"' })],
  ["a refused range", (request, response) => { response.writeHead(416, { "content-range": "bytes */10" }); response.end(); }],
]) test(`Retry starts again after ${name}`, async () => {
  const host = await setup((request, response, count) => {
    if (count === 1) return interrupted(response, first, { etag: '"one"' });
    if (request.headers.range) return answer(request, response);
    response.writeHead(200, { "content-type": "audio/mpeg", "content-length": second.length }); response.end(second);
  });
  try {
    await host.start();
    expect((await host.retry()).status).toBe("ready");
    expect(host.requests).toHaveLength(3);
    expect(second.equals(await host.contents())).toBe(true);
  } finally { await host.close(); }
});

test("a full answer to a range request replaces the old part", async () => {
  const host = await setup((request, response, count) => { if (count === 1) return interrupted(response, first); response.writeHead(200, { "content-type": "audio/mpeg", "content-length": second.length }); response.end(second); });
  try { await host.start(); expect((await host.retry()).status).toBe("ready"); expect(second.equals(await host.contents())).toBe(true); }
  finally { await host.close(); }
});

test("a short answer without Content-Length is not accepted as a complete file", async () => {
  const short = await setup((request, response) => { response.writeHead(200, { "content-type": "audio/mpeg" }); response.end(first.subarray(0, 30000)); }, first.length);
  try { const record = await short.start(); expect(record.status).toBe("failed"); expect(record.error).toContain("stopped before the end"); }
  finally { await short.close(); }
  const range = await setup((request, response, count) => {
    if (count === 1) return interrupted(response, first);
    const start = startOf(request), end = count === 2 ? start + 9999 : first.length - 1;
    response.writeHead(206, { "content-type": "audio/mpeg", "content-range": `bytes ${start}-${end}/${first.length}` }); response.end(first.subarray(start, end + 1));
  });
  try { await range.start(); expect((await range.retry()).status).toBe("failed"); expect((await range.retry()).status).toBe("ready"); expect(first.equals(await range.contents())).toBe(true); }
  finally { await range.close(); }
});
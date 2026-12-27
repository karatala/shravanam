import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createModelDownloads } from "../desktop/model-download.js";
import { localAddressGuard } from "../desktop/site-fetch.js";
import { createTranscription } from "../desktop/transcription.js";
import { folderModelFiles, modelSignatureError, modelUrlErrors, parseModelLink, safeModelFile } from "../src/model-url";
import { transcriptionDefaults, validTranscriptionCommand } from "../src/transcription";

const model = (size: number) => { const bytes = new Uint8Array(size); bytes.set([0x6c, 0x6d, 0x67, 0x67]); for (let idx = 4; idx < size; idx++) bytes[idx] = idx % 251; return bytes; };
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
async function folder() { await mkdir(resolve("tmp"), { recursive: true }); return await mkdtemp(join(resolve("tmp"), "model-url-")); }
async function waitFor(check: () => boolean) { for (let idx = 0; idx < 400; idx++) { if (check()) return; await Bun.sleep(5); } throw new Error("Expected state not reached"); }

/** A fake Hugging Face: /resolve/ redirects to a file server with the size and SHA-256 in headers, like the real site. */
function fakeSite(files: Record<string, { bytes: Uint8Array; sha?: boolean; type?: string }>, options: { redirectTo?: string; failAfter?: number } = {}) {
  const requests: { url: string; range: string | null; cookie: string | null; authorization: string | null }[] = [];
  let failures = options.failAfter === undefined ? 0 : 1;
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input), headers = new Headers(init?.headers);
    requests.push({ url, range: headers.get("range"), cookie: headers.get("cookie"), authorization: headers.get("authorization") });
    const address = new URL(url);
    if (address.pathname.startsWith("/api/models/")) return Response.json(Object.entries(files).map(([path, file]) => ({ type: "file", path, size: 135, lfs: { oid: sha(file.bytes), size: file.bytes.length } })).concat([{ type: "file", path: "README.md", size: 10 } as any]));
    const name = decodeURIComponent(address.pathname.split("/").pop() ?? "");
    const file = files[name];
    if (!file) return new Response("missing", { status: 404 });
    if (address.hostname === "huggingface.co") return new Response(null, { status: 302, headers: { location: options.redirectTo ?? `https://cdn.example/${name}`, "x-linked-size": String(file.bytes.length), ...(file.sha === false ? {} : { "x-linked-etag": `"${sha(file.bytes)}"` }) } });
    const match = /^bytes=(\d+)-(\d*)$/.exec(headers.get("range") ?? "");
    const start = match ? Number(match[1]) : 0, end = match?.[2] ? Math.min(Number(match[2]) + 1, file.bytes.length) : file.bytes.length;
    let part = file.bytes.slice(start, end);
    const status = match ? 206 : 200;
    const head = { "content-type": file.type ?? "application/octet-stream", "content-range": `bytes ${start}-${end - 1}/${file.bytes.length}`, "content-length": String(part.length) };
    if (failures && !match?.[2] && options.failAfter !== undefined) {
      failures--;
      const cut = part.slice(0, options.failAfter);
      let sent = false;
      return new Response(new ReadableStream({ pull(controller) { if (sent) controller.error(new Error("connection lost")); else { sent = true; controller.enqueue(cut); } } }), { status, headers: head });
    }
    return new Response(part, { status, headers: head });
  };
  return { fetch: fetch as typeof globalThis.fetch, requests };
}
const allow = () => localAddressGuard(false, async () => []);

test("a pasted link becomes a direct file address or a folder list, and only public https links are accepted", () => {
  expect(parseModelLink("https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.bin")).toEqual({ kind: "file", url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin", file: "ggml-base.bin" });
  expect(parseModelLink("https://huggingface.co/someone/models/tree/main/whisper")).toEqual({ kind: "folder", api: "https://huggingface.co/api/models/someone/models/tree/main/whisper", base: "https://huggingface.co/someone/models/resolve/main/" });
  expect(parseModelLink("https://huggingface.co/someone/models").kind).toBe("folder");
  expect(parseModelLink("https://files.example/a b/My model!.bin?token=1")).toMatchObject({ kind: "file", file: "My-model.bin" });
  expect(() => parseModelLink("http://files.example/model.bin")).toThrow(modelUrlErrors.address);
  expect(() => parseModelLink("https://files.example/model.gguf")).toThrow(modelUrlErrors.address);
  for (const local of ["https://localhost/model.bin", "https://127.0.0.1/model.bin", "https://192.168.1.4/model.bin", "https://nas.local/model.bin", "https://[::1]/model.bin"]) expect(() => parseModelLink(local)).toThrow(modelUrlErrors.local);
  expect(safeModelFile("../../etc/passwd")).toBe("passwd.bin");
  expect(safeModelFile("..\\..\\x.bin")).toBe("x.bin");
  expect(validTranscriptionCommand({ type: "download-model-url", url: "https://huggingface.co/a/b/resolve/main/c.bin" })).toBe(true);
  expect(validTranscriptionCommand({ type: "download-model-url", url: "http://a/c.bin" })).toBe(false);
  expect(validTranscriptionCommand({ type: "delete-custom-model", file: "../model.bin" })).toBe(false);
});

test("the first bytes tell a whisper.cpp model from a web page, a GGUF file and an archive", () => {
  expect(modelSignatureError(model(8))).toBeNull();
  expect(modelSignatureError(new TextEncoder().encode("GGUF\x03\x00"))).toBe(modelUrlErrors.gguf);
  expect(modelSignatureError(new TextEncoder().encode("PK\x03\x04"))).toBe(modelUrlErrors.archive);
  expect(modelSignatureError(new TextEncoder().encode("  <!doctype html><html>"))).toBe(modelUrlErrors.html);
  expect(modelSignatureError(new TextEncoder().encode("abcdefgh"))).toBe(modelUrlErrors.format);
  expect(folderModelFiles([{ type: "file", path: "sub/ggml-x.bin", size: 135, lfs: { oid: "a".repeat(64), size: 5000 } }, { type: "directory", path: "y.bin" }], "https://h/resolve/main/")).toEqual([{ file: "ggml-x.bin", url: "https://h/resolve/main/sub/ggml-x.bin", bytes: 5000, sha256: "a".repeat(64) }]);
});

test("a link is checked before the download: name, size, checksum and the file type, without cookies or tokens", async () => {
  const bytes = model(5000);
  const site = fakeSite({ "ggml-own.bin": { bytes }, "page.bin": { bytes: new TextEncoder().encode("<html>sign in</html>"), type: "text/html" }, "other.bin": { bytes: new TextEncoder().encode("GGUF....") } });
  const downloads = createModelDownloads(await folder(), { fetch: site.fetch, guard: allow });
  const probe = await downloads.probeUrl("https://huggingface.co/me/models/blob/main/ggml-own.bin", new AbortController().signal);
  expect(probe.files).toEqual([{ file: "ggml-own.bin", url: "https://huggingface.co/me/models/resolve/main/ggml-own.bin", bytes: 5000, sha256: sha(bytes) }]);
  expect(site.requests.every(request => !request.cookie && !request.authorization)).toBe(true);
  await expect(downloads.probeUrl("https://huggingface.co/me/models/blob/main/page.bin", new AbortController().signal)).rejects.toThrow(modelUrlErrors.html);
  await expect(downloads.probeUrl("https://huggingface.co/me/models/blob/main/other.bin", new AbortController().signal)).rejects.toThrow(modelUrlErrors.gguf);
  const listed = await downloads.probeUrl("https://huggingface.co/me/models", new AbortController().signal);
  expect(listed.files.map(file => file.file).sort()).toEqual(["ggml-own.bin", "other.bin", "page.bin"]);
});

test("redirects must stay on public https addresses", async () => {
  const bytes = model(100);
  for (const target of ["http://cdn.example/ggml-own.bin", "https://10.0.0.8/ggml-own.bin"]) {
    const site = fakeSite({ "ggml-own.bin": { bytes } }, { redirectTo: target });
    const downloads = createModelDownloads(await folder(), { fetch: site.fetch, guard: allow });
    await expect(downloads.probeUrl("https://huggingface.co/me/m/resolve/main/ggml-own.bin", new AbortController().signal)).rejects.toThrow(modelUrlErrors.redirect);
    expect(site.requests.some(request => request.url === target)).toBe(false);
  }
});

test("a link download checks the SHA-256 when the server gives it, keeps an unknown checksum, and lists own models", async () => {
  const root = await folder();
  const known = model(3000), unknown = model(2000);
  const site = fakeSite({ "ggml-a.bin": { bytes: known }, "ggml-b.bin": { bytes: unknown, sha: false } });
  const downloads = createModelDownloads(root, { fetch: site.fetch, guard: allow });
  const ready: string[] = [];
  await downloads.startUrl("https://huggingface.co/me/m/resolve/main/ggml-a.bin", async () => {}, async path => { ready.push(path); });
  await downloads.startUrl("https://huggingface.co/me/m/resolve/main/ggml-b.bin", async () => {}, async path => { ready.push(path); });
  expect(ready.map(path => path.split(/[\\/]/).slice(-2).join("/"))).toEqual(["custom/ggml-a.bin", "custom/ggml-b.bin"]);
  expect(downloads.custom()).toEqual([{ file: "ggml-a.bin", bytes: 3000 }, { file: "ggml-b.bin", bytes: 2000 }]);
  await downloads.removeCustom("ggml-a.bin");
  expect(downloads.custom()).toEqual([{ file: "ggml-b.bin", bytes: 2000 }]);
});

test("a lost connection keeps the part and the next Download continues it with a range request", async () => {
  const root = await folder();
  const bytes = model(8000);
  const site = fakeSite({ "ggml-c.bin": { bytes } }, { failAfter: 3000 });
  const downloads = createModelDownloads(root, { fetch: site.fetch, guard: allow });
  await downloads.startUrl("https://huggingface.co/me/m/resolve/main/ggml-c.bin", async () => {}, async () => {});
  expect(downloads.state()).toMatchObject({ phase: "failed", custom: true });
  expect((await readdir(join(root, "custom"))).sort()).toEqual(["ggml-c.bin.part", "ggml-c.bin.part.json"]);
  await downloads.startUrl("https://huggingface.co/me/m/resolve/main/ggml-c.bin", async () => {}, async () => {});
  expect(downloads.state()).toMatchObject({ phase: "complete", received: 8000 });
  expect(site.requests.some(request => request.range === "bytes=3000-")).toBe(true);
  expect(await readdir(join(root, "custom"))).toEqual(["ggml-c.bin"]);
});

test("a file above 4 GB is refused before the download and leaves nothing", async () => {
  const root = await folder();
  const fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("huggingface.co")) return new Response(null, { status: 302, headers: { location: "https://cdn.example/huge.bin", "x-linked-size": String(5 * 1024 ** 3) } });
    return new Response(model(64), { status: 206, headers: { "content-range": `bytes 0-63/${5 * 1024 ** 3}` } });
  }) as typeof globalThis.fetch;
  const downloads = createModelDownloads(root, { fetch, guard: allow });
  await downloads.startUrl("https://huggingface.co/me/m/resolve/main/huge.bin", async () => {}, async () => {});
  expect(downloads.state()).toMatchObject({ phase: "failed", error: modelUrlErrors.large });
  expect(await readdir(join(root, "custom")).catch(() => [])).toEqual([]);
});

test("a model that whisper-cli cannot open is removed and the earlier model stays selected", async () => {
  const profile = await folder();
  const earlier = join(profile, "earlier.bin"); await writeFile(earlier, "earlier model");
  const site = fakeSite({ "ggml-bad.bin": { bytes: model(1000) } });
  let signals = 0;
  const run = async (executable: string, args: string[], options: { signal: AbortSignal }) => { if (options.signal instanceof AbortSignal) signals++; if (args.includes("-np")) throw new Error("whisper_init failed"); };
  const transcriber = await createTranscription(profile, { generation: () => 1, resolveMedia: () => null, saveResult: async () => ({}) }, { run, models: { fetch: site.fetch, guard: allow } });
  try {
    await transcriber.command({ type: "configure", config: { ...transcriptionDefaults, model: earlier, executable: process.execPath, ffmpeg: process.execPath, language: "ru" } });
    await transcriber.command({ type: "download-model-url", url: "https://huggingface.co/me/m/resolve/main/ggml-bad.bin" });
    await waitFor(() => ["failed", "complete"].includes(transcriber.snapshot().download?.phase ?? ""));
    expect(transcriber.snapshot().download).toMatchObject({ phase: "failed", error: modelUrlErrors.trial });
    expect(transcriber.snapshot().config.model).toBe(earlier);
    expect(transcriber.snapshot().custom).toEqual([]);
    expect(signals).toBe(1);
  } finally { await transcriber.close(); }
});

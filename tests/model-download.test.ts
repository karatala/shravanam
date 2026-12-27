import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createModelDownloads } from "../desktop/model-download.js";
import { enoughModelSpace, featuredSpeechModels, modelErrors, modelReserveBytes, searchSpeechModels, speechModel, speechModelName, speechModelUrl, speechModels } from "../src/model-catalog";
import { validTranscriptionCommand } from "../src/transcription";

const bytes = new Uint8Array(300_000).map((_, idx) => (idx * 7) % 251);
const sha256 = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
const catalog = [{ file: "ggml-test-q5_1.bin", bytes: bytes.length, sha256 }];

/** A fake server: it answers range requests, can stop after `cut` bytes and counts the requests. */
function server(options: { cut?: number; ignoreRange?: boolean; data?: Uint8Array } = {}) {
  const data = options.data ?? bytes;
  const requests: { range: string | null }[] = [];
  const fetch = (async (url: string, init: RequestInit = {}) => {
    const range = new Headers(init.headers).get("range");
    requests.push({ range });
    const start = range && !options.ignoreRange ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0;
    const end = options.cut && requests.length === 1 ? Math.min(data.length, options.cut) : data.length;
    let sent = false;
    const body = new ReadableStream({ pull(controller) { if (!sent) { sent = true; controller.enqueue(data.slice(start, end)); } else if (end < data.length) controller.error(new Error("connection lost")); else controller.close(); } });
    const response = new Response(body, { status: start ? 206 : 200, headers: start ? { "content-range": `bytes ${start}-${data.length - 1}/${data.length}` } : {} });
    Object.defineProperty(response, "url", { value: url });
    return response;
  }) as unknown as typeof fetch;
  return { fetch, requests };
}
async function folder() { return mkdtemp(join(tmpdir(), "shravanam-models-")); }
const plenty = async () => 10 * 1024 * 1024 * 1024;

describe("speech model catalog", () => {
  test("lists only multilingual models with sizes and hashes, three on view", () => {
    expect(speechModels.some(model => model.file.includes(".en"))).toBe(false);
    expect(speechModels.every(model => /^[a-f0-9]{64}$/.test(model.sha256) && model.bytes > 0)).toBe(true);
    expect(searchSpeechModels("").map(model => model.file)).toEqual([...featuredSpeechModels]);
    expect(speechModel("ggml-base-q5_1.bin")?.bytes).toBe(59707625);
    expect(Math.round(speechModel("ggml-large-v3-turbo-q5_0.bin")!.bytes / 1048576)).toBe(547);
    expect(searchSpeechModels("medium q8").map(model => model.file)).toEqual(["ggml-medium-q8_0.bin"]);
    expect(speechModelName("ggml-small-q5_1.bin")).toBe("small q5_1");
    expect(speechModelUrl("ggml-tiny-q5_1.bin")).toBe("https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny-q5_1.bin");
    expect(() => speechModelUrl("../ggml-evil.bin")).toThrow();
  });
  test("accepts model commands only for catalog files", () => {
    expect(validTranscriptionCommand({ type: "download-model", file: "ggml-small-q5_1.bin" })).toBe(true);
    expect(validTranscriptionCommand({ type: "download-model", file: "ggml-small.en.bin" })).toBe(false);
    expect(validTranscriptionCommand({ type: "delete-model", file: "x.bin" })).toBe(false);
    expect(validTranscriptionCommand({ type: "cancel-model-download" })).toBe(true);
  });
  test("checks free space with a reserve", () => {
    const model = catalog[0]!;
    expect(enoughModelSpace(model, 0, model.bytes + modelReserveBytes)).toBe(true);
    expect(enoughModelSpace(model, 0, model.bytes + modelReserveBytes - 1)).toBe(false);
    expect(enoughModelSpace(model, 100_000, model.bytes - 100_000 + modelReserveBytes)).toBe(true);
  });
});

describe("desktop model download", () => {
  test("downloads, checks the hash and gives the path", async () => {
    const directory = await folder();
    try {
      const fake = server();
      const downloads = createModelDownloads(directory, { fetch: fake.fetch, freeBytes: plenty, catalog });
      let ready = "";
      await downloads.start("ggml-test-q5_1.bin", async path => { ready = path; });
      expect(downloads.state()).toMatchObject({ phase: "complete", received: bytes.length, total: bytes.length });
      expect(ready).toBe(join(directory, "ggml-test-q5_1.bin"));
      expect(new Uint8Array(await readFile(ready))).toEqual(bytes);
      expect(downloads.downloaded()).toEqual(["ggml-test-q5_1.bin"]);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  test("keeps the part after a lost connection and continues it with a range request", async () => {
    const directory = await folder();
    try {
      const fake = server({ cut: 120_000 });
      const downloads = createModelDownloads(directory, { fetch: fake.fetch, freeBytes: plenty, catalog });
      await downloads.start("ggml-test-q5_1.bin", async () => {});
      expect(downloads.state()).toMatchObject({ phase: "failed", error: modelErrors.network });
      expect((await stat(join(directory, "ggml-test-q5_1.bin.part"))).size).toBe(120_000);
      await downloads.start("ggml-test-q5_1.bin", async () => {});
      expect(downloads.state()?.phase).toBe("complete");
      expect(fake.requests.map(request => request.range)).toEqual([null, "bytes=120000-"]);
      expect(new Uint8Array(await readFile(join(directory, "ggml-test-q5_1.bin")))).toEqual(bytes);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  test("starts again from zero when the server ignores the range", async () => {
    const directory = await folder();
    try {
      await writeFile(join(directory, "ggml-test-q5_1.bin.part"), bytes.slice(0, 50_000));
      const fake = server({ ignoreRange: true });
      const downloads = createModelDownloads(directory, { fetch: fake.fetch, freeBytes: plenty, catalog });
      await downloads.start("ggml-test-q5_1.bin", async () => {});
      expect(downloads.state()?.phase).toBe("complete");
      expect(new Uint8Array(await readFile(join(directory, "ggml-test-q5_1.bin")))).toEqual(bytes);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  test("refuses a damaged file and removes its part", async () => {
    const directory = await folder();
    try {
      const damaged = bytes.slice(); damaged[10] = (damaged[10]! + 1) % 256;
      const downloads = createModelDownloads(directory, { fetch: server({ data: damaged }).fetch, freeBytes: plenty, catalog });
      let ready = false;
      await downloads.start("ggml-test-q5_1.bin", async () => { ready = true; });
      expect(downloads.state()).toMatchObject({ phase: "failed", error: modelErrors.checksum });
      expect(ready).toBe(false);
      await expect(stat(join(directory, "ggml-test-q5_1.bin.part"))).rejects.toThrow();
      expect(downloads.downloaded()).toEqual([]);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  test("refuses to start without free space and asks nothing from the network", async () => {
    const directory = await folder();
    try {
      const fake = server();
      const downloads = createModelDownloads(directory, { fetch: fake.fetch, freeBytes: async () => 1000, catalog });
      await downloads.start("ggml-test-q5_1.bin", async () => {});
      expect(downloads.state()).toMatchObject({ phase: "failed", error: modelErrors.space });
      expect(fake.requests).toEqual([]);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  test("cancel keeps the part, delete removes the model and the part", async () => {
    const directory = await folder();
    try {
      let downloads: ReturnType<typeof createModelDownloads>;
      let chunks = 0;
      const slow = (async (url: string) => {
        const body = new ReadableStream({ async pull(controller) { controller.enqueue(bytes.slice(chunks * 1000, ++chunks * 1000)); if (chunks === 3) downloads.cancel(); await Bun.sleep(5); } });
        const response = new Response(body, { status: 200 });
        Object.defineProperty(response, "url", { value: url });
        return response;
      }) as unknown as typeof fetch;
      downloads = createModelDownloads(directory, { fetch: slow, freeBytes: plenty, catalog });
      await downloads.start("ggml-test-q5_1.bin", async () => {});
      expect(downloads.state()?.phase).toBe("cancelled");
      expect((await stat(join(directory, "ggml-test-q5_1.bin.part"))).size).toBeGreaterThan(0);
      const finished = createModelDownloads(directory, { fetch: server().fetch, freeBytes: plenty, catalog });
      await finished.start("ggml-test-q5_1.bin", async () => {});
      expect(finished.downloaded()).toEqual(["ggml-test-q5_1.bin"]);
      await finished.remove("ggml-test-q5_1.bin");
      expect(finished.downloaded()).toEqual([]);
      await expect(stat(join(directory, "ggml-test-q5_1.bin"))).rejects.toThrow();
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});

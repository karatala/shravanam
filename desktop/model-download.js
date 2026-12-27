import { createReadStream } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat, statfs } from "node:fs/promises";
import { join } from "node:path";
import { enoughModelSpace, modelErrors, speechModel, speechModelSource, speechModelUrl, speechModels } from "../src/model-catalog.ts";

/**
 * Downloads one whisper.cpp model of the shared catalog into the private `models` folder, only on an explicit press.
 * A `.part` file keeps the downloaded bytes, so Download continues it with a range request; the file is used only after its size and SHA-256 match.
 * @param {string} folder
 * Tests give their own `catalog` of small files and a `fetch` of a loopback server.
 * @param {{ fetch?: typeof fetch, freeBytes?: (folder: string) => Promise<number>, catalog?: readonly import("../src/model-catalog.ts").SpeechModel[] }} [dependencies]
 */
export function createModelDownloads(folder, dependencies = {}) {
  const fetchModel = dependencies.fetch ?? fetch;
  const catalog = dependencies.catalog ?? speechModels;
  const findModel = (/** @type {string} */ file) => dependencies.catalog ? catalog.find(model => model.file === file) ?? null : speechModel(file);
  const modelUrl = (/** @type {string} */ file) => dependencies.catalog ? `${speechModelSource}/resolve/main/${file}` : speechModelUrl(file);
  const freeBytes = dependencies.freeBytes ?? (async (/** @type {string} */ path) => { try { const facts = await statfs(path); return facts.bavail * facts.bsize; } catch { return Number.MAX_SAFE_INTEGER; } });
  /** @type {import("../src/model-catalog.ts").ModelDownload | null} */
  let download = null;
  /** @type {AbortController | null} */
  let abort = null;
  /** @type {string[]} */
  let downloaded = [];

  async function refresh() {
    try {
      const names = new Set(await readdir(folder));
      const present = [];
      for (const model of catalog) if (names.has(model.file) && (await stat(join(folder, model.file))).size === model.bytes) present.push(model.file);
      downloaded = present;
    } catch { downloaded = []; }
    return downloaded;
  }
  /** @param {string} path @param {number} limit */
  async function hashFile(path, limit = Infinity) {
    const hasher = new Bun.CryptoHasher("sha256");
    if (limit > 0) for await (const chunk of createReadStream(path, limit === Infinity ? {} : { end: limit - 1 })) hasher.update(chunk);
    return hasher;
  }
  /** @param {import("../src/model-catalog.ts").SpeechModel} model @param {AbortSignal} signal */
  async function run(model, signal) {
    const target = join(folder, model.file), part = target + ".part";
    const current = /** @type {NonNullable<typeof download>} */ (download);
    await mkdir(folder, { recursive: true });
    let received = 0;
    try { received = (await stat(part)).size; } catch { received = 0; }
    if (received > model.bytes) { await rm(part, { force: true }); received = 0; }
    if (!enoughModelSpace(model, received, await freeBytes(folder))) throw new Error(modelErrors.space);
    let hasher = await hashFile(part, received);
    current.received = received;
    if (received < model.bytes) {
      let response;
      try { response = await fetchModel(modelUrl(model.file), { signal, redirect: "follow", headers: received ? { Range: `bytes=${received}-` } : {} }); }
      catch (error) { if (signal.aborted) throw error; throw new Error(modelErrors.network); }
      if (!response.url.startsWith("https://") || !response.body) throw new Error(modelErrors.network);
      // A server that ignores the range sends the whole file again: start the part from zero.
      const continues = response.status === 206 && (response.headers.get("content-range") ?? "").startsWith(`bytes ${received}-`);
      if (!continues && response.status !== 200) throw new Error(modelErrors.network);
      if (!continues && received) { received = 0; hasher = new Bun.CryptoHasher("sha256"); current.received = 0; }
      const output = await open(part, continues ? "a" : "w");
      try {
        for await (const chunk of response.body) {
          if (signal.aborted) throw new Error("cancelled");
          received += chunk.byteLength;
          if (received > model.bytes) throw new Error(modelErrors.checksum);
          hasher.update(chunk);
          await output.write(chunk);
          current.received = received;
        }
        await output.sync();
      } catch (error) { if (signal.aborted) throw error; throw new Error(/** @type {Error} */ (error).message === modelErrors.checksum ? modelErrors.checksum : modelErrors.network); }
      finally { await output.close(); }
      if (received !== model.bytes) throw new Error(modelErrors.network);
    }
    current.phase = "verifying";
    if (hasher.digest("hex") !== model.sha256) { await rm(part, { force: true }); throw new Error(modelErrors.checksum); }
    try { await rename(part, target); } catch { throw new Error(modelErrors.save); }
    return target;
  }

  return {
    /** @returns {import("../src/model-catalog.ts").ModelDownload | null} */
    state: () => download && { ...download },
    downloaded: () => [...downloaded],
    refresh,
    /** @param {string} file @returns {string} */
    path: file => join(folder, file),
    /**
     * Starts the download of a catalog model, or only checks a file that is already complete. `ready` gets the path after the check.
     * @param {string} file @param {(path: string) => Promise<void>} ready
     */
    start(file, ready) {
      const model = findModel(file);
      if (!model) throw new Error("Choose a model from the list. / Выберите модель из списка.");
      if (download && (download.phase === "downloading" || download.phase === "verifying")) throw new Error("Wait for the model download or cancel it first. / Дождитесь загрузки модели или сначала отмените её.");
      const controller = new AbortController();
      abort = controller;
      download = { file, received: 0, total: model.bytes, phase: "downloading", error: "" };
      const current = download;
      const task = (async () => {
        try {
          const target = join(folder, file);
          let complete = false;
          try { complete = (await stat(target)).size === model.bytes; } catch { complete = false; }
          if (complete) { current.phase = "verifying"; current.received = model.bytes; if ((await hashFile(target)).digest("hex") !== model.sha256) { await rm(target, { force: true }); throw new Error(modelErrors.checksum); } }
          const path = complete ? target : await run(model, controller.signal);
          await ready(path);
          current.phase = "complete"; current.received = model.bytes;
        } catch (error) {
          if (controller.signal.aborted) { current.phase = "cancelled"; current.error = ""; }
          else { current.phase = "failed"; current.error = /** @type {Error} */ (error).message?.includes(" / ") ? /** @type {Error} */ (error).message : modelErrors.network; }
        } finally { if (abort === controller) abort = null; await refresh(); }
      })();
      return task;
    },
    cancel() { abort?.abort(); },
    /** Removes a downloaded model and its unfinished part. @param {string} file */
    async remove(file) {
      if (!findModel(file)) throw new Error("Choose a model from the list. / Выберите модель из списка.");
      if (download?.file === file && (download.phase === "downloading" || download.phase === "verifying")) { abort?.abort(); }
      await rm(join(folder, file), { force: true });
      await rm(join(folder, file + ".part"), { force: true });
      if (download?.file === file) download = null;
      await refresh();
    },
    close() { abort?.abort(); },
  };
}

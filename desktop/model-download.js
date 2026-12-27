import { createReadStream } from "node:fs";
import { mkdir, open, readFile, readdir, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { enoughModelSpace, modelErrors, modelReserveBytes, speechModel, speechModelSource, speechModelUrl, speechModels } from "../src/model-catalog.ts";
import { folderModelFiles, headerModelFacts, modelSignatureError, modelUrlErrors, modelUrlLimits, parseModelLink, safeModelFile } from "../src/model-url.ts";
import { localAddressGuard } from "./site-fetch.js";

/**
 * Downloads one whisper.cpp model of the shared catalog into the private `models` folder, only on an explicit press.
 * A `.part` file keeps the downloaded bytes, so Download continues it with a range request; the file is used only after its size and SHA-256 match.
 * @param {string} folder
 * Tests give their own `catalog` of small files and a `fetch` of a loopback server.
 * Models from a link of the person go to `custom/`: see startUrl. `guard` checks each address of a link download (tests give one that allows loopback).
 * @param {{ fetch?: typeof fetch, freeBytes?: (folder: string) => Promise<number>, catalog?: readonly import("../src/model-catalog.ts").SpeechModel[], guard?: () => (url: string) => Promise<void> }} [dependencies]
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
  /** @type {import("../src/model-url.ts").CustomModel[]} */
  let custom = [];
  const customFolder = join(folder, "custom");
  const newGuard = dependencies.guard ?? (() => localAddressGuard(false));

  /**
   * GET with redirects followed by hand: every address must be https and not on this device or the local network. No cookies and no tokens are sent.
   * Facts of the first answers (Hugging Face sends the size and SHA-256 with its redirect) are kept.
   * @param {string} address @param {Record<string, string>} headers @param {AbortSignal} signal
   */
  async function linkRequest(address, headers, signal) {
    const guard = newGuard();
    /** @type {{ bytes: number | null, sha256: string | null }} */
    const facts = { bytes: null, sha256: null };
    let url = address;
    for (let hop = 0; hop < 6; hop++) {
      if (!url.startsWith("https://")) throw new Error(hop ? modelUrlErrors.redirect : modelUrlErrors.address);
      try { await guard(url); } catch { throw new Error(hop ? modelUrlErrors.redirect : modelUrlErrors.local); }
      let response;
      try { response = await fetchModel(url, { signal, redirect: "manual", headers: { ...headers, "accept-encoding": "identity" } }); }
      catch (error) { if (signal.aborted) throw error; throw new Error(modelErrors.network); }
      const found = headerModelFacts(response.headers);
      facts.sha256 ??= found.sha256;
      if (response.status >= 300 && response.status < 400) {
        if (found.bytes && response.headers.get("x-linked-size")) facts.bytes ??= found.bytes;
        const next = response.headers.get("location");
        await response.body?.cancel().catch(() => {});
        if (!next) throw new Error(modelErrors.network);
        url = new URL(next, url).href;
        continue;
      }
      facts.bytes ??= found.bytes;
      return { response, facts };
    }
    throw new Error(modelUrlErrors.redirect);
  }
  /** Reads the first bytes of a link: the file name, size, SHA-256 when the server gives it, and the ggml check. @param {string} url @param {string} file @param {AbortSignal} signal */
  async function probeFile(url, file, signal) {
    const { response, facts } = await linkRequest(url, { range: "bytes=0-63" }, signal);
    if (response.status !== 206 && response.status !== 200) { await response.body?.cancel().catch(() => {}); throw new Error(response.status === 404 ? modelUrlErrors.address : modelErrors.network); }
    const reader = /** @type {ReadableStream<Uint8Array>} */ (response.body).getReader();
    const head = new Uint8Array(64);
    let filled = 0;
    try { while (filled < head.length) { const { done, value } = await reader.read(); if (done) break; const part = value.subarray(0, head.length - filled); head.set(part, filled); filled += part.length; } }
    finally { await reader.cancel().catch(() => {}); }
    const type = response.headers.get("content-type") ?? "";
    const signature = type.includes("text/html") ? modelUrlErrors.html : modelSignatureError(head.subarray(0, filled));
    if (signature) throw new Error(signature);
    if (facts.bytes && facts.bytes > modelUrlLimits.maxBytes) throw new Error(modelUrlErrors.large);
    return { file, url, bytes: facts.bytes, sha256: facts.sha256 };
  }
  async function refreshCustom() {
    try {
      const list = [];
      for (const name of await readdir(customFolder)) if (/\.bin$/.test(name) && safeModelFile(name) === name) { const facts = await stat(join(customFolder, name)); if (facts.isFile()) list.push({ file: name, bytes: facts.size }); }
      custom = list.sort((one, two) => one.file.localeCompare(two.file));
    } catch { custom = []; }
    return custom;
  }
  /**
   * Downloads a model of a link into custom/. A `.part` file with its address and facts in `.part.json` is continued with a range request only for the same
   * address and size. The first bytes must be a ggml model; the SHA-256 is checked when the server gave it.
   * @param {{ file: string, url: string, bytes: number | null, sha256: string | null }} link @param {AbortSignal} signal
   */
  async function runUrl(link, signal) {
    const target = join(customFolder, link.file), part = target + ".part", facts = part + ".json";
    const current = /** @type {NonNullable<typeof download>} */ (download);
    await mkdir(customFolder, { recursive: true });
    let received = 0;
    try {
      const saved = JSON.parse(await readFile(facts, "utf8"));
      if (saved.url === link.url && saved.bytes === link.bytes && saved.sha256 === link.sha256) received = (await stat(part)).size; else await rm(part, { force: true });
    } catch { await rm(part, { force: true }); }
    if (link.bytes && received > link.bytes) { await rm(part, { force: true }); received = 0; }
    const free = await freeBytes(folder);
    if (free < (link.bytes ? link.bytes - received : 0) + modelReserveBytes) throw new Error(modelErrors.space);
    await writeFile(facts, JSON.stringify({ url: link.url, bytes: link.bytes, sha256: link.sha256 }));
    let hasher = await hashFile(part, received);
    current.received = received;
    if (!link.bytes || received < link.bytes) {
      const { response } = await linkRequest(link.url, received ? { range: `bytes=${received}-` } : {}, signal);
      if (!response.body) throw new Error(modelErrors.network);
      const contentRange = response.headers.get("content-range") ?? "";
      const continues = response.status === 206 && contentRange.startsWith(`bytes ${received}-`);
      if (!continues && response.status !== 200) { await response.body.cancel().catch(() => {}); throw new Error(modelErrors.network); }
      const total = Number(/\/(\d+)$/.exec(contentRange)?.[1] ?? (continues ? NaN : response.headers.get("content-length")));
      if (link.bytes && Number.isSafeInteger(total) && total !== link.bytes) { await response.body.cancel().catch(() => {}); await rm(part, { force: true }); throw new Error(modelUrlErrors.changed); }
      if (!continues && received) { received = 0; hasher = new Bun.CryptoHasher("sha256"); current.received = 0; }
      const head = [];
      const output = await open(part, continues ? "a" : "w");
      try {
        for await (const chunk of response.body) {
          if (signal.aborted) throw new Error("cancelled");
          if (received < 64) { head.push(chunk.subarray(0, 64 - received)); const joined = Buffer.concat(head); if (joined.length >= 4 || received + chunk.byteLength >= 64) { const problem = modelSignatureError(joined); if (problem) throw Object.assign(new Error(problem), { model: true }); } }
          received += chunk.byteLength;
          if (received > modelUrlLimits.maxBytes) throw Object.assign(new Error(modelUrlErrors.large), { model: true });
          if (link.bytes && received > link.bytes) throw Object.assign(new Error(modelUrlErrors.changed), { model: true });
          hasher.update(chunk);
          await output.write(chunk);
          current.received = received;
        }
        await output.sync();
      } catch (error) {
        if (signal.aborted) throw error;
        // A file that is not a model, or too large, is removed; a network failure keeps its part for the next Download.
        if (/** @type {any} */ (error).model) { await output.close().catch(() => {}); await rm(part, { force: true }); await rm(facts, { force: true }); throw error; }
        throw new Error(modelErrors.network);
      } finally { await output.close().catch(() => {}); }
      if (link.bytes && received !== link.bytes) throw new Error(modelErrors.network);
      if (received < 4) { await rm(part, { force: true }); await rm(facts, { force: true }); throw new Error(modelUrlErrors.format); }
    }
    current.phase = "verifying"; current.total = received;
    if (link.sha256 && hasher.digest("hex") !== link.sha256) { await rm(part, { force: true }); await rm(facts, { force: true }); throw new Error(modelErrors.checksum); }
    try { await rename(part, target); await rm(facts, { force: true }); } catch { throw new Error(modelErrors.save); }
    return target;
  }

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
    custom: () => custom.map(item => ({ ...item })),
    async refresh() { await refreshCustom(); return await refresh(); },
    /** @param {string} file @returns {string} */
    customPath: file => join(customFolder, file),
    /**
     * Reads a pasted link without downloading the model: one file, or the .bin files of a Hugging Face folder with their sizes.
     * @param {string} input @param {AbortSignal} signal @returns {Promise<import("../src/model-url.ts").ModelUrlProbe>}
     */
    async probeUrl(input, signal) {
      const link = parseModelLink(input);
      if (link.kind === "file") return { files: [await probeFile(link.url, link.file, signal)] };
      const { response } = await linkRequest(link.api, { accept: "application/json" }, signal);
      if (!response.ok) { await response.body?.cancel().catch(() => {}); throw new Error(response.status === 404 || response.status === 401 ? modelUrlErrors.none : modelErrors.network); }
      const body = await response.text();
      if (body.length > 4 * 1024 * 1024) throw new Error(modelUrlErrors.none);
      let listing;
      try { listing = JSON.parse(body); } catch { throw new Error(modelUrlErrors.none); }
      const files = folderModelFiles(listing, link.base).filter(item => !item.bytes || item.bytes <= modelUrlLimits.maxBytes);
      if (!files.length) throw new Error(modelUrlErrors.none);
      return { files };
    },
    /**
     * Starts the download of one model file of a link. `check` gets the finished file (a trial run) and `ready` its path; a file that fails the check is removed.
     * @param {string} input @param {(path: string) => Promise<void>} check @param {(path: string) => Promise<void>} ready
     */
    async startUrl(input, check, ready) {
      if (download && (download.phase === "downloading" || download.phase === "verifying")) throw new Error("Wait for the model download or cancel it first. / Дождитесь загрузки модели или сначала отмените её.");
      const link = parseModelLink(input);
      if (link.kind !== "file") throw new Error(modelUrlErrors.address);
      const controller = new AbortController();
      abort = controller;
      download = { file: link.file, received: 0, total: 0, phase: "downloading", error: "", custom: true };
      const current = download;
      return (async () => {
        try {
          const facts = await probeFile(link.url, link.file, controller.signal);
          current.total = facts.bytes ?? 0;
          const path = await runUrl(facts, controller.signal);
          current.phase = "verifying";
          try { await check(path); } catch (error) { await rm(path, { force: true }); throw error; }
          await ready(path);
          current.phase = "complete"; current.received = current.total = (await stat(path)).size;
        } catch (error) {
          if (controller.signal.aborted) { current.phase = "cancelled"; current.error = ""; }
          else { current.phase = "failed"; current.error = /** @type {Error} */ (error).message?.includes(" / ") ? /** @type {Error} */ (error).message : modelErrors.network; }
        } finally { if (abort === controller) abort = null; await refreshCustom(); }
      })();
    },
    /** Removes an own model and its unfinished part. @param {string} file */
    async removeCustom(file) {
      if (safeModelFile(file) !== file) throw new Error(modelUrlErrors.address);
      if (download?.custom && download.file === file && (download.phase === "downloading" || download.phase === "verifying")) abort?.abort();
      for (const name of [file, file + ".part", file + ".part.json"]) await rm(join(customFolder, name), { force: true });
      if (download?.custom && download.file === file) download = null;
      await refreshCustom();
    },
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

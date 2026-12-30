import { spawn, execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, realpath, rm, stat, statfs, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { createConfigFile } from "./config-file.js";
import { createModelDownloads } from "./model-download.js";
import { modelErrors } from "../src/model-catalog.ts";
import { modelUrlErrors } from "../src/model-url.ts";
import { transcriptionWaitStep, mpvDecodeArguments, transcriptionArguments, transcriptionDefaults, transcriptionLimits, transcriptionReserveBytes, transcriptionWaveBytes, transcriptionProgress, transcriptionText, validTranscriptionCommand, validTranscriptionConfig } from "../src/transcription.ts";
import { errorFacts } from "./error-facts.js";

const activePhases = ["preparing", "transcribing", "saving"];
function terminate(/** @type {import("node:child_process").ChildProcess} */ child) {
  if (!child?.pid || child.exitCode !== null) return;
  if (process.platform === "win32") { execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 1000 }, () => { try { child.kill("SIGKILL"); } catch {} }); return; }
  try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
}
export function runTranscriptionProcess(/** @type {string} */ executable, /** @type {string[]} */ args, /** @type {{ signal: AbortSignal, timeout: number, output?: (text: string) => void }} */ options) {
  return new Promise((resolveRun, reject) => {
    if (options.signal.aborted) { reject(new Error("cancelled")); return; }
    const child = spawn(executable, args, { windowsHide: true, shell: false, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
    let bytes = 0;
    let /** @type {Error | undefined} */ failure;
    const abort = () => { failure = new Error("cancelled"); terminate(child); };
    options.signal.addEventListener("abort", abort, { once: true });
    child.once("spawn", () => { if (options.signal.aborted) abort(); });
    const timer = setTimeout(() => { failure ??= new Error("timeout"); terminate(child); }, options.timeout);
    const consume = (/** @type {Buffer} */ chunk) => {
      bytes += chunk.length;
      if (bytes > transcriptionLimits.processOutputBytes) { failure = new Error("output-limit"); terminate(child); return; }
      options.output?.(chunk.toString("utf8"));
    };
    child.stdout.on("data", consume); child.stderr.on("data", consume);
    child.once("error", error => { failure = error; });
    child.once("close", code => {
      clearTimeout(timer); options.signal.removeEventListener("abort", abort);
      if (failure || code !== 0) reject(failure ?? new Error("process-failed")); else resolveRun(undefined);
    });
  });
}

/** @import { TranscriptionJob } from "../src/transcription.ts" */
/** @import { LibraryStore } from "./types.d.ts" */
/** @typedef {{ id: number, mediaId: string, generation: ReturnType<LibraryStore["generation"]>, abort: AbortController, cancelled: boolean, done: Promise<void> | null, job: TranscriptionJob }} ActiveTranscription */
/** @typedef {{ path?: string, file?: unknown }} LocalSource */
/** @typedef {{ resolveMedia: (mediaId: string) => LocalSource | null | undefined | Promise<LocalSource | null | undefined>, localCopy?: (mediaId: string) => Promise<string | null>, downloadAudio?: (mediaId: string) => Promise<string | null>, audioJobs: (url: string) => any[], generation: () => ReturnType<LibraryStore["generation"]>, saveResult: (mediaId: string, value: any, generation: any, source: any) => Promise<{ id: string }> }} TranscriptionOwner */
/** @param {string} profile @param {TranscriptionOwner} owner @param {{ run?: typeof runTranscriptionProcess, bundledWhisper?: string, bundledMpv?: string, freeBytes?: (folder: string) => Promise<number>, models?: Parameters<typeof createModelDownloads>[1] }} [dependencies] */
export async function createTranscription(profile, owner, dependencies = {}) {
  // The settings are in config.ini. This file keeps only the last task, so an interrupted one can be shown after a restart.
  const filename = join(profile, "transcription-job.json");
  const settings = createConfigFile(profile);
  let config = { ...transcriptionDefaults };
  /** @type {TranscriptionJob | null} */
  let job = null;
  let sequence = 0;
  /** @type {ActiveTranscription | null} */
  let active = null;
  let closed = false;
  let writes = Promise.resolve();
  const run = dependencies.run ?? runTranscriptionProcess;
  // The Windows package has whisper-cli in whisper/ beside the program (scripts/desktop-whisper.js). The path of the person comes first, PATH last.
  const bundledWhisper = dependencies.bundledWhisper ?? join(dirname(process.execPath), "whisper", process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli");
  // Audio is decoded by ffmpeg when the person entered its path, else by mpv (its path of Player settings, the package copy beside the program, PATH), else by ffmpeg of PATH.
  const bundledMpv = dependencies.bundledMpv ?? join(dirname(process.execPath), "mpv", process.platform === "win32" ? "mpv.exe" : "mpv");
  const freeBytes = dependencies.freeBytes ?? (async (/** @type {string} */ folder) => { const facts = await statfs(folder); return facts.bavail * facts.bsize; });
  // Models of the shared catalog that the person downloads with a press. A finished download becomes the selected model.
  const models = createModelDownloads(join(profile, "models"), dependencies.models);
  await models.refresh();
  try {
    const { Whisper, Model, Ffmpeg, Language } = settings.read().Transcription, selected = { executable: Whisper, model: Model, ffmpeg: Ffmpeg, language: Language };
    if (!validTranscriptionConfig(selected)) throw new Error("invalid-config");
    config = selected;
    const saved = JSON.parse(await readFile(filename, "utf8"));
    if (saved.job && Number.isSafeInteger(saved.job.id) && typeof saved.job.mediaId === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(saved.job.mediaId)) {
      sequence = saved.job.id;
      job = { id: sequence, mediaId: saved.job.mediaId, phase: activePhases.includes(saved.job.phase) ? "interrupted" : ["complete", "cancelled", "failed", "interrupted"].includes(saved.job.phase) ? saved.job.phase : "interrupted", percent: 0, error: "", ...(typeof saved.job.recordId === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(saved.job.recordId) ? { recordId: saved.job.recordId } : {}) };
      if (job.phase === "interrupted") job.error = "Transcription was interrupted. Start it again when ready. / Расшифровка была прервана. Запустите её снова, когда будете готовы.";
    }
  } catch (error) { if (errorFacts(error).code !== "ENOENT") job = { id: 0, mediaId: "", phase: "failed", percent: 0, error: "Cannot read transcription settings. Set the local executable and model paths again. / Не удалось прочитать настройки распознавания. Укажите пути к программе и модели заново." }; }
  /** The audio download that a start without a local copy waits for (src/transcription.ts, waiting and audioFailed). @type {{ mediaId: string, percent: number | null } | null} */
  let waiting = null;
  /** @type {"failed" | "cancelled" | null} */
  let audioFailed = null;
  const snapshot = () => structuredClone({ config, job, download: models.state(), downloaded: models.downloaded(), custom: models.custom(), waiting, audioFailed });
  /** The local file of a recording: its own binding, else a ready download of its address. @param {string} mediaId */
  async function localSource(mediaId) {
    const bound = await owner.resolveMedia(mediaId);
    if (bound?.path) return bound;
    const copy = await owner.localCopy?.(mediaId);
    return copy ? { ...(bound ?? {}), path: copy, file: bound?.file ?? null } : bound;
  }
  /**
   * The press on Transcribe is the consent to download the audio of this recording (owner decision of 2026-12-28): the audio goes to the download
   * queue of the computer (it reuses the stream cache), and the transcription goes on when the copy is ready.
   * @param {{ mediaId: string, cancelled: boolean, abort: AbortController }} current
   */
  async function downloadFirst(current) {
    const url = await owner.downloadAudio?.(current.mediaId);
    if (!url) return undefined;
    waiting = { mediaId: current.mediaId, percent: null };
    try {
      for (;;) {
        if (current.cancelled || closed) throw new Error("cancelled");
        const step = transcriptionWaitStep(owner.audioJobs(url), url);
        if (step.step === "start") break;
        if (step.step === "stop") { audioFailed = step.reason === "cancelled" ? "cancelled" : "failed"; throw new Error("The audio of this recording did not download. Check the connection and Downloads, then press Retry. / Аудио этой записи не скачалось. Проверьте соединение и «Загрузки», затем нажмите «Повторить»."); }
        waiting.percent = step.percent;
        await new Promise(resolveWait => { const timer = setTimeout(resolveWait, 1000); current.abort.signal.addEventListener("abort", () => { clearTimeout(timer); resolveWait(undefined); }, { once: true }); });
      }
    } finally { waiting = null; }
    return localSource(current.mediaId);
  }
  /** @type {AbortController | null} */
  let probing = null;
  const trialAbort = new AbortController();
  /**
   * A trial run of whisper-cli with a model of a link on one second of silence. Without whisper-cli the check of the first bytes is the only check.
   * @param {string} model
   */
  async function trialRun(model) {
    let whisper;
    try { whisper = await executable(config.executable, "whisper-cli", "", bundledWhisper); } catch { return; }
    const root = join(profile, "transcription-cache"); await mkdir(root, { recursive: true });
    const directory = await mkdtemp(join(root, "trial-"));
    try {
      const wave = Buffer.alloc(44 + 32000);
      wave.write("RIFF", 0); wave.writeUInt32LE(36 + 32000, 4); wave.write("WAVEfmt ", 8); wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22);
      wave.writeUInt32LE(16000, 24); wave.writeUInt32LE(32000, 28); wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34); wave.write("data", 36); wave.writeUInt32LE(32000, 40);
      await writeFile(join(directory, "silence.wav"), wave);
      try { await run(whisper, ["-m", model, "-f", join(directory, "silence.wav"), "-l", "en", "-np", "-nt"], { signal: trialAbort.signal, timeout: 120000 }); }
      catch { throw new Error(modelUrlErrors.trial); }
    } finally { await rm(directory, { recursive: true, force: true }).catch(() => {}); }
  }
  async function saveConfig(/** @type {typeof config} */ next) {
    const previous = config; config = next;
    try { await settings.save({ Transcription: { Whisper: config.executable, Model: config.model, Ffmpeg: config.ffmpeg, Language: config.language } }); } catch { config = previous; throw new Error("Cannot save transcription settings. Check free space and folder access. / Не удалось сохранить настройки распознавания. Проверьте свободное место и доступ к папке."); }
  }
  function persist() {
    const data = JSON.stringify({ job });
    const next = writes.then(async () => { await mkdir(profile, { recursive: true }); await writeFileAtomic(filename, data); });
    writes = next.catch(() => {}); return next;
  }
  async function executable(/** @type {string} */ value, /** @type {string} */ binary, /** @type {string} */ message, bundled = "") {
    const candidate = value || (bundled && await stat(bundled).then(found => found.isFile(), () => false) ? bundled : Bun.which(process.platform === "win32" ? `${binary}.exe` : binary));
    try { if (!candidate || !isAbsolute(candidate) || !(await stat(candidate)).isFile()) throw new Error(); await access(candidate, constants.X_OK); return await realpath(candidate); }
    catch { throw new Error(message); }
  }
  /** @returns {Promise<{ kind: "ffmpeg" | "mpv", path: string }>} */
  async function chooseDecoder() {
    const missing = "No audio decoder found. Install mpv or ffmpeg, or enter the path of ffmpeg in Local programs. / Не найдена программа для чтения звука. Установите mpv или ffmpeg либо укажите путь к ffmpeg в «Локальные программы».";
    if (config.ffmpeg) return { kind: "ffmpeg", path: await executable(config.ffmpeg, "ffmpeg", missing) };
    const playerPath = (() => { try { return settings.read().Player.MpvPath || ""; } catch { return ""; } })();
    try { return { kind: "mpv", path: await executable(playerPath, "mpv", missing, bundledMpv) }; } catch { /* Try ffmpeg of PATH. */ }
    return { kind: "ffmpeg", path: await executable("", "ffmpeg", missing) };
  }
  async function execute(/** @type {ActiveTranscription} */ current) {
    const task = current.job;
    let directory;
    try {
      await persist();
      // The program and the model are checked first, so a missing model never downloads the audio for nothing.
      const whisper = await executable(config.executable, "whisper-cli", "whisper-cli was not found. Install whisper.cpp and enter its executable path. / whisper-cli не найден. Установите whisper.cpp и укажите путь к программе.", bundledWhisper);
      const decoder = await chooseDecoder();
      try { if (!config.model || !(await stat(config.model)).isFile()) throw new Error(); await access(config.model, constants.R_OK); }
      catch { throw new Error("Download a model from the list or enter the path of a local whisper.cpp model (.bin). / Скачайте модель из списка или укажите путь к локальной модели whisper.cpp (.bin)."); }
      let source = await localSource(current.mediaId);
      if (!source?.path) source = await downloadFirst(current);
      if (!source?.path || !isAbsolute(source.path)) throw new Error("Transcription needs a local file. Download this recording first or open its file on this computer. / Для расшифровки нужен локальный файл. Сначала скачайте запись или откройте её файл на этом компьютере.");
      const path = await realpath(source.path);
      const original = await stat(path);
      if (!original.isFile() || !original.size || original.size > transcriptionLimits.sourceBytes) throw new Error("Choose a readable recording below 20 GB. / Выберите доступную запись размером до 20 ГБ.");
      const root = join(profile, "transcription-cache"); await mkdir(root, { recursive: true });
      if (await freeBytes(root).catch(() => Infinity) < transcriptionWaveBytes(original.size) + transcriptionReserveBytes) throw new Error(`Not enough free space for the temporary audio (about ${Math.ceil(transcriptionWaveBytes(original.size) / 1048576)} MB). Free some space and retry. / Недостаточно места для временного звука (около ${Math.ceil(transcriptionWaveBytes(original.size) / 1048576)} МБ). Освободите место и повторите.`);
      directory = await mkdtemp(join(root, "job-"));
      const wave = join(directory, "audio.wav"), output = join(directory, "transcript");
      if (current.cancelled || closed) throw new Error("cancelled");
      const decodeArgs = decoder.kind === "mpv" ? mpvDecodeArguments(path, wave) : ["-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file,pipe", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-t", String(transcriptionLimits.seconds + 1), "-y", wave];
      try { await run(decoder.path, decodeArgs, { signal: current.abort.signal, timeout: transcriptionLimits.prepareTimeoutMs }); }
      catch (error) {
        if (current.cancelled || closed) throw error;
        if (await freeBytes(root).catch(() => Infinity) < transcriptionReserveBytes) throw new Error("The disk became full while preparing the audio. Free some space and retry. / Диск заполнился при подготовке звука. Освободите место и повторите.");
        throw new Error(`${decoder.kind} cannot read the audio of this file. Check that the file plays, or enter the path of ffmpeg in Local programs. / ${decoder.kind} не может прочитать звук этого файла. Проверьте, что файл воспроизводится, или укажите путь к ffmpeg в «Локальные программы».`);
      }
      if (!(await stat(wave).then(facts => facts.size > 44, () => false))) throw new Error("This file has no audio to transcribe. Choose a recording with sound. / В этом файле нет звука для распознавания. Выберите запись со звуком.");
      if ((await stat(wave)).size > transcriptionLimits.seconds * 32000 + 1024) throw new Error("Choose a recording shorter than six hours. / Выберите запись короче шести часов.");
      if (current.cancelled || closed) throw new Error("cancelled");
      task.phase = "transcribing"; await persist();
      let progressBuffer = "";
      await run(whisper, transcriptionArguments(config, wave, output), { signal: current.abort.signal, timeout: transcriptionLimits.runTimeoutMs, output: (/** @type {string} */ chunk) => { progressBuffer = (progressBuffer + chunk).slice(-1024); const percent = transcriptionProgress(progressBuffer); if (percent !== null && task.id === current.id) task.percent = Math.max(task.percent, percent); } });
      if (current.cancelled || closed) throw new Error("cancelled");
      const produced = join(directory, "transcript.vtt");
      if ((await stat(produced)).size > transcriptionLimits.outputBytes) throw new Error("The transcript exceeds 1 MB. Transcribe a shorter recording. / Расшифровка превышает 1 МБ. Выберите более короткую запись.");
      const value = transcriptionText(await readFile(produced, "utf8"), current.mediaId, config.language);
      const latest = await stat(path), binding = await localSource(current.mediaId);
      if (owner.generation() !== current.generation || binding?.path !== source.path || latest.size !== original.size || latest.mtimeMs !== original.mtimeMs) throw new Error("The library or source file changed during transcription. Review the file and start again. / Библиотека или исходный файл изменились во время распознавания. Проверьте файл и запустите заново.");
      task.phase = "saving"; await persist();
      const record = await owner.saveResult(current.mediaId, value, current.generation, {mediaId:current.mediaId,path:source.path,file:source.file??null});
      task.phase = "complete"; task.percent = 100; task.recordId = record.id;
    } catch (error) {
      task.phase = current.cancelled || closed ? "cancelled" : "failed";
      task.error = current.cancelled || closed ? "" : errorFacts(error).message?.includes(" / ") ? errorFacts(error).message : errorFacts(error).code === "changed" ? "The library changed. Start transcription again for the current recording. / Библиотека изменилась. Запустите распознавание для нужной записи заново." : "Cannot transcribe this file. Check whisper.cpp, its model, language, ffmpeg and free disk space, then retry. / Не удалось распознать файл. Проверьте whisper.cpp, модель, язык, ffmpeg и свободное место, затем повторите попытку.";
    } finally {
      if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
      await persist().catch(() => { task.phase = "failed"; task.error = "Cannot save transcription state. Check free space and folder access. / Не удалось сохранить состояние распознавания. Проверьте свободное место и доступ к папке."; });
      if (active === current) active = null;
    }
  }
  return {
    snapshot,
    async command(/** @type {unknown} */ command) {
      if (!validTranscriptionCommand(command)) throw new Error("Use local executable/model paths and a language such as ru, en or auto. / Укажите локальные пути к программе и модели и язык, например ru, en или auto.");
      if (closed) throw new Error("Reopen Shravanam before transcribing. / Откройте Shravanam заново перед распознаванием.");
      if (command.type === "configure") {
        if (active) throw new Error("Wait for transcription to finish or cancel it before changing settings. / Дождитесь завершения распознавания либо отмените его перед изменением настроек.");
        await saveConfig(structuredClone(command.config));
      } else if (command.type === "download-model") {
        if (active) throw new Error(modelErrors.busy);
        void models.start(command.file, async path => { if (!active && !closed) await saveConfig({ ...config, model: path }); });
      } else if (command.type === "probe-model-url") {
        probing?.abort(); const controller = probing = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        try { return { ...snapshot(), probe: await models.probeUrl(command.url, controller.signal) }; }
        catch (error) { throw controller.signal.aborted && probing === controller ? new Error(modelErrors.network) : error; }
        finally { clearTimeout(timer); if (probing === controller) probing = null; }
      } else if (command.type === "download-model-url") {
        if (active) throw new Error(modelErrors.busy);
        void models.startUrl(command.url, trialRun, async path => { if (!active && !closed) await saveConfig({ ...config, model: path }); });
      } else if (command.type === "use-custom-model") {
        if (active) throw new Error(modelErrors.busy);
        if (!models.custom().some(item => item.file === command.file)) throw new Error(modelUrlErrors.address);
        await saveConfig({ ...config, model: models.customPath(command.file) });
      } else if (command.type === "delete-custom-model") {
        const path = models.customPath(command.file);
        if (active && config.model === path) throw new Error(modelErrors.busy);
        await models.removeCustom(command.file);
        if (config.model === path) await saveConfig({ ...config, model: "" });
      } else if (command.type === "cancel-model-download") models.cancel();
      else if (command.type === "delete-model") {
        const path = models.path(command.file);
        if (active && config.model === path) throw new Error(modelErrors.busy);
        await models.remove(command.file);
        if (config.model === path) await saveConfig({ ...config, model: "" });
      } else if (command.type === "start") {
        if (active) throw new Error("Another transcription is active. Wait or cancel it first. / Другая расшифровка ещё выполняется. Дождитесь её завершения или отмените.");
        job = { id: ++sequence, mediaId: command.mediaId, phase: "preparing", percent: 0, error: "" };
        /** @type {ActiveTranscription} */
        const current = { id: job.id, mediaId: job.mediaId, generation: owner.generation(), abort: new AbortController(), cancelled: false, done: null, job };
        active = current; audioFailed = null;
        current.done = execute(current);
      } else if (command.type === "cancel" && active && active.job.phase !== "saving") { active.cancelled = true; active.abort.abort(); }
      return snapshot();
    },
    async close() { closed = true; trialAbort.abort(); models.close(); if (active) { active.cancelled = true; active.abort.abort(); await active.done; } await writes; },
    terminate() { closed = true; trialAbort.abort(); models.close(); if (active) { active.cancelled = true; active.abort.abort(); } },
  };
}

import { spawn } from "node:child_process";
import { access, copyFile, mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { basename, extname, isAbsolute, join, resolve } from "node:path";
import { createConfigFile } from "./config-file.js";
import { findFfmpeg } from "./downloads.js";
import { chooseSystemSave } from "./system-file-picker.js";
import { runTranscriptionProcess } from "./transcription.js";
import { clipArguments, clipErrors, clipLimits, clipProgress, createPeaks, prepareClip, validClipCommand } from "../src/clip.ts";
import { transcriptionWaitStep } from "../src/transcription.ts";
import { errorFacts } from "./error-facts.js";

/**
 * Reads the loudness of a part of a local file with ffmpeg into bounded memory.
 * @param {string} executable @param {string} source @param {number} start @param {number} end @param {AbortSignal} signal
 * @returns {Promise<number[]>}
 */
function readPeaks(executable, source, start, end, signal) {
  const rate = clipLimits.waveformRate, meter = createPeaks(Math.ceil((end - start) * rate));
  const args = ["-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file,pipe", "-ss", String(start), "-t", String(end - start), "-i", source, "-map", "0:a:0", "-ac", "1", "-ar", String(rate), "-f", "s16le", "pipe:1"];
  return new Promise((resolvePeaks, reject) => {
    const child = spawn(executable, args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true, signal, timeout: 60000 });
    let rest = Buffer.alloc(0);
    child.stdout.on("data", chunk => {
      const bytes = rest.length ? Buffer.concat([rest, chunk]) : chunk, even = bytes.length - bytes.length % 2;
      for (let offset = 0; offset < even; offset += 2) meter.add(bytes.readInt16LE(offset) / 32768);
      rest = Buffer.from(bytes.subarray(even));
    });
    child.once("error", reject);
    child.once("close", code => { if (code === 0) resolvePeaks(meter.peaks); else reject(new Error("waveform")); });
  });
}

/**
 * Saves a part of a recording as its own audio file (../src/clip.ts). One clip at a time: it finds the local audio or downloads it first, asks for the place with the system save window,
 * makes the file in a private folder and copies the finished file to the chosen place. Paths never go to the interface.
 * @param {string} profile
 * @param {any} owner
 * @param {{ chooseSave?: typeof chooseSystemSave, ffmpeg?: () => Promise<string>, run?: typeof runTranscriptionProcess }} dependencies
 */
export async function createClipper(profile, owner, dependencies = {}) {
  const root = join(profile, "clip-cache"), chooseSave = dependencies.chooseSave ?? chooseSystemSave, run = dependencies.run ?? runTranscriptionProcess;
  // A stop of the program in the middle of a clip can leave its temporary file.
  await rm(root, { recursive: true, force: true }).catch(() => {});
  /** @type {import("../src/clip").ClipJob | null} */
  let job = null;
  /** @type {{ abort: AbortController, done: Promise<void> | null } | null} */
  let active = null;
  /** @type {AbortController | null} */
  let reading = null;
  let sequence = 0, closed = false;
  const snapshot = () => structuredClone({ job });
  const ffmpeg = dependencies.ffmpeg ?? (async () => {
    const selected = createConfigFile(profile).read().Transcription.Ffmpeg;
    try { if (selected) { await access(selected, constants.X_OK); return selected; } return await findFfmpeg(); }
    catch { throw new Error("Saving a clip needs ffmpeg. Install it and add it to PATH, then press Save again. / Для сохранения клипа нужен ffmpeg. Установите его и добавьте в PATH, затем снова нажмите «Сохранить»."); }
  });
  /** @param {string} mediaId @returns {Promise<string | null>} */
  async function localPath(mediaId) {
    const path = (await owner.resolveMedia(mediaId))?.path ?? await owner.localCopy(mediaId);
    return path && isAbsolute(path) ? realpath(path).catch(() => null) : null;
  }
  /** The press on Save is the consent to download the audio, as for transcription. @param {string} mediaId @param {AbortSignal} signal */
  async function downloaded(mediaId, signal) {
    const url = await owner.downloadAudio(mediaId);
    if (!url) throw new Error(clipErrors.file);
    for (;;) {
      signal.throwIfAborted();
      const step = transcriptionWaitStep(owner.audioJobs(url), url);
      if (step.step === "start") return localPath(mediaId);
      if (step.step === "stop") throw new Error(clipErrors.download);
      if (job) job.percent = step.percent;
      await new Promise(resolveWait => { const timer = setTimeout(resolveWait, 1000); signal.addEventListener("abort", () => { clearTimeout(timer); resolveWait(undefined); }, { once: true }); });
    }
  }
  /** @param {import("../src/clip").ClipJob} current @param {import("../src/clip").ClipRequest} clip @param {AbortSignal} signal */
  async function save(current, clip, signal) {
    let directory = "";
    try {
      const executable = await ffmpeg(), prepared = prepareClip(owner.library(), clip);
      let source = await localPath(clip.mediaId);
      current.phase = "choosing";
      let target = await chooseSave(prepared.filename, signal);
      signal.throwIfAborted();
      if (!target) { current.phase = "cancelled"; return; }
      if (extname(target).toLowerCase() !== `.${clip.format}`) {
        target += `.${clip.format}`;
        // The system asked about replacing the typed name only, so the name with the added extension must be free.
        if (await stat(target).then(() => true, () => false)) throw new Error(`The file “${basename(target)}” already exists. Choose another name. / Файл «${basename(target)}» уже есть. Выберите другое имя.`);
      }
      if (!source) { current.phase = "downloading"; source = await downloaded(clip.mediaId, signal); }
      if (!source) throw new Error(clipErrors.file);
      if (resolve(await realpath(target).catch(() => target)) === resolve(source)) throw new Error("This is the file of the recording itself. Choose another name for the clip. / Это файл самой записи. Выберите для клипа другое имя.");
      current.phase = "saving"; current.percent = 0;
      await mkdir(root, { recursive: true });
      directory = await mkdtemp(join(root, "job-"));
      const metadata = join(directory, "metadata.txt"), output = join(directory, `clip.${clip.format}`), cover = prepared.cover ? join(directory, prepared.cover.mime === "image/png" ? "cover.png" : "cover.jpg") : null;
      await writeFile(metadata, prepared.metadata);
      if (cover && prepared.cover) await writeFile(cover, Buffer.from(prepared.cover.base64, "base64"));
      let progress = "";
      await run(executable, clipArguments(prepared, { source, metadata, cover, output }), { signal, timeout: clipLimits.timeoutMs, output: (/** @type {string} */ chunk) => { progress = (progress + chunk).slice(-1024); current.percent = clipProgress(progress, prepared.outputSeconds) ?? current.percent; } });
      if (!(await stat(output)).size) throw new Error(clipErrors.encode);
      try { await copyFile(output, target); }
      catch { throw new Error("Cannot write the clip to this folder. Check free space and access, or choose another folder. / Не удалось записать клип в эту папку. Проверьте свободное место и доступ или выберите другую папку."); }
      current.phase = "complete"; current.percent = 100; current.name = basename(target);
    } catch (error) {
      current.phase = signal.aborted ? "cancelled" : "failed";
      if (!signal.aborted) { current.error = errorFacts(error).message?.includes(" / ") ? errorFacts(error).message : clipErrors.encode; console.warn("Cannot save the clip", errorFacts(error).code ?? errorFacts(error).name ?? ""); }
    } finally { if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {}); }
  }
  return {
    /** @param {import("../src/clip").ClipCommand} command @returns {Promise<import("../src/clip").ClipState | import("../src/clip").ClipWaveform>} */
    async command(command) {
      if (!validClipCommand(command)) throw new Error(clipErrors.range);
      if (closed) throw new Error("Reopen Shravanam before saving a clip. / Откройте Shravanam заново, чтобы сохранить клип.");
      if (command.type === "waveform") {
        reading?.abort();
        const current = reading = new AbortController(), source = await localPath(command.mediaId);
        if (!source) return { local: false, peaks: [] };
        // The picture of the sound is only a help: without ffmpeg or for an unreadable part the window works without it.
        try { return { local: true, peaks: await readPeaks(await ffmpeg(), source, command.start, command.end, current.signal) }; }
        catch { return { local: true, peaks: [] }; }
      }
      if (command.type === "cancel") active?.abort.abort();
      if (command.type === "start") {
        if (active) throw new Error(clipErrors.busy);
        const current = active = { abort: new AbortController(), done: /** @type {Promise<void> | null} */ (null) };
        job = { id: ++sequence, mediaId: command.clip.mediaId, phase: "choosing", percent: null, error: "", name: "" };
        current.done = save(job, command.clip, current.abort.signal).finally(() => { active = null; });
      }
      return snapshot();
    },
    async close() { closed = true; reading?.abort(); active?.abort.abort(); await active?.done; },
    terminate() { closed = true; reading?.abort(); active?.abort.abort(); },
  };
}

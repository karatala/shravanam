import { spawn } from "node:child_process";
import { compileAudioEffects, defaultAudioEffects, PcmAudioEffects } from "../src/audio-effects.ts";

// Decode only the selected interval into bounded memory. No temporary file, upload or playback change.
/** @param {{ executable?: string, spawn?: typeof spawn }} [dependencies] */
export function measureRecordingNoise(/** @type {string} */ source, /** @type {string[]} */ headers, /** @type {number} */ start, /** @type {number} */ end, /** @type {AbortSignal | undefined} */ signal, dependencies = {}) {
  const executable = dependencies.executable ?? Bun.which("ffmpeg");
  if (!executable) throw new Error("Noise measurement needs ffmpeg. Install it and add it to PATH, then retry. / Для измерения шума нужен ffmpeg. Установите его и добавьте в PATH, затем повторите.");
  const sampleRate = 24000, samples = Math.round((end - start) * sampleRate), maximum = 30 * sampleRate * 8;
  if (!source || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || samples < sampleRate / 10 || samples > 30 * sampleRate) throw new Error("Choose a noise fragment between 0.1 and 30 seconds. / Выберите фрагмент шума длительностью от 0,1 до 30 секунд.");
  const args = ["-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file,http,https,tcp,tls,crypto,pipe", "-rw_timeout", "15000000", ...(/^https?:/.test(source) && headers.length ? ["-headers", headers.join("\r\n") + "\r\n"] : []), "-ss", String(start), "-i", source, "-t", String(end - start), "-vn", "-ac", "2", "-ar", String(sampleRate), "-f", "f32le", "pipe:1"];
  const effect = new PcmAudioEffects(compileAudioEffects(defaultAudioEffects, sampleRate)); effect.startLearning(samples);
  return new Promise((resolve, reject) => {
    const child = (dependencies.spawn ?? spawn)(executable, args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let total = 0, remainder = Buffer.alloc(0), /** @type {Error | undefined} */ problem;
    const stop = () => { problem ??= new Error("Noise measurement cancelled. / Измерение шума отменено."); child.kill(); };
    const timer = setTimeout(() => { problem = new Error("Noise measurement timed out. Choose a shorter local fragment and retry. / Время измерения шума истекло. Выберите более короткий локальный фрагмент и повторите."); child.kill(); }, 45000);
    signal?.addEventListener("abort", stop, { once: true }); if (signal?.aborted) stop();
    child.stdout.on("data", (/** @type {Buffer} */ chunk) => {
      if (problem) return;
      total += chunk.length;
      if (total > maximum) { problem = new Error("Noise sample is too large. / Образец шума слишком большой."); child.kill(); return; }
      const bytes = remainder.length ? Buffer.concat([remainder, chunk]) : chunk, count = Math.floor(bytes.length / 8), channels = [new Float32Array(count), new Float32Array(count)];
      for (let idx = 0; idx < count; idx++) for (let channel = 0; channel < 2; channel++) { const value = bytes.readFloatLE(idx * 8 + channel * 4); if (!Number.isFinite(value)) { problem = new Error("Noise sample contains invalid audio. / В образце шума повреждён звук."); child.kill(); return; } channels[channel][idx] = Math.max(-1, Math.min(1, value)); }
      remainder = Buffer.from(bytes.subarray(count * 8)); effect.process(channels);
    });
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener("abort", stop); };
    child.once("error", () => { cleanup(); reject(new Error("Cannot start noise measurement. Check ffmpeg and retry. / Не удалось начать измерение шума. Проверьте ffmpeg и повторите.")); });
    child.once("close", (/** @type {number | null} */ code) => { cleanup(); if (problem) reject(problem); else if (code !== 0 || remainder.length || effect.learnedDb === null || !effect.learnedProfile) reject(new Error("Cannot read this noise fragment. Check access and choose a fragment inside the recording. / Не удалось прочитать фрагмент шума. Проверьте доступ и выберите фрагмент внутри записи.")); else resolve({ level: effect.learnedDb, profile: effect.learnedProfile }); });
  });
}

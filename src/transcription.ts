import { parseSubtitles } from "./timed-text";
import { modelUrlLimits, safeModelFile, type CustomModel, type ModelUrlProbe } from "./model-url";
import type { Values } from "./data/model";
import { speechModel, type ModelDownload } from "./model-catalog";

export type TranscriptionConfig = { executable: string; model: string; ffmpeg: string; language: string };
export type TranscriptionCommand = { type: "state" | "cancel" | "choose-model" | "cancel-model-download" } | { type: "configure"; config: TranscriptionConfig } | { type: "start"; mediaId: string } | { type: "download-model" | "delete-model"; file: string } | { type: "probe-model-url" | "download-model-url"; url: string } | { type: "use-custom-model" | "delete-custom-model"; file: string } | { type: "download-and-start"; mediaId: string };
export type TranscriptionJob = { id: number; mediaId: string; phase: "preparing" | "transcribing" | "saving" | "complete" | "cancelled" | "failed" | "interrupted"; percent: number; error: string; recordId?: string };
/** Android keeps a private copy of the model that the person chose, so it shows its name instead of a path. */
/** `download` is the last model download of this run; `downloaded` lists the catalog models that are on this device (src/model-catalog.ts). */
/** custom lists the own models of the computer; probe is the answer to probe-model-url only. */
/** waiting: the audio of this recording downloads first, and the transcription starts when the copy is ready (a start without a local copy, owner decision of 2026-12-28); percent is null while the size is unknown. audioFailed: that download failed or was cancelled, so the panel shows the reason and Retry. */
export type TranscriptionState = { config: TranscriptionConfig; job: TranscriptionJob | null; model?: { name: string; bytes: number } | null; download?: ModelDownload | null; downloaded?: string[]; custom?: CustomModel[]; probe?: ModelUrlProbe; waiting?: { mediaId: string; percent: number | null; /** The download or the download queue is paused. */ held?: boolean } | null; needsFile?: boolean; audioFailed?: "failed" | "cancelled" | null };
/** The refusal of a start without a local file or downloaded copy; download-and-start is its one-press answer on Android. */
export const transcriptionNeedsFile = "local-file";
type QueueJob = { status: string; request: { type: string; url?: string; audioOnly?: boolean }; bytes: number; total: number };
/**
 * The next step of a transcription that waits for the audio download of its recording: wait (with the share that arrived), start when a copy of this
 * address is ready, or stop when the download failed, was cancelled or left the queue. Any ready download of the address (audio or video) gives a
 * local copy for the native start.
 */
export function transcriptionWaitStep(jobs: readonly QueueJob[], url: string, queuePaused = false): { step: "wait"; percent: number | null; held?: true } | { step: "start" } | { step: "stop"; reason: "failed" | "cancelled" | "missing" } {
  const own = jobs.filter(job => job.request.type === "download" && job.request.url === url);
  if (own.some(job => job.status === "ready")) return { step: "start" };
  const active = own.find(job => !["failed", "cancelled"].includes(job.status));
  // held: the download or the whole queue is paused, so nothing arrives until the person continues it.
  if (active) return { step: "wait", percent: active.total > 0 ? Math.min(100, Math.floor(active.bytes * 100 / active.total)) : null, ...(active.status === "paused" || queuePaused && active.status !== "running" ? { held: true as const } : {}) };
  if (own.some(job => job.status === "failed")) return { step: "stop", reason: "failed" };
  return own.length ? { step: "stop", reason: "cancelled" } : { step: "stop", reason: "missing" };
}
/** Queue commands that put the audio download of a transcription before all other jobs and start it again when it was paused, failed, cancelled or interrupted. A running job is not stopped. */
export function transcriptionAudioFirst(jobs: readonly { id: string; status: string }[], id: string): ({ type: "resume" | "retry"; id: string } | { type: "move"; id: string; beforeId: string })[] {
  const own = jobs.find(job => job.id === id);
  if (!own || own.status === "ready") return [];
  const first = jobs.find(job => job.id !== id && job.status !== "ready" && job.status !== "cancelled") ?? jobs[0];
  return [...(own.status === "paused" ? [{ type: "resume" as const, id }] : ["failed", "cancelled", "interrupted"].includes(own.status) ? [{ type: "retry" as const, id }] : []), ...(first && first.id !== id && jobs.indexOf(first) < jobs.indexOf(own) ? [{ type: "move" as const, id, beforeId: first.id }] : [])];
}
export const transcriptionDefaults: TranscriptionConfig = { executable: "", model: "", ffmpeg: "", language: "auto" };
export const transcriptionLimits = { sourceBytes: 20 * 1024 ** 3, seconds: 6 * 60 * 60, outputBytes: 1000000, processOutputBytes: 2 * 1024 * 1024, prepareTimeoutMs: 30 * 60 * 1000, runTimeoutMs: 6 * 60 * 60 * 1000 };
/** Free space that the temporary 16 kHz mono WAV needs besides its own bytes. */
export const transcriptionReserveBytes = 64 * 1024 * 1024;
/** The largest temporary WAV of a source: at most the time limit, and a compressed source gives at most 8 times its size (32 kbit/s audio becomes 256 kbit/s PCM). */
export function transcriptionWaveBytes(sourceBytes: number) { return Math.min(sourceBytes * 8, transcriptionLimits.seconds * 32000) + 1024; }
/**
 * mpv arguments that decode the audio of a source into a 16 kHz mono 16-bit WAV for whisper.cpp, as fast as possible (encoding mode), without the
 * config, scripts and yt-dlp of the person. bitexact keeps the header to a plain RIFF/fmt/data file.
 */
export function mpvDecodeArguments(source: string, wave: string) {
  return ["--no-config", "--really-quiet", "--msg-level=all=error", "--vid=no", "--sid=no", "--ytdl=no", "--load-scripts=no", "--audio-display=no", "--ocopy-metadata=no", "--ofopts=fflags=+bitexact", "--audio-channels=mono", "--audio-samplerate=16000", `--end=${transcriptionLimits.seconds + 1}`, "--of=wav", "--oac=pcm_s16le", `--o=${wave}`, "--", source];
}
const path = (value: unknown) => typeof value === "string" && value.length <= 4096 && !/[\0\r\n]/.test(value) && (!value || /^(?:[A-Za-z]:[\\/]|\/|\\\\[^\\]+\\[^\\]+)/.test(value));
export function validTranscriptionConfig(value: unknown): value is TranscriptionConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const config = value as TranscriptionConfig;
  return Object.keys(config).sort().join(",") === "executable,ffmpeg,language,model" && path(config.executable) && path(config.model) && path(config.ffmpeg) && typeof config.language === "string" && /^(?:auto|[a-z]{2,3})$/.test(config.language);
}
export function validTranscriptionCommand(value: unknown): value is TranscriptionCommand {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const command = value as TranscriptionCommand;
  if (command.type === "state" || command.type === "cancel" || command.type === "choose-model" || command.type === "cancel-model-download") return Object.keys(command).join(",") === "type";
  if (command.type === "probe-model-url" || command.type === "download-model-url") return Object.keys(command).sort().join(",") === "type,url" && typeof command.url === "string" && command.url.length <= modelUrlLimits.urlLength && command.url.startsWith("https://");
  if (command.type === "use-custom-model" || command.type === "delete-custom-model") return Object.keys(command).sort().join(",") === "file,type" && typeof command.file === "string" && safeModelFile(command.file) === command.file;
  if (command.type === "download-model" || command.type === "delete-model") return Object.keys(command).sort().join(",") === "file,type" && typeof command.file === "string" && speechModel(command.file) !== null;
  if (command.type === "configure") return Object.keys(command).sort().join(",") === "config,type" && validTranscriptionConfig(command.config);
  return (command.type === "start" || command.type === "download-and-start") && Object.keys(command).sort().join(",") === "mediaId,type" && typeof command.mediaId === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(command.mediaId);
}
export function transcriptionArguments(config: TranscriptionConfig, input: string, output: string) {
  if (!validTranscriptionConfig(config) || !config.model) throw new Error("Choose a local whisper.cpp model file before starting. / Перед запуском выберите локальный файл модели whisper.cpp.");
  return ["-m", config.model, "-f", input, "-l", config.language, "-ovtt", "-of", output, "-pp", "-t", "4"];
}
export function transcriptionText(source: string, mediaId: string, language: string): Values["text"] {
  if (new TextEncoder().encode(source).length > transcriptionLimits.outputBytes) throw new Error("The transcript exceeds 1 MB. Transcribe a shorter recording. / Расшифровка превышает 1 МБ. Выберите более короткую запись.");
  const cues = parseSubtitles(source);
  if (!cues.some(cue => cue.text.trim())) throw new Error("No speech text was produced. Check the language and model, then retry. / Текст речи не получен. Проверьте язык и модель, затем повторите.");
  return { targetId: mediaId, role: "transcript", language: language === "auto" ? "und" : language, original: source, edited: null, cues };
}
export function transcriptionProgress(chunk: string): number | null {
  const values = [...chunk.matchAll(/(?:progress\s*=\s*|\b)(\d{1,3})\s*%/g)].map(match => Number(match[1])).filter(value => value >= 0 && value <= 100);
  return values.length ? Math.max(...values) : null;
}

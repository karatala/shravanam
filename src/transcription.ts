import { parseSubtitles } from "./timed-text";
import type { Values } from "./data/model";

export type TranscriptionConfig = { executable: string; model: string; ffmpeg: string; language: string };
export type TranscriptionCommand = { type: "state" | "cancel" | "choose-model" } | { type: "configure"; config: TranscriptionConfig } | { type: "start"; mediaId: string };
export type TranscriptionJob = { id: number; mediaId: string; phase: "preparing" | "transcribing" | "saving" | "complete" | "cancelled" | "failed" | "interrupted"; percent: number; error: string; recordId?: string };
/** Android keeps a private copy of the model that the person chose, so it shows its name instead of a path. */
export type TranscriptionState = { config: TranscriptionConfig; job: TranscriptionJob | null; model?: { name: string; bytes: number } | null };
export const transcriptionDefaults: TranscriptionConfig = { executable: "", model: "", ffmpeg: "", language: "auto" };
export const transcriptionLimits = { sourceBytes: 20 * 1024 ** 3, seconds: 6 * 60 * 60, outputBytes: 1000000, processOutputBytes: 2 * 1024 * 1024, prepareTimeoutMs: 30 * 60 * 1000, runTimeoutMs: 6 * 60 * 60 * 1000 };
const path = (value: unknown) => typeof value === "string" && value.length <= 4096 && !/[\0\r\n]/.test(value) && (!value || /^(?:[A-Za-z]:[\\/]|\/|\\\\[^\\]+\\[^\\]+)/.test(value));
export function validTranscriptionConfig(value: unknown): value is TranscriptionConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const config = value as TranscriptionConfig;
  return Object.keys(config).sort().join(",") === "executable,ffmpeg,language,model" && path(config.executable) && path(config.model) && path(config.ffmpeg) && typeof config.language === "string" && /^(?:auto|[a-z]{2,3})$/.test(config.language);
}
export function validTranscriptionCommand(value: unknown): value is TranscriptionCommand {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const command = value as TranscriptionCommand;
  if (command.type === "state" || command.type === "cancel" || command.type === "choose-model") return Object.keys(command).join(",") === "type";
  if (command.type === "configure") return Object.keys(command).sort().join(",") === "config,type" && validTranscriptionConfig(command.config);
  return command.type === "start" && Object.keys(command).sort().join(",") === "mediaId,type" && typeof command.mediaId === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(command.mediaId);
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

import { registerPlugin } from "@capacitor/core";
import { timedMethods } from "./timing-log";
import type { FileIdentity } from "./data/model";
import type { LocalChapter } from "./local-chapters";
import type { TranscriptionJob, TranscriptionState } from "./transcription";
/** A finished job has its WebVTT text until the interface saves it and calls transcriptionFinish. */
export type AndroidTranscriptionState = TranscriptionState & { job: (TranscriptionJob & { transcript?: string; language?: string }) | null };
interface MediaTools {
  captionPreferences(options: { languages: string[] }): Promise<{ languages: string[] }>;
  chapterMetadata(options: { key: string; requestId: string }): Promise<{ key: string; file?: FileIdentity; chapters: LocalChapter[] }>;
  cancelChapterMetadata(options: { requestId: string }): Promise<void>;
  /** Sizes of the application data, see storage-usage.ts. */
  storageUsage(): Promise<unknown>;
  transcriptionState(): Promise<AndroidTranscriptionState>;
  transcriptionConfigure(options: { language: string }): Promise<AndroidTranscriptionState>;
  transcriptionChooseModel(): Promise<AndroidTranscriptionState>;
  transcriptionDownloadModel(options: { file: string; bytes: number; sha256: string }): Promise<AndroidTranscriptionState>;
  /** list: the text of a public file list; else the size (null when unknown) and SHA-256 ("" when unknown) of one model file after its first-bytes check. */
  transcriptionProbeModelUrl(options: { url: string; list?: boolean }): Promise<{ text?: string; bytes?: number | null; sha256?: string }>;
  transcriptionDownloadModelUrl(options: { url: string; file: string }): Promise<AndroidTranscriptionState>;
  transcriptionCancelModelDownload(): Promise<AndroidTranscriptionState>;
  transcriptionDeleteModel(options: { file: string }): Promise<AndroidTranscriptionState>;
  transcriptionStart(options: { mediaId: string; key?: string; url?: string }): Promise<AndroidTranscriptionState>;
  transcriptionCancel(): Promise<AndroidTranscriptionState>;
  transcriptionFinish(options: { id: number; recordId?: string; error?: string }): Promise<AndroidTranscriptionState>;
}
export const androidMediaTools = timedMethods("android", registerPlugin<MediaTools>("ShravanamMediaTools"));

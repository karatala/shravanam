import { registerPlugin } from "@capacitor/core";
import type { FileIdentity } from "./data/model";
import type { LocalChapter } from "./local-chapters";
import type { TranscriptionJob, TranscriptionState } from "./transcription";
/** A finished job has its WebVTT text until the interface saves it and calls transcriptionFinish. */
export type AndroidTranscriptionState = TranscriptionState & { job: (TranscriptionJob & { transcript?: string; language?: string }) | null };
interface MediaTools {
  captionPreferences(options: { languages: string[] }): Promise<{ languages: string[] }>;
  chapterMetadata(options: { key: string; requestId: string }): Promise<{ key: string; file?: FileIdentity; chapters: LocalChapter[] }>;
  cancelChapterMetadata(options: { requestId: string }): Promise<void>;
  transcriptionState(): Promise<AndroidTranscriptionState>;
  transcriptionConfigure(options: { language: string }): Promise<AndroidTranscriptionState>;
  transcriptionChooseModel(): Promise<AndroidTranscriptionState>;
  transcriptionDownloadModel(options: { file: string; bytes: number; sha256: string }): Promise<AndroidTranscriptionState>;
  transcriptionCancelModelDownload(): Promise<AndroidTranscriptionState>;
  transcriptionDeleteModel(options: { file: string }): Promise<AndroidTranscriptionState>;
  transcriptionStart(options: { mediaId: string; key?: string; url?: string }): Promise<AndroidTranscriptionState>;
  transcriptionCancel(): Promise<AndroidTranscriptionState>;
  transcriptionFinish(options: { id: number; recordId?: string; error?: string }): Promise<AndroidTranscriptionState>;
}
export const androidMediaTools = registerPlugin<MediaTools>("ShravanamMediaTools");

import { registerPlugin } from "@capacitor/core";
import type { FileIdentity } from "./data/model";
import type { LocalChapter } from "./local-chapters";
interface MediaTools {
  captionPreferences(options: { languages: string[] }): Promise<{ languages: string[] }>;
  chapterMetadata(options: { key: string; requestId: string }): Promise<{ key: string; file?: FileIdentity; chapters: LocalChapter[] }>;
  cancelChapterMetadata(options: { requestId: string }): Promise<void>;
}
export const androidMediaTools = registerPlugin<MediaTools>("ShravanamMediaTools");

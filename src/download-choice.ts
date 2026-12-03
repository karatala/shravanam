import { sourceToolbar } from "./source-toolbar";
import { canonicalTransferUrl } from "./transfer-queue";
import type { DownloadPreview } from "./sources";
import type { DownloadStatus } from "./offline-downloads";

export type DownloadChoice = { audioOnly: boolean; quality: number };
export const downloadChoiceKey = "shravanam-download-choice";
export const defaultDownloadChoice: DownloadChoice = { audioOnly: sourceToolbar.defaultAudioOnly, quality: sourceToolbar.defaultQuality };
export function validDownloadChoice(value: unknown): value is DownloadChoice {
  return !!value && typeof value === "object" && !Array.isArray(value) && typeof (value as DownloadChoice).audioOnly === "boolean" && sourceToolbar.qualities.some(quality => quality === (value as DownloadChoice).quality);
}
export function readDownloadChoice(storage: Pick<Storage, "getItem"> | null): DownloadChoice {
  try { const saved = JSON.parse(storage?.getItem(downloadChoiceKey) ?? "null"); return validDownloadChoice(saved) ? { audioOnly: saved.audioOnly, quality: saved.quality } : { ...defaultDownloadChoice }; }
  catch { return { ...defaultDownloadChoice }; }
}
export function saveDownloadChoice(value: DownloadChoice, storage: Pick<Storage, "setItem"> | null) {
  if (!validDownloadChoice(value)) return;
  try { storage?.setItem(downloadChoiceKey, JSON.stringify(value)); } catch { /* The current session keeps the selected format. */ }
}
export function browserDownloadUrl(value: string): string | null { try { return canonicalTransferUrl(value); } catch { return null; } }
export function matchingDownload<Value extends Pick<DownloadStatus, "url" | "audioOnly" | "quality">>(value: Value | undefined, url: string | null, choice: DownloadChoice): value is Value {
  return !!value && !!url && browserDownloadUrl(value.url) === url && value.audioOnly === choice.audioOnly && (choice.audioOnly || value.quality === choice.quality);
}
export function matchingDownloadPreview(value: DownloadPreview | undefined, url: string | null, choice: DownloadChoice): value is DownloadPreview {
  return matchingDownload(value, url, choice);
}

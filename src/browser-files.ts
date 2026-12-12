import { pickBrowserFiles as pickFiles } from "@karatala/karatala-ts/browser-files";
import { mediaExtensions } from "./playback";
export { droppedBrowserFiles, type BrowserFileHandle } from "@karatala/karatala-ts/browser-files";
export type { BrowserPickedFile as BrowserMediaFile } from "@karatala/karatala-ts/browser-files";

export function pickBrowserFiles(multiple = true) {
  return pickFiles({ multiple, types: [{ description: "Audio / Video", accept: { "application/octet-stream": mediaExtensions.map(extension => `.${extension}`) } }] });
}

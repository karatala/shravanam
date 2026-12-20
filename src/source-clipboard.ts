import { Capacitor, ExceptionCode } from "@capacitor/core";
import { androidPlayer } from "./android-player";

function missingNativeMethod(problem: unknown) {
  return problem instanceof Error && "code" in problem && problem.code === ExceptionCode.Unimplemented;
}

export async function readSourceClipboard() {
  if (Capacitor.getPlatform() === "android") {
    try { return (await androidPlayer.readSourceClipboard()).text; }
    catch (problem) { if (!missingNativeMethod(problem)) throw problem; }
  }
  return (await navigator.clipboard.readText()).trim();
}

/** The first web link in copied text. Share menus often add a title before the link. A link without https:// is completed. */
export function linkInText(value: string): string | null {
  const copied = value.trim();
  const link = /https?:\/\/[^\s<>"'«»]+/i.exec(copied)?.[0].replace(/[),.;!]+$/, "") ?? (/^(?:[\w-]+\.)+[a-z]{2,}\/\S+$/i.test(copied) ? `https://${copied}` : "");
  return link && link.length <= 2048 ? link : null;
}

/** Reads one link for the Add popups. The copied text stays out of the message, because it can be private. */
export async function readClipboardLink() {
  let copied: string;
  try { copied = await readSourceClipboard(); }
  catch { throw new Error("Cannot read the clipboard. Allow clipboard access, or paste the link into the field. / Не удалось прочитать буфер обмена. Разрешите доступ к буферу или вставьте ссылку в поле."); }
  const link = linkInText(copied);
  if (!link) throw new Error("The clipboard has no link. Copy an address, for example https://youtu.be/jNQXAC9IVRw, and press Paste again. / В буфере обмена нет ссылки. Скопируйте адрес, например https://youtu.be/jNQXAC9IVRw, и нажмите «Вставить» снова.");
  return link;
}

export async function copySourceLink(url: string) {
  if (Capacitor.getPlatform() === "android") {
    try { await androidPlayer.copySourceLink({ url }); return; }
    catch (problem) { if (!missingNativeMethod(problem)) throw problem; }
  }
  await navigator.clipboard.writeText(url);
}

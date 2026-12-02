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

export async function copySourceLink(url: string) {
  if (Capacitor.getPlatform() === "android") {
    try { await androidPlayer.copySourceLink({ url }); return; }
    catch (problem) { if (!missingNativeMethod(problem)) throw problem; }
  }
  await navigator.clipboard.writeText(url);
}

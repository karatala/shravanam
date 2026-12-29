import { mount, unmount } from "svelte";
import { actionName, timed } from "./timing-log";
import type { LibraryEncryptionRequest, LibraryEncryptionState } from "./library-encryption";

/** The desktop host opens a library that an earlier version encrypted. Other platforms have no such library. */
export const requestLibraryEncryption = (body: LibraryEncryptionRequest): Promise<LibraryEncryptionState> => timed(actionName("encryption", body), () => sendRequest(body));
async function sendRequest(body: LibraryEncryptionRequest): Promise<LibraryEncryptionState> {
  if (window.shravanamDesktop?.encryptionRequest) return window.shravanamDesktop.encryptionRequest(body);
  const response = await fetch("/__player", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${window.shravanamBunHost!.token}` }, body: JSON.stringify({ method: "encryption", request: body }), cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { code: result.code });
  return result;
}

/**
 * Runs before the application reads the library. A library of an earlier version that is encrypted asks for its password here, and a library that another running Shravanam uses shows the reason.
 * The host does not start the player before this ends, so the application is loaded only after it.
 */
export async function openLibraryEncryption(): Promise<void> {
  if (!window.shravanamDesktop?.encryptionRequest && !window.shravanamBunHost) return;
  let initial: LibraryEncryptionState | null = null, stopped = "";
  // Another failed request must not stop the application: it shows its own errors.
  try { initial = await requestLibraryEncryption({ type: "state" }); }
  catch (error) { if ((error as { code?: string }).code !== "profile-in-use") return; stopped = (error as Error).message; }
  if (initial?.status === "open") return;
  const { default: Start } = await import("./LibraryEncryptionStart.svelte");
  const host = document.createElement("div");
  // The question comes before the application, so it must be above the startup screen.
  host.style.cssText = "position:fixed;inset:0;z-index:10001";
  host.className = "app-shell";
  document.body.append(host);
  let start: ReturnType<typeof Start> | undefined;
  try { await new Promise<void>(resolve => { start = mount(Start, { target: host, props: { initial, stopped, ondone: resolve } }); }); }
  finally { if (start) await unmount(start); host.remove(); }
}

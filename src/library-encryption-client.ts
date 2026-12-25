import { mount, unmount } from "svelte";
import type { LibraryEncryptionReply, LibraryEncryptionRequest, LibraryEncryptionState } from "./library-encryption";

/**
 * Library encryption exists only where the desktop host owns the library files: the desktop window and the page of the local Bun host.
 * The standalone browser version has none: its key file would lie beside the data in the same browser storage. Android has none yet.
 */
export const libraryEncryption = {
  available: () => Boolean(window.shravanamDesktop?.encryptionRequest || window.shravanamBunHost),
  async request(body: LibraryEncryptionRequest): Promise<LibraryEncryptionReply> {
    if (window.shravanamDesktop?.encryptionRequest) return window.shravanamDesktop.encryptionRequest(body);
    const response = await fetch("/__player", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${window.shravanamBunHost!.token}` }, body: JSON.stringify({ method: "encryption", request: body }), cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  },
};

/** True when the host can open the library now. */
export const libraryOpen = (state: LibraryEncryptionState) => state.status === "off" || state.status === "unlocked";

/**
 * Runs before the application reads the library. A new installation selects between an encrypted and a plain library; a locked library asks for the password.
 * The host does not start the player before this ends, so the application is loaded only after it.
 */
export async function openLibraryEncryption(): Promise<void> {
  if (!libraryEncryption.available()) return;
  let state: LibraryEncryptionState;
  // A host without this function, or a failed request, must not stop the application.
  try { state = await libraryEncryption.request({ type: "state" }); } catch { return; }
  if (typeof state?.status !== "string" || libraryOpen(state) && !state.offer) return;
  // The source browser toolbar is a second view of the same host. The choice of a new installation belongs to the main window.
  if (libraryOpen(state) && new URLSearchParams(location.search).get("tool") === "sources") return;
  const { default: Start } = await import("./LibraryEncryptionStart.svelte");
  const host = document.createElement("div");
  // The question comes before the application, so it must be above the startup screen.
  host.style.cssText = "position:fixed;inset:0;z-index:10001";
  host.className = "app-shell";
  document.body.append(host);
  let start: ReturnType<typeof Start> | undefined;
  try { await new Promise<void>(resolve => { start = mount(Start, { target: host, props: { initial: state, ondone: resolve } }); }); }
  finally { if (start) await unmount(start); host.remove(); }
}

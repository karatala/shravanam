import { Capacitor, registerPlugin } from "@capacitor/core";
import type { DataFolderState, FolderRequest } from "./data/folder-sync";
import type { ExchangeCommand, ExchangeReply } from "./library-exchange";
const androidFolder = registerPlugin<{ state(): Promise<DataFolderState>; choose(): Promise<DataFolderState>; dismissSetup(): Promise<DataFolderState>; disconnect(): Promise<DataFolderState>; exchange(options: { command: ExchangeCommand }): Promise<ExchangeReply> }>("ShravanamFolder");
async function request(request: FolderRequest): Promise<any> {
  if (Capacitor.getPlatform() === "android") {
    if (request.type === "dismiss") return androidFolder.dismissSetup();
    if (request.type === "exchange") return androidFolder.exchange({ command: request.command });
    if (request.type === "state" || request.type === "choose" || request.type === "disconnect") return androidFolder[request.type]();
    throw new Error("The Android app has no such folder request.");
  }
  if (window.shravanamDesktop?.dataFolderRequest) return window.shravanamDesktop.dataFolderRequest(request);
  if (window.shravanamBunHost) {
    const response = await fetch("/__player", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${window.shravanamBunHost.token}` }, body: JSON.stringify({ method: "folder", request }), cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  }
  const { browserFolderRequest } = await import("./browser-data-folder");
  return browserFolderRequest(request);
}
/** The folder where the desktop app keeps its library and settings. Other platforms have no such path. */
export const desktopProfileFolder = { available: () => Boolean(window.shravanamDesktop?.dataFolderRequest || window.shravanamBunHost), path: async (): Promise<string> => (await request({ type: "profile" })).path, open: () => request({ type: "open-profile" }), /** Old records that did not move to the new library. It answers after the library is open, and its error tells why the library did not open. */ notMoved: (): Promise<{ count: number; reasons: Record<string, number> }> => request({ type: "not-moved" }) };
/** The exchange of the library with other devices. */
export const exchangeRequest = (command: ExchangeCommand): Promise<ExchangeReply> => request({ type: "exchange", command });
export const dataFolder = {
  async state(): Promise<DataFolderState> {
    if (Capacitor.getPlatform() === "android") {
      const { androidPlayer } = await import("./android-player");
      const state = await androidPlayer.getPlaybackState();
      if (!state.dataFolderSupported) return { supported: false, configured: false, label: null, prompted: true, available: false } as DataFolderState;
    }
    return request({ type: "state" });
  },
  choose: (): Promise<DataFolderState> => request({ type: "choose" }), dismissSetup: (): Promise<DataFolderState> => request({ type: "dismiss" }), disconnect: (): Promise<DataFolderState> => request({ type: "disconnect" }),
};

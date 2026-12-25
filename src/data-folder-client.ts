import { Capacitor, registerPlugin } from "@capacitor/core";
import type { DataFolderState, FolderBridge, FolderRequest } from "./data/folder-sync";
import type { ExchangeCommand, ExchangeReply } from "./library-exchange";
const androidFolder = registerPlugin<FolderBridge>("ShravanamFolder");
async function request(request: FolderRequest): Promise<any> {
  if(request.type === "media") return (await import("./media-folder-client")).mediaFolderRequest(request.command);
  if (Capacitor.getPlatform() === "android") {
    if (request.type === "dismiss") return androidFolder.dismissSetup();
    if (request.type === "read") return androidFolder.read({ name: request.name });
    if (request.type === "write") return androidFolder.write({ name: request.name, text: request.text });
    if (request.type === "remove") return androidFolder.remove({deviceId:request.deviceId,names:request.names});
    if (request.type === "profile" || request.type === "open-profile" || request.type === "exchange") throw new Error("Only the desktop app has this folder.");
    return androidFolder[request.type]();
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
export const desktopProfileFolder = { available: () => Boolean(window.shravanamDesktop?.dataFolderRequest || window.shravanamBunHost), path: async (): Promise<string> => (await request({ type: "profile" })).path, open: () => request({ type: "open-profile" }) };
/** The exchange of a library in shravanam.db. Only the desktop hosts have it. */
export const exchangeRequest = (command: ExchangeCommand): Promise<ExchangeReply> => request({ type: "exchange", command });
export const dataFolder: FolderBridge = {
  async state() {
    if (Capacitor.getPlatform() === "android") {
      const { androidPlayer } = await import("./android-player");
      const state = await androidPlayer.getPlaybackState();
      if (!state.dataFolderSupported) return { supported: false, configured: false, label: null, prompted: true, available: false } as DataFolderState;
    }
    return request({ type: "state" });
  },
  choose: () => request({ type: "choose" }), dismissSetup: () => request({ type: "dismiss" }), disconnect: () => request({ type: "disconnect" }), list: () => request({ type: "list" }), read: input => request({ type: "read", ...input }), write: input => request({ type: "write", ...input }),
  remove: input => request({type:"remove",...input}),
};

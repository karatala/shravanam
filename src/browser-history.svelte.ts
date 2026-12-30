import { androidPlayer } from "./android-player";
import { sourceBridge, sourceErrorText } from "./source-client";
import type { BrowserMediaVisit } from "./sources";

/** Opens the source toolbar in a browser tab; only the development interface in a browser uses it. */
export function openSourceTab(address?: string) {
  const query = new URLSearchParams({ tool: "sources", tab: "1" });
  if (address) query.set("address", address);
  window.open(`/?${query}`, "_blank", "noopener");
}

export type BrowserHistoryHost = {
  readonly android: boolean;
  /** The interface runs in a browser beside the local host, without a window of its own. */
  readonly tabs: boolean;
  /** The History page is open and this host keeps the history of its Browser. */
  readonly active: boolean;
};

/** The recordings that the person played in the Browser of the application. It reads them again when the History page opens or gets the focus. Create it while the component starts. */
export function createBrowserHistory(host: BrowserHistoryHost) {
  let browserHistory = $state.raw<BrowserMediaVisit[]>([]);
  let historyLoading = $state(false);
  let browserHistoryError = $state("");
  let retryVisitUrl = $state("");
  let historyRequest = 0;

  async function refreshBrowserHistory() {
    const request = ++historyRequest;
    historyLoading = true;
    browserHistoryError = "";
    retryVisitUrl = "";
    try {
      const visits = host.android ? (await androidPlayer.sourcePlaybackHistory()).items : (await sourceBridge()?.getState())?.browserHistory ?? [];
      if (request === historyRequest) browserHistory = visits;
    } catch (error) {
      if (request === historyRequest) browserHistoryError = sourceErrorText(error);
    } finally { if (request === historyRequest) historyLoading = false; }
  }
  $effect(() => {
    if (!host.active) return;
    const refresh = () => { if (!document.hidden) void refreshBrowserHistory(); };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      historyRequest++;
      historyLoading = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  });
  async function revisitBrowserMedia(url: string) {
    browserHistoryError = "";
    try {
      if (host.tabs) openSourceTab(url);
      else if (host.android) await androidPlayer.openBrowser({ url });
      else await sourceBridge()?.command({ type: "navigate", address: url });
    } catch (error) { retryVisitUrl = url; browserHistoryError = sourceErrorText(error); }
  }
  return { get visits() { return browserHistory; }, get loading() { return historyLoading; }, get error() { return browserHistoryError; }, open: revisitBrowserMedia, retry: () => retryVisitUrl ? revisitBrowserMedia(retryVisitUrl) : refreshBrowserHistory() };
}

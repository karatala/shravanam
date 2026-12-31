import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { playlistAddress, sourceAddress, sourceFailure, sourceNavigation, sourceNewWindow, sourceUpgradeLimit, validSourceCommand } from "../src/sources.ts";
import { youtubeSource } from "./youtube.js";
import { createSourceScripts } from "./source-scripts.js";
import { siteConfigStore } from "./site-configs.js";
import { siteSessionStore } from "./site-sessions.js";
import { createDownloads, previewDownload } from "./downloads.js";
import { chooseSystemMedia } from "./system-file-picker.js";
import { primaryRecords } from "../src/library.ts";
import { trashedRecordingIds } from "../src/recording-trash.ts";
import { feedImportCommand } from "../src/source-feeds.ts";
import { validSourceIdRules } from "../src/source-file-id.ts";
import { browserDownloadUrl } from "../src/download-choice.ts";
import { browserPlaybackProbe, sourceToolbar } from "../src/source-toolbar.ts";
import { httpFallback } from "../src/sites/https.ts";
import { nextPageModeHosts, pageModeHost, readerModeScript, validPageModeHosts } from "../src/source-page-modes.ts";
import { errorFacts } from "./error-facts.js";

/** True when the HTTPS address answers at all. Any HTTP status counts; only a failed connection, TLS error or timeout does not. */
async function httpsReachable(/** @type {string} */ url) {
  try { const response = await fetch(url, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(10000) }); await response.body?.cancel().catch(() => {}); return true; }
  catch { return false; }
}

/** @import { MediaPlayer } from "./types.d.ts" */
/** @import { SourceCommand } from "../src/sources.ts" */
/** @typedef {import("@webviewjs/webview").Application} Application */
/** @typedef {import("@webviewjs/webview").BrowserWindow} BrowserWindow */
/** The open website: its window, toolbar and page. HTTP and HTTPS hosts are known only for this session. @typedef {{ window: BrowserWindow, context: ReturnType<Application["createWebContext"]>, toolbar: import("@webviewjs/webview").Webview | null, page: import("@webviewjs/webview").Webview | null, title: string, overlay: boolean, sampledUrl?: string, sampledAt?: number, upgrades: { host: string, time: number }[], insecureHosts: Set<string>, secureHosts: Set<string> }} OpenBrowser */
/** @param {{ profile: string, origin: string, media: MediaPlayer, getApplication: () => Promise<Application>, chooseFiles?: typeof chooseSystemMedia, embedded?: { window: BrowserWindow, setActive: (active: boolean) => void }, reachable?: typeof httpsReachable }} host */
export async function createSourceBrowser({ profile, origin, media, getApplication, chooseFiles = chooseSystemMedia, embedded, reachable = httpsReachable }) {
  const scripts = await createSourceScripts(profile);
  const siteConfigs = await siteConfigStore(profile), sessions = await siteSessionStore(profile);
  const preferencesPath = join(profile, "source-preferences.json");
  let stored = /** @type {{ idRules?: unknown, browserHistory?: unknown, readerHosts?: unknown }} */ ({});
  try { stored = JSON.parse(await readFile(preferencesPath, "utf8")) ?? {}; }
  catch (error) { if (errorFacts(error).code !== "ENOENT") console.error(error); }
  // The download owner continues saved queued jobs at once, so it needs the filename rules from the start.
  let idRules = validSourceIdRules(stored.idRules) ? stored.idRules : [];
  const downloads = await createDownloads(profile, media, () => idRules);
  media.attachFeedDownloads?.((/** @type {Parameters<typeof downloads.enqueueFeed>[0]} */ download) => downloads.enqueueFeed(download));
  media.attachOwnedDownloads?.((/** @type {string[]} */ urls) => downloads.removeRecordings(urls), (/** @type {string} */ sourceId) => downloads.unfinished(sourceId));
  // A transcription of a recording without a local copy downloads its audio first (owner decision of 2026-12-28).
  media.attachTranscriptionDownloads?.({ download: (/** @type {string} */ url) => downloads.download(url, true, 720), localCopy: (/** @type {string} */ url) => downloads.localCopy(url), playableCopy: (/** @type {string} */ url, /** @type {boolean} */ audioOnly) => downloads.playableCopy(url, audioOnly), jobsOf: (/** @type {string} */ url) => downloads.jobsOf(url) });
  let browser = /** @type {OpenBrowser | null} */ (null);
  let sourceWindow = /** @type {BrowserWindow | null} */ (null);
  let opening = /** @type {Promise<void> | null} */ (null);
  let closing = false;
  let scriptQueue = Promise.resolve();
  let lastUrl = "https://www.youtube.com/";
  let picker = /** @type {AbortController | null} */ (null);
  let preview = /** @type {AbortController | null} */ (null);
  /** The last recording that the person downloaded from the open Browser. Closing Browser plays it, as on Android. @type {{ url: string, audioOnly: boolean } | null} */
  let chosen = null;
  let profileWrites = Promise.resolve();
  let browserHistory = Array.isArray(stored.browserHistory) ? stored.browserHistory.slice(0, 200) : [];
  // Sites where the person turned on reading mode in the Browser page settings.
  let readerHosts = validPageModeHosts(stored.readerHosts) ? stored.readerHosts : [];
  media.setSourceIdRules?.(idRules);
  /** @param {typeof idRules} [nextRules] */
  function savePreferences(nextRules) {
    const next = profileWrites.then(async () => {
      await writeFileAtomic(preferencesPath, JSON.stringify({ idRules: nextRules ?? idRules, browserHistory, readerHosts }));
      if (nextRules) { idRules = nextRules; media.setSourceIdRules?.(idRules); }
    });
    profileWrites = next.catch(() => {});
    return next;
  }
  function readerOn(/** @type {string} */ address) { const host = pageModeHost(address); return Boolean(host && readerHosts.includes(host)); }
  /**
   * Keeps the reading view on sites with reading mode. It runs with each toolbar state poll because a new document or a site route
   * change removes the view. The page script does nothing when the view of this address exists and waits for the page load itself.
   */
  function applyReader(/** @type {OpenBrowser | null} */ selected, /** @type {string} */ address) {
    if (selected?.page?.evaluateScript && readerOn(address)) selected.page.evaluateScript(`${readerModeScript}(true)`);
  }
  function observePlayback() {
    const selected = browser, page = selected?.page;
    // Keep site-session sign-in for configured sites current while the browser is open.
    try { sessions.capture(page); } catch { /* The page is closing; the previous sign-in stays saved. */ }
    const address = currentUrl();
    applyReader(selected, address);
    if (!selected || !page?.evaluateScriptWithCallback) return;
    if (selected.sampledUrl === address && Date.now() - (selected.sampledAt ?? 0) < 2000) return;
    selected.sampledAt = Date.now();
    selected.sampledUrl = address;
    page.evaluateScriptWithCallback(
      browserPlaybackProbe,
      (error, value) => {
        if (error || closing || browser !== selected || browser.page !== page || currentUrl() !== address) return;
        try {
          let result = JSON.parse(value);
          if (typeof result === "string") result = JSON.parse(result);
          if (!result || result.url !== address || !["audio", "video"].includes(result.kind)) return;
          const original = new URL(address);
          if (original.protocol !== "https:" || original.username || original.password) return;
          const youtube = browserDownloadUrl(address);
          original.hash = "";
          if (!youtube) {
            const query = idRules.find(rule => rule.host === original.hostname && rule.query)?.query;
            const sourceId = query ? original.searchParams.get(query) : null;
            original.search = "";
            if (query && sourceId && /^[A-Za-z0-9_-]{1,80}$/.test(sourceId)) original.searchParams.set(query, sourceId);
          }
          const url = youtube ?? original.href;
          const previous = browserHistory[0];
          if (previous?.url === url && previous.kind === result.kind && Date.now() - previous.playedAt < 60000) return;
          let thumbnail = youtube ? `https://i.ytimg.com/vi/${new URL(youtube).searchParams.get("v")}/mqdefault.jpg` : undefined;
          if (!thumbnail && result.thumbnail) {
            const image = new URL(result.thumbnail, url);
            if (image.origin === original.origin && !image.search && !image.hash && !image.username && !image.password) thumbnail = image.href;
          }
          browserHistory = [{ url, title: typeof result.title === "string" && result.title.trim() ? result.title.trim().slice(0, 300) : original.hostname, thumbnail, kind: result.kind, playedAt: Date.now() }, ...browserHistory.filter(visit => visit.url !== url || visit.kind !== result.kind)].slice(0, 200);
          void savePreferences().catch(console.error);
        } catch { /* The website did not return usable playback metadata. */ }
      },
    );
  }
  function layout() {
    if (!browser) return;
    const size = browser.window.getInnerSize(true), height = browser.overlay ? size.height : sourceToolbar.height;
    browser.toolbar?.setBounds({ x: 0, y: 0, width: size.width, height });
    browser.page?.setBounds({ x: 0, y: sourceToolbar.height, width: size.width, height: Math.max(1, size.height - sourceToolbar.height) });
  }
  function currentUrl() {
    if (browser) {
      const value = browser.page?.url();
      if (value && /^https?:\/\//.test(value) && value.length <= 2048) { if (lastUrl !== value) preview?.abort(); lastUrl = value; }
    }
    return lastUrl;
  }
  function disposeBrowser() {
    preview?.abort();
    if (!browser) return;
    picker?.abort();
    const previous = browser;
    try { sessions.capture(previous.page, true); } catch { /* Keep the previous saved sign-in. */ }
    try { currentUrl(); }
    finally {
      browser = null;
      try {
        if (!embedded) previous.window.hide();
        try { previous.toolbar?.dispose(); } finally { previous.page?.dispose(); }
      } finally {
        try { previous.context.dispose(); } finally { embedded?.setActive(false); }
      }
    }
  }
  /** The person closes Browser: the recording that they downloaded there plays from the bytes that the running download already saved. Other ways to close Browser do not start playback. */
  function closeByPerson() {
    const next = chosen;
    chosen = null;
    disposeBrowser();
    // The interface shows a playback error from the playback state.
    if (next && !closing) void media.command({ type: "open-youtube", ...next }).catch((/** @type {any} */ error) => console.error("Cannot play the recording from Browser", error?.code ?? ""));
  }
  /**
   * Loads a plain http:// address over HTTPS. When HTTPS does not connect at all, the http:// address loads instead and its
   * host stays on HTTP for this Browser session; the toolbar shows a warning while the page is on HTTP.
   */
  async function loadUpgraded(/** @type {OpenBrowser} */ selected, /** @type {string} */ secure, /** @type {string} */ plain) {
    const host = new URL(secure).host;
    let target = secure;
    if (selected.insecureHosts.has(host)) target = plain;
    else if (!selected.secureHosts.has(host)) {
      if (await reachable(secure)) selected.secureHosts.add(host);
      else { selected.insecureHosts.add(host); target = plain; }
    }
    if (browser === selected && selected.page) selected.page.loadUrl(target);
  }
  /**
   * Allows HTTPS. A plain http:// navigation or redirect loads the same HTTPS address instead. HTTP stays allowed for a host
   * whose HTTPS does not connect, or that keeps returning to HTTP after the upgrade.
   */
  function upgradeNavigation(/** @type {OpenBrowser} */ selected, /** @type {string} */ url) {
    const decision = sourceNavigation(url);
    if (!decision) return false;
    if (!decision.upgraded) return true;
    const host = new URL(decision.url).host, now = Date.now();
    if (selected.insecureHosts.has(host)) return true;
    selected.upgrades = selected.upgrades.filter(entry => entry.host === host && now - entry.time < sourceUpgradeLimit.windowMs);
    if (selected.upgrades.length >= sourceUpgradeLimit.count) { selected.insecureHosts.add(host); return true; }
    selected.upgrades.push({ host, time: now });
    setTimeout(() => void loadUpgraded(selected, decision.url, url), 0);
    return false;
  }
  /** A new-window request opens its address in the same website view; a second window never opens. */
  function openInPage(/** @type {OpenBrowser} */ selected, /** @type {string} */ url) {
    const address = sourceNewWindow(url);
    if (!address) return false;
    const plain = /^http:\/\//i.test(url) ? url : null;
    setTimeout(() => { if (plain) void loadUpgraded(selected, address, plain); else if (browser === selected && selected.page) selected.page.loadUrl(address); }, 0);
    return false;
  }
  function createPage() {
    const selected = /** @type {OpenBrowser} */ (browser);
    selected.upgrades = [];
    selected.page = selected.window.createWebview({ url: lastUrl, child: true, x: 0, y: sourceToolbar.height, width: selected.window.getInnerSize(true).width, height: Math.max(1, selected.window.getInnerSize(true).height - sourceToolbar.height), webContext: selected.context, preload: scripts.preload(), enableDragRegionHelpers: false, navigationHandler: url => upgradeNavigation(selected, url), newWindowHandler: event => openInPage(selected, event.url ?? "") });
    selected.page.on("title-changed", ({ title }) => { if (browser === selected) selected.title = (title ?? "").slice(0, 300); });
  }
  function createToolbar() {
    const selected = /** @type {OpenBrowser} */ (browser), window = selected.window;
    selected.toolbar = window.createWebview({ url: `${origin}/?tool=sources`, child: true, transparent: true, x: 0, y: 0, width: window.getInnerSize(true).width, height: sourceToolbar.height, navigationHandler: url => { try { return new URL(url).origin === origin; } catch { return false; } }, newWindowHandler: () => false });
    selected.toolbar.expose("shravanamSources", bridge);
    selected.toolbar.expose("shravanamDesktop", { minimizeWindow() { window.setMinimized(true); return null; }, toggleMaximized() { window.setMaximized(!window.isMaximized()); return null; }, requestWindowClose() { closeByPerson(); return null; } });
  }
  function focusToolbar() { if (embedded) browser?.toolbar?.focus(); }
  async function openBrowser() {
    if (closing) throw new Error("The app is closing. Reopen Shravanam to browse. / Приложение закрывается. Откройте Shravanam снова.");
    if (browser) { browser.window.setMinimized(false); browser.window.focus(); return; }
    if (opening) return opening;
    chosen = null;
    opening = (async () => {
      const app = await getApplication();
      if (closing) return;
      if (!embedded && !sourceWindow) {
        sourceWindow = app.createBrowserWindow({ title: "Shravanam · YouTube", width: 1000, height: 800, decorations: false, resizable: true });
        sourceWindow.setMinSize(320, 360, true);
        const window = sourceWindow;
        window.on("resize", () => {
          if (browser?.window !== window) return;
          layout();
        });
        window.on("close", event => { event.preventDefault(); setImmediate(closeByPerson); });
      }
      const window = embedded?.window ?? /** @type {BrowserWindow} */ (sourceWindow);
      const context = app.createWebContext({ dataDirectory: join(profile, "source-browser") });
      browser = { window, context, toolbar: null, page: null, title: "YouTube", overlay: false, upgrades: [], insecureHosts: new Set(), secureHosts: new Set() };
      try {
        createPage();
        createToolbar();
        embedded?.setActive(true);
        window.setMinimized(false);
        window.show();
        window.focus();
        focusToolbar();
      } catch (error) { disposeBrowser(); throw error; }
    })();
    try { await opening; } finally { opening = null; }
  }
  function refreshScripts() {
    if (!browser) return;
    currentUrl();
    try {
      browser.toolbar?.dispose();
      browser.toolbar = null;
      browser.page?.dispose();
      browser.page = null;
      browser.overlay = false;
      createPage();
      createToolbar();
      focusToolbar();
    } catch (error) { disposeBrowser(); throw error; }
  }
  const bridge = {
    async getState() { observePlayback(); return { browser: { open: Boolean(browser), url: currentUrl(), title: browser?.title ?? "", insecure: Boolean(browser) && currentUrl().startsWith("http://"), reader: readerOn(currentUrl()) }, scripts: scripts.snapshot(), siteConfigs: siteConfigs.snapshot(), downloads: downloads.snapshot(), browserHistory, idRules }; },
    async command(/** @type {SourceCommand} */ command) {
      if (closing || !validSourceCommand(command)) throw new Error("Cannot use this source action. Reload Shravanam and retry. / Не удалось выполнить действие с источником. Обновите Shravanam и повторите попытку.");
      if (command.type === "open-browser") await openBrowser();
      if (command.type === "close-browser") closeByPerson();
      if (command.type === "toolbar-overlay" && browser) { browser.overlay = command.value; layout(); }
      if (command.type === "open-files") {
        if (picker) throw new Error("Finish the open file dialog first. / Сначала закройте диалог выбора файла.");
        const current = new AbortController(); picker = current;
        try { const paths = await chooseFiles(current.signal); if (!closing && !current.signal.aborted && paths.length) { const result = await media.openPaths(paths); if (result.error) throw new Error("Cannot open these files. Select a supported audio or video file and retry. / Не удалось открыть файлы. Выберите поддерживаемое аудио или видео и повторите."); } }
        finally { if (picker === current) picker = null; }
      }
      if (command.type === "navigate") {
        preview?.abort(); lastUrl = sourceAddress(command.address);
        const plain = /^\s*http:\/\//i.test(command.address) ? httpFallback(lastUrl) : null;
        if (browser && plain) await loadUpgraded(browser, lastUrl, plain); else if (browser) browser.page?.loadUrl(lastUrl); else await openBrowser();
      }
      if (command.type === "back") { preview?.abort(); browser?.page?.evaluateScript("history.back()"); }
      if (command.type === "forward") { preview?.abort(); browser?.page?.evaluateScript("history.forward()"); }
      if (command.type === "reload") { preview?.abort(); browser?.page?.reload(); }
      if (command.type === "play") {
        const url = currentUrl();
        try { youtubeSource(url); }
        catch { throw new Error("Open one YouTube video before selecting Listen or Watch. / Откройте отдельный ролик YouTube перед выбором «Слушать» или «Смотреть»."); }
        browser?.page?.evaluateScript("document.querySelectorAll('video,audio').forEach(media => media.pause())");
        const result = await media.command({ type: "open-youtube", url, audioOnly: command.audioOnly });
        if (result.error) throw new Error(sourceFailure(result.error));
      }
      if (command.type === "download") {
        const url = command.url || currentUrl();
        await downloads.download(url, command.audioOnly, command.quality);
        if (command.fromBrowser) chosen = { url, audioOnly: command.audioOnly };
      }
      if (command.type === "source-id-rules") await savePreferences(command.rules);
      if (command.type === "reader-mode") {
        const address = currentUrl(), host = pageModeHost(address);
        if (!host) throw new Error("Open a website page before turning on reading mode. / Откройте страницу сайта, затем включите режим чтения.");
        readerHosts = nextPageModeHosts(readerHosts, host, command.enabled);
        await savePreferences();
        browser?.page?.evaluateScript?.(`${readerModeScript}(${command.enabled})`);
      }
      if (command.type === "import-playlist") await media.libraryRequest({ type: "feeds", command: { ...feedImportCommand(playlistAddress(command.url) ?? command.url), ...(command.titleLanguage ? { titleLanguage: command.titleLanguage } : {}) } });
      if (command.type === "queue-playlist") {
        const { library } = await media.libraryRequest({ type: "state" });
        const records = new Map(primaryRecords(library).map(record => [record.id, record]));
        const playlist = records.get(command.id), trashed = trashedRecordingIds(library);
        const addresses = playlist?.kind === "playlist" ? playlist.value.mediaIds.flatMap(id => {
          const item = records.get(id);
          const source = item?.kind === "media" ? records.get(item.value.sourceId ?? "") : undefined;
          const url = !trashed.has(id) && source?.kind === "source" && browserDownloadUrl(source.value.url);
          return url ? [url] : [];
        }) : [];
        if (!addresses.length) throw new Error("No downloadable recordings in this playlist. / В плейлисте нет записей для скачивания.");
        const saved = new Set(downloads.snapshot().filter(item => item.status === "ready" && !item.trashedAt && item.audioOnly === command.audioOnly && (item.audioOnly || item.quality === command.quality)).map(item => browserDownloadUrl(item.url) ?? item.url));
        if (addresses.every(address => saved.has(address))) throw new Error("All recordings of this playlist are already in Downloads. / Все записи этого плейлиста уже скачаны.");
        await downloads.playlist(addresses, command.audioOnly, command.quality);
      }
      if (command.type === "preview-download") {
        preview?.abort(); const current = new AbortController(); preview = current;
        try { const downloadPreview = await previewDownload(command.url || currentUrl(), command.audioOnly, command.quality, current.signal); return { ...await bridge.getState(), downloadPreview }; }
        finally { if (preview === current) preview = null; }
      }
      if (command.type === "open-download") await downloads.open(command.id);
      if (command.type === "cancel-download") await downloads.cancel(command.id);
      if (command.type === "retry-download") await downloads.retry(command.id);
      if (command.type === "download-files") await downloads.files(command.action, command.ids);
      if (command.type === "downloads-queue") await downloads.control(command.action, command.ids, command.beforeId ?? null);
      if (command.type === "import-script" || command.type === "toggle-script") {
        const next = scriptQueue.then(async () => {
          if (command.type === "import-script") await scripts.import([{ source: command.source, name: command.name }], command.id);
          else await scripts.toggle(command.id, command.enabled);
          refreshScripts();
        });
        scriptQueue = next.catch(() => {});
        await next;
      }
      if (command.type === "import-site-config") await siteConfigs.import(command.source);
      if (command.type === "remove-site-config") await siteConfigs.remove(command.id);
      /** @type {import("../src/sources.ts").SourceState} */
      const state = await bridge.getState();
      if (command.type === "read-script") state.script = scripts.read(command.id);
      return state;
    },
  };
  embedded?.window.on("resize", layout);
  return {
    bridge,
    closeBrowser() { chosen = null; disposeBrowser(); },
    async close() {
      closing = true;
      embedded?.window.off("resize", layout);
      picker?.abort();
      media.attachFeedDownloads?.(null);
      try { await opening; await scriptQueue; disposeBrowser(); sourceWindow?.dispose(); sourceWindow = null; }
      finally { await downloads.close(); await profileWrites; }
    },
    terminate() { picker?.abort(); preview?.abort(); media.attachFeedDownloads?.(null); downloads.terminate(); },
  };
}

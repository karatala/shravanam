import { createDesktopWebUpdates } from "./web-updates.js";
import { WEB_UPDATES_ENABLED } from "../src/web-updates-switch.ts";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { createMediaPlayer } from "./media.js";
import { mediaExtensions, validPlaybackCommand } from "../src/playback.ts";
import { desktopProfile } from "./profile.js";
import { createSourceBrowser } from "./source-browser.js";
import { createDesktopTray } from "./tray.js";
import { createWindowState } from "./window-state.js";
import { libraryFailure, validLibraryRequest } from "../src/library-client.ts";
import { createSystemControls } from "./system-controls.js";
import { createDataFolder, startFolderPublishing } from "./data-folder.js";

export async function runDesktop(assets, { development = false } = {}) {
  const origin = "http://127.0.0.1:47870";
  const profile = desktopProfile();
  const sessionPath = join(profile, "open-session.json");
  const launchPaths = Bun.argv.slice(2).filter(argument => argument !== "--").map(path => resolve(path));
  async function forwardToRunningInstance() {
    try {
      const session = JSON.parse(await readFile(sessionPath, "utf8"));
      const response = await fetch(`${origin}/__open-media`, { method: "POST", headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" }, body: JSON.stringify(launchPaths), signal: AbortSignal.timeout(500) });
      return response.ok;
    } catch { return false; }
  }
  if (await forwardToRunningInstance()) return;
  const token = randomBytes(32).toString("hex");
  const pendingBatches = [launchPaths];
  let acceptPaths = paths => { pendingBatches.push(paths); };
  let focusWindow = () => {};
  let server;
  let updates;
  let updateWatchdog;
  try {
    server = Bun.serve({ hostname: "127.0.0.1", port: 47870, maxRequestBodySize: 65536, async fetch(request) {
      const url = new URL(request.url);
      if (url.origin === origin && url.pathname === "/__open-media" && request.method === "POST") {
        if (request.headers.has("Origin") || request.headers.get("Authorization") !== `Bearer ${token}`) return new Response(null, { status: 403 });
        try {
          const paths = await request.json();
          if (!Array.isArray(paths) || paths.length > 256 || paths.some(path => typeof path !== "string" || path.length > 32768 || path.includes("\0"))) return new Response(null, { status: 400 });
          acceptPaths(paths);
          focusWindow();
          return new Response(null, { status: 202 });
        } catch { return new Response(null, { status: 400 }); }
      }
      if (url.origin !== origin || !["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 403 });
      const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
      const asset = (updates?.files() ?? assets)[pathname];
      if (!asset) return new Response("Not found", { status: 404 });
      const file = Bun.file(asset);
      if (pathname === "/index.html") {
        const html = (await file.text()).replace("<head>", `<head><script>window.shravanamDesktopHost=true;window.shravanamSourceTools=${url.searchParams.get("tool") === "sources"};</script>`);
        return new Response(request.method === "HEAD" ? null : html, { headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } });
      }
      return new Response(request.method === "HEAD" ? null : file, { headers: { "Content-Type": file.type, "Cache-Control": "no-store" } });
    } });
  } catch (error) {
    if (error.code === "EADDRINUSE") {
      for (let attempt = 0; attempt < 10; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        if (await forwardToRunningInstance()) return;
      }
    }
    throw new Error("Cannot start Shravanam on port 47870. Close another Shravanam window or the app using this port, then try again.", { cause: error });
  }
  try {
    await mkdir(profile, { recursive: true, mode: 0o700 });
    const folder = await createDataFolder(profile);
    await writeFile(sessionPath, JSON.stringify({ token }), { mode: 0o600 });
    const windowState = await createWindowState(profile);
    const { Application } = await import("@webviewjs/webview");
    const app = new Application();
    const window = app.createBrowserWindow({ title: "Shravanam", width: 900, height: 700, decorations: false, resizable: true, visible: false, focused: false, alwaysOnTop: false, visibleOnAllWorkspaces: false });
    windowState.restore(window);
    const icon = await Bun.file(assets["/icons/icon-512.png"]).arrayBuffer();
    if (process.platform === "darwin") app.setDockIcon(Buffer.from(icon));
    else window.setWindowIcon(Buffer.from(icon));
    let systemControls;
    let stopFolderPublishing = async () => {};
    const mediaReady = createMediaPlayer(profile, { screenLocked: () => systemControls?.screenLocked() });
    // While web updates are shelved this stays null: the host serves only its embedded files and ignores a saved update in the profile.
    updates = await createDesktopWebUpdates(join(profile, "web-updates"), await Bun.file(assets["/app-build.json"]).json(), WEB_UPDATES_ENABLED && !development, async () => {
      const media = await mediaReady;
      if (!media.snapshot().paused || media.snapshot().loading) throw new Error("Pause playback before applying the update. / Перед обновлением поставьте воспроизведение на паузу.");
      await media.libraryRequest({type:"export"});
      const sources = await sourcesReady.catch(() => null);
      if (sources) await sources.bridge.command({type:"close-browser"});
      if (!media.snapshot().paused || media.snapshot().loading) throw new Error("Playback resumed. Pause it and retry the update. / Воспроизведение продолжилось. Поставьте его на паузу и повторите обновление.");
    });
    void mediaReady.then(media => { if (!closing) stopFolderPublishing = startFolderPublishing(folder, media); }).catch(error => console.error("Cannot start folder publication",error));
    let closing = false;
    let content = null;
    const embedded = development ? { window, setActive(active) {
      if (!content || closing) return;
      content.webview.setWebviewVisibility(!active);
      if (!active) content.webview.focus();
    } } : undefined;
    const sourcesReady = mediaReady.then(media => createSourceBrowser({ profile, origin, media, getApplication: async () => app, embedded }));
    let sources;
    void sourcesReady.then(value => { sources = value; }).catch(() => {});
    let backgroundTimer;
    let tray;
    const playbackSnapshot = media => ({ ...media.snapshot(), systemControls: systemControls?.snapshot() });
    function disposeContent() {
      const previous = content;
      content = null;
      if (!previous) return;
      try { previous.webview.dispose(); }
      finally { previous.context.dispose(); }
    }
    async function requestWindowClose() {
      if (closing) return null;
      closing = true;
      await stopFolderPublishing();
      clearImmediate(backgroundTimer);
      await windowState.flush(window);
      tray?.dispose();
      await systemControls?.close();
      try { await (await sourcesReady).close(); }
      catch (error) { console.error("Could not close sources", error); }
      try { await (await mediaReady).close(); }
      catch (error) { console.error("Could not save playback on close", error); }
      finally {
        try { disposeContent(); } catch (error) { console.error("Could not close the interface", error); }
        window.dispose(); server.stop(true); app.exit();
      }
      return null;
    }
    async function backgroundWindow(language) {
      if ((language !== undefined && !["en", "ru"].includes(language)) || closing || !await tray.ready(language)) throw new Error("Cannot run in the background: the system tray is unavailable. Keep the player window open or minimize it. / Фоновый режим недоступен: не удалось создать значок в трее. Оставьте окно плеера открытым или сверните его.");
      clearImmediate(backgroundTimer);
      backgroundTimer = setImmediate(() => {
        if (closing) return;
        if (!tray.available()) { focusWindow(); return; }
        windowState.capture(window);
        window.hide();
        try { if (embedded) sources?.closeBrowser(); disposeContent(); }
        catch (error) { console.error("Could not unload the interface", error); focusWindow(); }
        void windowState.flush(window);
      });
      return null;
    }
    const desktopBridge = {
      minimizeWindow() { window.setMinimized(true); return null; },
      toggleMaximized() { window.setMaximized(!window.isMaximized()); return null; },
      requestWindowClose,
      backgroundWindow,
      async chooseMedia() {
        const paths = window.openFileDialog({ multiple: true, title: "Open media / Открыть файлы", filters: [{ name: "Audio / Video", extensions: mediaExtensions }] });
        const media = await mediaReady;
        return paths.length ? await media.openPaths(paths) : media.snapshot();
      },
      async chooseMpv() {
        const paths = window.openFileDialog({ multiple: false, title: "Choose mpv executable / Выберите исполняемый файл mpv", ...(process.platform === "win32" ? { filters: [{ name: "Executable", extensions: ["exe"] }] } : {}) });
        return { path: paths[0] ?? null };
      },
      async getPlaybackState() { return playbackSnapshot(await mediaReady); },
      async playbackCommand(command) { const media = await mediaReady; if (!validPlaybackCommand(command)) throw new Error("Invalid playback command"); if (command.type === "system-controls") await systemControls?.configure(command.value); else await media.command(command); return playbackSnapshot(media); },
      async sleepCommand(command) { const media = await mediaReady; await media.sleepCommand(command); return playbackSnapshot(media); },
      async libraryRequest(request) {
        if (!validLibraryRequest(request)) throw new Error(libraryFailure(null));
        const media = await mediaReady;
        try { return await media.libraryRequest(request); } catch (error) { media.recordLibraryFailure?.(request, error); throw new Error(libraryFailure(error)); }
      },
      async dataFolderRequest(request) { return folder.request(request); },
      async webUpdateRequest(action) {
        if (!updates || !["ready","prepare","apply"].includes(action)) return {kind:"current"};
        const result = await updates.request(action);
        if (action === "ready") clearTimeout(updateWatchdog);
        if (action === "apply" && result.kind === "available") armUpdateWatchdog();
        return result;
      },
    };
    function armUpdateWatchdog() {
      clearTimeout(updateWatchdog);
      updateWatchdog = setTimeout(() => { void updates?.rollback().then(rolledBack => { if (rolledBack && content && !closing) content.webview.evaluateScript("location.reload()"); }).catch(error => console.error("Cannot roll back the interface update", error)); }, 60000);
    }
    function createContent() {
      if (content || closing) return;
      const context = app.createWebContext({ dataDirectory: join(profile, "webview") });
      let webview;
      try {
        const size = window.getInnerSize(true);
        webview = window.createWebview({ url: origin, child: true, x: 0, y: 0, width: size.width, height: size.height, webContext: context, enableDevtools: development, nativeFileDrop: true, navigationHandler: url => { try { return new URL(url).origin === origin; } catch { return false; } }, newWindowHandler: () => false });
        const selected = { webview, context };
        content = selected;
        const publishDrag = active => { if (content === selected) webview.evaluateScript(`window.dispatchEvent(new CustomEvent('shravanam-file-drag', { detail: ${active} }))`); };
        webview.on("drag-enter", () => publishDrag(true));
        webview.on("drag-leave", () => publishDrag(false));
        webview.on("drag-drop", event => { publishDrag(false); acceptPaths(event.paths); });
        webview.expose("shravanamDesktop", desktopBridge);
        webview.expose("shravanamSources", { async getState() { return (await sourcesReady).bridge.getState(); }, async command(command) { return (await sourcesReady).bridge.command(command); } });
        if (development) webview.openDevtools();
        if (updates) armUpdateWatchdog();
      } catch (error) {
        content = null;
        try { webview?.dispose(); } finally { context.dispose(); }
        throw error;
      }
    }
    focusWindow = () => {
      if (closing) return;
      clearImmediate(backgroundTimer);
      createContent();
      window.setMinimized(false); window.show(); window.focus();
    };
    void mediaReady.then(media => {
      if (closing) return;
      systemControls = createSystemControls({ getPlaybackState: () => media.snapshot(), command: command => media.command(command), onScreenActivity: () => media.sleepCommand({ type: "activity", kind: "screen" }), onMediaOwner: active => media.systemMediaOwner(active), onVolume: value => media.systemVolume(value), openWindow: focusWindow, profile });
      return systemControls.ready();
    }).catch(error => console.error("Could not start system media controls", error));
    window.on("resize", () => {
      windowState.schedule(window);
      if (!content) return;
      const size = window.getInnerSize(true);
      content.webview.setBounds({ x: 0, y: 0, width: size.width, height: size.height });
    });
    window.on("move", () => windowState.schedule(window));
    window.on("close", event => { event.preventDefault(); void requestWindowClose(); });
    acceptPaths = paths => {
      if (embedded && paths.length) {
        try { sources?.closeBrowser(); } catch (error) { console.error("Could not close the source browser", error); }
      }
      void mediaReady.then(media => media.openPaths(paths)).catch(error => console.error("Could not open media", error));
    };
    tray = createDesktopTray({ app, icon: Buffer.from(icon), getPlaybackState: async () => (await mediaReady).snapshot(), command: async command => (await mediaReady).command(command), openWindow: focusWindow, quit: requestWindowClose, onUnavailable: () => { if (!closing && !content) focusWindow(); } });
    createContent();
    window.show();
    windowState.schedule(window);
    for (const paths of pendingBatches) if (paths.length) acceptPaths(paths);
    if (!pendingBatches.some(paths => paths.length)) void mediaReady.then(media => media.restoreLast()).catch(error => console.error("Could not restore last media", error));
    app.on("application-close-requested", () => { void requestWindowClose(); });
    const media = await mediaReady;
    process.once("exit", () => { if (!closing) void stopFolderPublishing().catch(error=>console.error("Cannot finish folder publication",error)); systemControls?.terminate(); sources?.terminate(); media.terminate(); });
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { void requestWindowClose().finally(() => process.exit(0)); });
    app.run();
  } catch (error) {
    server.stop(true);
    throw error;
  }
}

if (import.meta.main) {
  const manifest = Bun.file("dist/asset-list.json");
  if (!await manifest.exists()) throw new Error("Cannot find the desktop web assets. Run bun run build, then bun run desktop.");
  const files = await manifest.json();
  await runDesktop(Object.fromEntries(files.map(filename => [`/${filename}`, resolve("dist", filename)])));
}

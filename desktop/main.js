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
import { createDataFolder } from "./data-folder.js";
import { createThemeFiles } from "./theme-files.js";
import { createAppLinks, isLink } from "./app-links.js";
import { createLibraryEncryption } from "./library-encryption.js";
import { createDeviceSecrets } from "./device-secret.js";
import { createLibraryExchange } from "./library-exchange.js";
import { lockProfile, oldProfiles, openLibrary } from "./library-open.js";
import { stateFolder } from "./library-tables.js";
import { showSystemMessage } from "./system-file-picker.js";
import { errorFacts } from "./error-facts.js";
/** @import { MediaPlayer } from "./types.d.ts" */

/** The start stops before a window exists, so the operating system shows the reason. The texts have the form "English / Русский". @param {string} text */
const showStartFailure = text => showSystemMessage(text.replace(" / ", "\n\n")).catch(error => console.error("Cannot show the message", error.code ?? error.name));

export async function runDesktop(/** @type {Record<string, string>} */ assets, { development = false } = {}) {
  // system-file-picker.js starts the compiled program again with this argument to show the Windows file chooser.
  if (Bun.argv.includes("--file-dialog-helper")) { const { runFileDialogHelper } = await import("@karatala/karatala-ts/file-dialog/windows"); await runFileDialogHelper(); return; }
  const origin = "http://127.0.0.1:47870";
  const profile = desktopProfile();
  const sessionPath = join(profile, "open-session.json");
  const launchPaths = Bun.argv.slice(2).filter(argument => argument !== "--").map(argument => isLink(argument) ? argument : resolve(argument));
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
  let acceptPaths = (/** @type {string[]} */ paths) => { pendingBatches.push(paths); };
  let focusWindow = () => {};
  let /** @type {ReturnType<typeof Bun.serve>} */ server;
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
      const asset = assets[pathname];
      if (!asset) return new Response("Not found", { status: 404 });
      const file = Bun.file(asset);
      if (pathname === "/index.html") {
        const html = (await file.text()).replace("<head>", `<head><script>window.shravanamDesktopHost=true;window.shravanamSourceTools=${url.searchParams.get("tool") === "sources"};</script>`);
        return new Response(request.method === "HEAD" ? null : html, { headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } });
      }
      return new Response(request.method === "HEAD" ? null : file, { headers: { "Content-Type": file.type, "Cache-Control": "no-store" } });
    } });
  } catch (error) {
    if (errorFacts(error).code === "EADDRINUSE") {
      for (let attempt = 0; attempt < 10; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        if (await forwardToRunningInstance()) return;
      }
    }
    const text = "Cannot start Shravanam on port 47870. Close another Shravanam window or the app using this port, then try again. / Не удалось запустить Shravanam на порту 47870. Закройте другое окно Shravanam или программу, которая использует этот порт, и запустите снова.";
    await showStartFailure(text);
    throw new Error(text, { cause: error });
  }
  try {
    await mkdir(profile, { recursive: true, mode: 0o700 });
    const unlockProfile = lockProfile(profile);
    const profiles = oldProfiles(profile);
    // An old encrypted library starts the player only after the person types its password in the window.
    const encryption = await createLibraryEncryption(profile, { sources: profiles, secretsOf: createDeviceSecrets });
    let libraryOpen = false;
    const libraryReady = encryption.whenOpen().then(async opened => { const tables = await openLibrary(profile, { sources: profiles, opened }); libraryOpen = true; return tables; });
    void libraryReady.catch(error => console.error("Cannot open the library", error));
    /** @type {Awaited<ReturnType<typeof createLibraryExchange>> | null} */
    let exchange = null;
    const folder = await createDataFolder(profile, undefined, undefined, () => exchange);
    await writeFile(sessionPath, JSON.stringify({ token }), { mode: 0o600 });
    const windowState = await createWindowState(profile);
    const { Application } = await import("@webviewjs/webview");
    const app = new Application();
    const window = app.createBrowserWindow({ title: "Shravanam", width: 900, height: 700, decorations: false, resizable: true, visible: false, focused: false, alwaysOnTop: false, visibleOnAllWorkspaces: false });
    windowState.restore(window);
    const icon = await Bun.file(assets["/icons/icon-512.png"]).arrayBuffer();
    if (process.platform === "darwin") app.setDockIcon(Buffer.from(icon));
    else window.setWindowIcon(Buffer.from(icon));
    let /** @type {ReturnType<typeof createSystemControls> | undefined} */ systemControls;
    const mediaReady = libraryReady.then(tables => createMediaPlayer(profile, { tables, screenLocked: () => systemControls?.screenLocked() }));
    const exchangeReady = Promise.all([libraryReady, mediaReady]).then(async ([tables, media]) => { exchange = await createLibraryExchange(profile, { tables, media, secrets: createDeviceSecrets(join(profile, stateFolder)), serverSecrets: createDeviceSecrets(join(profile, stateFolder, "webdav")) }); });
    void exchangeReady.catch(() => {});
    let closing = false;
    let content = /** @type {{ webview: import("@webviewjs/webview").Webview, context: ReturnType<typeof app.createWebContext> } | null} */ (null);
    const embedded = development ? { window, setActive(/** @type {boolean} */ active) {
      if (!content || closing) return;
      content.webview.setWebviewVisibility(!active);
      if (!active) content.webview.focus();
    } } : undefined;
    const sourcesReady = mediaReady.then(media => createSourceBrowser({ profile, origin, media, getApplication: async () => app, embedded }));
    let /** @type {Awaited<ReturnType<typeof createSourceBrowser>> | undefined} */ sources;
    void sourcesReady.then(value => { sources = value; }).catch(() => {});
    let /** @type {ReturnType<typeof setImmediate> | undefined} */ backgroundTimer;
    let /** @type {ReturnType<typeof createDesktopTray>} */ tray;
    const playbackSnapshot = (/** @type {MediaPlayer} */ media) => ({ ...media.snapshot(), systemControls: systemControls?.snapshot() });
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
      folder.close();
      await exchange?.close();
      clearImmediate(backgroundTimer);
      await windowState.flush(window);
      tray?.dispose();
      await systemControls?.close();
      // A locked library has no player and no sources yet, and they will not start: do not wait for them.
      try { if (libraryOpen) await (await sourcesReady).close(); }
      catch (error) { console.error("Could not close sources", error); }
      try { if (libraryOpen) await (await mediaReady).close(); }
      catch (error) { console.error("Could not save playback on close", error); }
      finally {
        unlockProfile();
        try { disposeContent(); } catch (error) { console.error("Could not close the interface", error); }
        window.dispose(); server.stop(true); app.exit();
      }
      return null;
    }
    async function backgroundWindow(/** @type {string | undefined} */ language) {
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
      async playbackCommand(/** @type {import("../src/playback.ts").PlaybackCommand} */ command) { const media = await mediaReady; if (!validPlaybackCommand(command)) throw new Error("Invalid playback command"); if (command.type === "system-controls") await systemControls?.configure(command.value); else await media.command(command); return playbackSnapshot(media); },
      async sleepCommand(/** @type {any} */ command) { const media = await mediaReady; await media.sleepCommand(command); return playbackSnapshot(media); },
      async libraryRequest(/** @type {unknown} */ request) {
        if (!validLibraryRequest(request)) throw new Error(libraryFailure(null));
        const media = await mediaReady;
        try { return await media.libraryRequest(request); } catch (error) { media.recordLibraryFailure?.(request, error); throw new Error(libraryFailure(error)); }
      },
      async dataFolderRequest(/** @type {any} */ request) { if (!["profile", "open-profile"].includes(request?.type)) await exchangeReady; return folder.request(request); },
      themeRequest: createThemeFiles(profile),
      appLinksRequest: createAppLinks(profile).request,
      encryptionRequest: (/** @type {any} */ request) => encryption.request(request),
    };
    function createContent() {
      if (content || closing) return;
      const context = app.createWebContext({ dataDirectory: join(profile, "webview") });
      let /** @type {import("@webviewjs/webview").Webview | undefined} */ webview;
      try {
        const size = window.getInnerSize(true);
        webview = window.createWebview({ url: origin, child: true, x: 0, y: 0, width: size.width, height: size.height, webContext: context, enableDevtools: development, nativeFileDrop: true, navigationHandler: url => { try { return new URL(url).origin === origin; } catch { return false; } }, newWindowHandler: () => false });
        const selected = { webview, context };
        content = selected;
        const publishDrag = (/** @type {boolean} */ active) => { if (content === selected) selected.webview.evaluateScript(`window.dispatchEvent(new CustomEvent('shravanam-file-drag', { detail: ${active} }))`); };
        webview.on("drag-enter", () => publishDrag(true));
        webview.on("drag-leave", () => publishDrag(false));
        webview.on("drag-drop", event => { publishDrag(false); acceptPaths(event.paths); });
        webview.expose("shravanamDesktop", desktopBridge);
        webview.expose("shravanamSources", { async getState() { return (await sourcesReady).bridge.getState(); }, async command(command) { return (await sourcesReady).bridge.command(command); } });
        if (development) webview.openDevtools();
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
      const files = paths.filter((/** @type {string} */ path) => !isLink(path)), link = paths.find(isLink);
      void mediaReady.then(async media => { if (files.length) await media.openPaths(files); if (link) await media.openLink(link); }).catch(error => console.error("Could not open media", error));
    };
    tray = createDesktopTray({ app, icon: Buffer.from(icon), getPlaybackState: async () => (await mediaReady).snapshot(), command: async command => (await mediaReady).command(command), openWindow: focusWindow, quit: requestWindowClose, onUnavailable: () => { if (!closing && !content) focusWindow(); } });
    createContent();
    window.show();
    windowState.schedule(window);
    for (const paths of pendingBatches) if (paths.length) acceptPaths(paths);
    const restored = pendingBatches.some(paths => paths.length) ? Promise.resolve() : mediaReady.then(media => media.restoreLast()).catch(error => console.error("Could not restore last media", error));
    void Promise.all([exchangeReady, restored]).then(() => { if (!closing) return exchange?.start(); }).catch(error => console.error("Cannot start the exchange with the library folder", error));
    app.on("application-close-requested", () => { void requestWindowClose(); });
    // An open library starts the player before the window loop, as before. A locked library starts it later, after the password.
    let media = libraryOpen ? await mediaReady : null;
    if (!media) void mediaReady.then(value => { media = value; }).catch(error => console.error("Cannot start the player", error));
    process.once("exit", () => { systemControls?.terminate(); sources?.terminate(); media?.terminate(); });
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { void requestWindowClose().finally(() => process.exit(0)); });
    app.run();
  } catch (error) {
    server.stop(true);
    if (errorFacts(error).code === "profile-in-use") await showStartFailure(errorFacts(error).message);
    throw error;
  }
}

if (import.meta.main) {
  const manifest = Bun.file("dist/asset-list.json");
  if (!await manifest.exists()) throw new Error("Cannot find the desktop web assets. Run bun run build, then bun run desktop.");
  const files = /** @type {string[]} */ (await manifest.json());
  await runDesktop(Object.fromEntries(files.map(filename => [`/${filename}`, resolve("dist", filename)])));
}

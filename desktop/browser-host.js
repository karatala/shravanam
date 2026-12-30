import { mkdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { desktopProfile } from "./profile.js";
import { createMediaPlayer } from "./media.js";
import { chooseSystemMedia, chooseSystemMpv } from "./system-file-picker.js";
import { validPlaybackCommand } from "../src/playback.ts";
import { validSourceCommand, sourceFailure } from "../src/sources.ts";
import { createSourceBrowser } from "./source-browser.js";
import { libraryFailure, validLibraryRequest } from "../src/library-client.ts";
import { validSleepCommand } from "../src/sleep.ts";
import { createSystemControls } from "./system-controls.js";
import { execFile } from "node:child_process";
import { createDataFolder } from "./data-folder.js";
import { validFolderRequest } from "../src/data/folder-sync.ts";
import { createThemeFiles } from "./theme-files.js";
import { createLibraryEncryption } from "./library-encryption.js";
import { createDeviceSecrets } from "./device-secret.js";
import { createLibraryExchange } from "./library-exchange.js";
import { lockProfile, oldProfiles, openLibrary } from "./library-open.js";
import { stateFolder } from "./library-tables.js";
import { join } from "node:path";
import { errorFacts } from "./error-facts.js";

/** @import { MediaPlayer } from "./types.d.ts" */
/** @param {string} origin @param {{ profile?: string, secrets?: ReturnType<typeof createDeviceSecrets>, chooseFolder?: Parameters<typeof createDataFolder>[1] }} [options] */
export function createBrowserHost(origin, options = {}) {
  const token = randomBytes(32).toString("hex");
  const profile = options.profile ?? desktopProfile();
  let unlockProfile = () => {};
  const { secrets } = options, secretsOf = secrets ? () => secrets : createDeviceSecrets, sources = oldProfiles(profile);
  // An old encrypted library starts the player only after the person types its password in the page.
  const encryptionReady = mkdir(profile, { recursive: true, mode: 0o700 }).then(() => { unlockProfile = lockProfile(profile); return createLibraryEncryption(profile, { sources, secretsOf }); });
  let libraryOpen = false;
  const libraryReady = encryptionReady.then(async encryption => { const tables = await openLibrary(profile, { sources, opened: await encryption.whenOpen() }); libraryOpen = true; return tables; });
  void libraryReady.catch(error => console.error("Cannot open the library", error));
  /** @type {Awaited<ReturnType<typeof createLibraryExchange>> | null} */
  let exchange = null;
  const folderReady = mkdir(profile, { recursive: true, mode: 0o700 }).then(() => createDataFolder(profile, options.chooseFolder, undefined, () => exchange));
  const themeFiles = createThemeFiles(profile);
  let /** @type {ReturnType<typeof createSystemControls> | undefined} */ systemControls;
  const mediaReady = libraryReady.then(tables => createMediaPlayer(profile, { tables, screenLocked: () => systemControls?.screenLocked() }));
  const exchangeReady = Promise.all([libraryReady, mediaReady]).then(async ([tables, media]) => { exchange = await createLibraryExchange(profile, { tables, media, secrets: secretsOf(join(profile, stateFolder)), serverSecrets: secrets ? undefined : createDeviceSecrets(join(profile, stateFolder, "webdav")) }); });
  let /** @type {MediaPlayer | undefined} */ mediaInstance;
  let /** @type {import("@webviewjs/webview").Application | undefined} */ application;
  let /** @type {Awaited<ReturnType<typeof createSourceBrowser>> | undefined} */ sourcesInstance;
  const playbackSnapshot = (/** @type {MediaPlayer} */ media) => ({ ...media.snapshot(), systemControls: systemControls?.snapshot() });
  const sourcesReady = mediaReady.then(media => createSourceBrowser({ profile, origin, media, embedded: undefined, async getApplication() {
    if (!application) { const { Application } = await import("@webviewjs/webview"); application = new Application(); application.run(); }
    return application;
  } }));
  void sourcesReady.then(sources => { sourcesInstance = sources; }).catch(() => {});
  const restored = mediaReady.then(media => {
    mediaInstance = media;
    if (closing) return;
    systemControls = createSystemControls({ getPlaybackState: () => media.snapshot(), command: (/** @type {any} */ command) => media.command(command), onScreenActivity: () => media.sleepCommand({ type: "activity", kind: "screen" }), onMediaOwner: active => media.systemMediaOwner(active), onVolume: (/** @type {number} */ value) => media.systemVolume(value), profile, openWindow: () => new Promise((resolve, reject) => execFile(process.platform === "darwin" ? "/usr/bin/open" : process.platform === "linux" ? "xdg-open" : "rundll32.exe", process.platform === "win32" ? ["url.dll,FileProtocolHandler", origin] : [origin], { windowsHide: true }, error => error ? reject(error) : resolve(undefined))) });
    void systemControls.ready().catch(error => console.error("Could not start system media controls", error));
    return media.restoreLast();
  }).catch(error => console.error("Cannot restore local player", error));
  void Promise.all([exchangeReady, restored]).then(() => { if (!closing) return exchange?.start(); }).catch(error => console.error("Cannot start the exchange with the library folder", error));
  const pickerAbort = new AbortController();
  let choosing = false;
  let closing = false;
  const json = (/** @type {unknown} */ body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  return {
    token,
    async handle(/** @type {Request} */ request) {
      if (closing) return json({ error: "host" }, 503);
      if (request.method !== "POST") return json({ error: "host" }, 405);
      if (new URL(request.url).origin !== origin || request.headers.get("host") !== new URL(origin).host || request.headers.get("origin") !== origin || request.headers.get("authorization") !== `Bearer ${token}`) return json({ error: "host" }, 403);
      if (request.headers.get("content-type") !== "application/json") return json({ error: "host" }, 415);
      let body;
      try { body = await request.json(); } catch { return json({ error: "host" }, 400); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "host" }, 400);
      if (new URL(request.url).pathname === "/__sources") {
        if (body.method !== "state" && !(body.method === "command" && validSourceCommand(body.command))) return json({ error: "Cannot use this source action. Reload the page and retry. For scripts, use a .js file under 128 KiB, for example cleanup.user.js. / Не удалось выполнить действие с источником. Обновите страницу и повторите попытку. Для скрипта используйте файл .js размером до 128 КиБ, например cleanup.user.js." }, 400);
        try { const sources = await sourcesReady; return json(await (body.method === "state" ? sources.bridge.getState() : sources.bridge.command(body.command))); }
        catch (error) { if (body.method === "command") console.error("Source command failed", error); return json({ error: sourceFailure(error) }, 500); }
      }
      try {
        if (body.method === "folder" && validFolderRequest(body.request)) {
          // The folder of the profile can be opened also before the library is open.
          try { if (!["profile", "open-profile"].includes(body.request.type)) await exchangeReady; return json(await (await folderReady).request(body.request)); }
          catch (error) { return json({ error: errorFacts(error).message }, 400); }
        }
        if (body.method === "themes") {
          try { return json(await themeFiles(body.request)); }
          catch (error) { return json({ error: errorFacts(error).message }, 400); }
        }
        if (body.method === "encryption") {
          // The request can hold a password. Log only that it failed, never the request or the error text of another layer.
          try { return json(await (await encryptionReady).request(body.request)); }
          catch (error) { return json({ error: errorFacts(error).message, ...(errorFacts(error).code === "profile-in-use" ? { code: errorFacts(error).code } : {}) }, 400); }
        }
        let media;
        // Another request gives the page the text with the reason, so here only its kind is necessary.
        try { media = await mediaReady; } catch (error) { return json({ error: errorFacts(error).message?.includes(" / ") ? "library" : "host" }, 500); }
        if (body.method === "library" && validLibraryRequest(body.request)) {
          try { return json(await media.libraryRequest(body.request)); }
          catch (error) { media.recordLibraryFailure?.(body.request, error); console.error("Library action failed", error); return json({ error: libraryFailure(error) }, 400); }
        }
        if (body.method === "state") return json(playbackSnapshot(media));
        if (body.method === "sleep" && validSleepCommand(body.command)) { await media.sleepCommand(body.command); return json(playbackSnapshot(media)); }
        if (body.method === "command" && validPlaybackCommand(body.command)) { if (body.command.type === "system-controls") await systemControls?.configure(body.command.value); else await media.command(body.command); return json(playbackSnapshot(media)); }
        if (body.method === "choose" || body.method === "choose-mpv") {
          if (choosing) return json({ error: "picker" }, 409);
          choosing = true;
          try {
            if (body.method === "choose-mpv") {
              const path = await chooseSystemMpv(pickerAbort.signal);
              return closing ? json({ error: "host" }, 503) : json({ path });
            }
            const paths = await chooseSystemMedia(pickerAbort.signal);
            if (closing) return json({ error: "host" }, 503);
            return json(paths.length ? await media.openPaths(paths) : media.snapshot());
          } catch (error) { console.error("System file selection failed", error); return json({ error: "picker" }, 500); }
          finally { choosing = false; }
        }
        return json({ error: "host" }, 400);
      } catch (error) { console.error("Local player request failed", error); return json({ error: "host" }, 500); }
    },
    async close() {
      closing = true; pickerAbort.abort(); void folderReady.then(folder => folder.close());
      await exchange?.close();
      await systemControls?.close();
      // A locked library has no player and no sources yet, and they will not start: do not wait for them.
      if (!libraryOpen) { application?.exit(); unlockProfile(); return; }
      try { await (await sourcesReady).close(); } finally { application?.exit(); await (await mediaReady).close(); unlockProfile(); }
    },
    terminate() { closing = true; pickerAbort.abort(); systemControls?.terminate(); sourcesInstance?.terminate(); mediaInstance?.terminate(); },
  };
}

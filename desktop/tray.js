import { createTray } from "@karatala/karatala-ts/desktop-window";

/** @typedef {ReturnType<Awaited<ReturnType<typeof import("./media.js").createMediaPlayer>>["snapshot"]>} PlayerState */

/**
 * The tray icon with playback commands. The shared module owns the icon, the menu and the native callbacks; this file owns the items, their texts and the recovery when the tray is not available.
 * @param {object} options
 * @param {import("@webviewjs/webview").Application} options.app
 * @param {Buffer} options.icon
 * @param {() => Promise<PlayerState>} options.getPlaybackState
 * @param {(command: any) => Promise<any>} options.command
 * @param {() => unknown} options.openWindow
 * @param {() => unknown} options.quit
 * @param {() => void} options.onUnavailable
 */
export function createDesktopTray({ app, icon, getPlaybackState, command, openWindow, quit, onUnavailable }) {
  /** @type {import("@karatala/karatala-ts/desktop-window").Tray | null} */
  let tray = null;
  let disposed = false;
  let updating = false;
  let lastKey = "";
  let language = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("ru") ? "ru" : "en";
  /** @param {string} english @param {string} russian */
  const text = (english, russian) => language === "ru" ? russian : english;
  /** @param {unknown} error */
  function unavailable(error) {
    if (disposed) return;
    console.warn("Desktop tray is unavailable", error);
    const previous = tray;
    tray = null;
    try { previous?.close(); } catch {}
    try { onUnavailable(); } catch (failure) { console.error("Could not restore the player window", failure); }
  }
  async function update() {
    if (!tray || disposed || updating) return;
    updating = true;
    try {
      const state = await getPlaybackState();
      if (!tray || disposed) return;
      if (!tray.available()) throw new Error("The desktop tray was closed");
      const name = state.items.find((/** @type {{ id: string, name: string }} */ item) => item.id === state.currentId)?.name ?? "Shravanam";
      const key = JSON.stringify([language, state.currentId, name, state.paused, state.loading && !state.opening, state.backward, state.forward]);
      if (key === lastKey) return;
      const enabled = Boolean(state.currentId) && (!state.loading || Boolean(state.opening));
      tray.setTooltip(`Shravanam\n${name}`);
      tray.setItems([
        { id: "shravanam-open", label: text("Open Shravanam", "Открыть Shravanam"), run: () => void openPlayer() },
        "separator",
        { id: "shravanam-toggle", label: state.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза"), enabled, run: () => void act(() => ({ type: "toggle" })) },
        { id: "shravanam-back", label: text(`Back ${state.backward} sec`, `Назад ${state.backward} сек`), enabled, run: () => void act(now => ({ type: "seek", time: Math.max(0, now.time - now.backward) })) },
        { id: "shravanam-forward", label: text(`Forward ${state.forward} sec`, `Вперёд ${state.forward} сек`), enabled, run: () => void act(now => ({ type: "seek", time: Math.min(now.duration || Number.MAX_SAFE_INTEGER, now.time + now.forward) })) },
        "separator",
        { id: "shravanam-quit", label: text("Quit Shravanam", "Завершить Shravanam"), run: () => void runOrOpen(quit) },
      ]);
      lastKey = key;
    } catch (error) { unavailable(error); }
    finally { updating = false; }
  }
  async function openPlayer() {
    try { await openWindow(); } catch (error) { console.error("Could not restore the player window", error); }
  }
  /** A failed action shows the player window. @param {() => unknown} action */
  async function runOrOpen(action) {
    try { await action(); } catch (error) { console.error("Desktop tray action failed", error); await openPlayer(); }
  }
  /** @param {(state: PlayerState) => object} commandFor */
  const act = commandFor => runOrOpen(async () => {
    const state = await getPlaybackState();
    if (!state.currentId || state.loading && !state.opening) return;
    const result = await command(commandFor(state));
    if (result?.error) await openWindow();
    await update();
  });
  const ready = app.whenReady({ autoRun: false }).then(async () => {
    if (disposed) return false;
    try {
      tray = createTray({ application: app, icon, tooltip: "Shravanam", items: [], onError: error => console.error("Desktop tray action failed", error) });
      await update();
      return Boolean(tray);
    } catch (error) { unavailable(error); return false; }
  }).catch(error => { unavailable(error); return false; });
  const timer = setInterval(() => void update(), 1000);
  return {
    available() { return !disposed && Boolean(tray?.available()); },
    /** @param {string} [selectedLanguage] */
    async ready(selectedLanguage) {
      if (selectedLanguage === "en" || selectedLanguage === "ru") language = selectedLanguage;
      if (!await ready || disposed || !tray?.available()) return false;
      await update();
      return Boolean(tray);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearInterval(timer);
      try { tray?.close(); }
      catch (error) { console.warn("Could not close the desktop tray", error); }
      tray = null;
    },
  };
}

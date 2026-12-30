import { spawn } from "node:child_process";
import windowsScript from "../native/windows/system-controls.ps1" with { type: "text" };
import linuxScript from "../native/linux/system-controls.py" with { type: "text" };
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createConfigFile, hotkeyChanges, shortcutKeys } from "./config-file.js";
import { systemShortcut, systemShortcutActions, systemActionCommand, systemScreenLocked, systemCapabilities, systemVolumeValue, defaultSystemControlSettings, validSystemControlSettings, normalizedSystemControlSettings } from "../src/system-controls.ts";
export { systemShortcut, systemActionCommand, systemScreenLocked } from "../src/system-controls.ts";

/** @returns {[string, string[]] | null} The helper program and its arguments, or null on a system that has no helper. */
export function systemHelperCommand(/** @type {string} */ platform, { executable = process.execPath, exists = existsSync, which = (/** @type {string} */ name) => Bun.which(name), sourceRoot = fileURLToPath(new URL("../native", import.meta.url)) } = {}) {
  if (platform === "linux") { const python = which("python3"); if (!python) throw new Error("linux-dependencies"); return [python, ["-I", "-c", linuxScript]]; }
  if (platform === "darwin") {
    const helper = join(dirname(executable), "ShravanamSystemControls");
    if (exists(helper)) return [helper, []];
    const source = join(sourceRoot, "macos", "SystemControls.swift");
    if (exists(source) && exists("/usr/bin/swift")) return ["/usr/bin/swift", [source]];
    throw new Error("mac-helper");
  }
  return null;
}

/** @typedef {Parameters<typeof systemActionCommand>[1] & { items: { id: string, name: string }[], speed?: number, effectiveSpeed?: number, volume?: number }} ControlledPlayback */
/** @typedef {{ getPlaybackState: () => ControlledPlayback | Promise<ControlledPlayback>, command: (command: NonNullable<ReturnType<typeof systemActionCommand>>) => unknown, openWindow?: () => unknown, onScreenActivity?: () => unknown, onMediaOwner?: (active: boolean) => unknown, onVolume?: (value: number) => unknown, profile?: string, shortcuts?: { action: string, key: string }[] }} ControlsHost */
export function createSystemControls(/** @type {ControlsHost} */ { getPlaybackState, command, openWindow = () => {}, onScreenActivity = () => {}, onMediaOwner = () => {}, onVolume, profile, shortcuts = [] }, { platform = process.platform, spawnProcess = spawn, helperOptions = /** @type {Parameters<typeof systemHelperCommand>[1]} */ (undefined) } = {}) {
  const supported = ["win32", "darwin", "linux"].includes(platform);
  let available = false;
  let /** @type {boolean | undefined} */ screenLocked;
  let disposed = false;
  let updating = false;
  let error = "";
  let settingsError = "";
  let preferences = defaultSystemControlSettings();
  const settingsFile = profile ? createConfigFile(profile) : null;
  try {
    const hotkeys = settingsFile?.read().Hotkeys;
    const saved = hotkeys ? { mediaEnabled: hotkeys.MediaKeys, shortcuts: systemShortcutActions.map(action => ({ action, key: hotkeys[shortcutKeys[action]] })).filter(shortcut => shortcut.key) } : { mediaEnabled: true, shortcuts };
    if (!validSystemControlSettings(saved)) throw new Error("Invalid system controls settings");
    preferences = normalizedSystemControlSettings(saved);
  } catch { settingsError = "Cannot read system controls settings. Choose media keys and shortcuts in Settings and apply them again. / Не удалось прочитать настройки системного управления. Выберите медиаклавиши и сочетания в Настройках и сохраните их снова."; }
  let saving = Promise.resolve();
  let /** @type {import("node:child_process").ChildProcessWithoutNullStreams | undefined} */ child;
  let /** @type {ReturnType<typeof setInterval> | undefined} */ timer;
  let /** @type {ReturnType<typeof setTimeout> | undefined} */ startupTimer;
  let output = "";
  let diagnostic = "";
  let failed = false;
  let /** @type {((value: boolean) => void) | undefined} */ resolveReady;
  let capabilities = { media: false, shortcuts: "none", screenLock: false, displayPower: false, activity: false };
  let mediaOwner = false;
  function ownership(/** @type {boolean} */ value) { if (mediaOwner === value) return; mediaOwner = value; void Promise.resolve().then(() => onMediaOwner(value)).catch(failure => console.warn("Cannot change native media ownership", failure)); }
  const ready = new Promise(resolve => { resolveReady = resolve; });
  let registered = preferences.shortcuts.map(shortcut => ({ ...shortcut, registered: false }));
  function configureHelper() {
    ownership(!preferences.mediaEnabled || capabilities.media);
    send({ type: "configure", mediaEnabled: preferences.mediaEnabled, shortcuts: preferences.shortcuts.map(systemShortcut) });
    void update();
  }
  function finishReady(/** @type {boolean} */ value) { clearTimeout(startupTimer); resolveReady?.(value); }
  function fail(/** @type {unknown} */ failure) {
    if (disposed || failed) return;
    failed = true;
    available = false;
    ownership(!preferences.mediaEnabled);
    screenLocked = undefined;
    clearInterval(timer);
    registered = registered.map(shortcut => ({ ...shortcut, registered: false }));
    error = platform === "win32" ? "Cannot use Windows media controls. Restart Shravanam and try again. / Не удалось включить системное управление Windows. Перезапустите Shravanam и повторите попытку." : platform === "linux" ? "Cannot use Linux media controls. Install Python 3 and the system PyGObject/Gio package (for example python3-gi), then restart Shravanam in a desktop session. / Не удалось включить управление Linux. Установите Python 3 и системный пакет PyGObject/Gio (например python3-gi), затем перезапустите Shravanam в сеансе рабочего стола." : "Cannot use macOS media controls. Open the complete app package, or install Xcode Command Line Tools for development, then restart Shravanam. / Не удалось включить управление macOS. Откройте полный пакет приложения или установите Xcode Command Line Tools для разработки, затем перезапустите Shravanam.";
    if (failure) console.warn("System controls unavailable", failure);
    finishReady(false);
    if (child && child.exitCode === null && child.signalCode === null) child.kill();
  }
  function send(/** @type {any} */ message) {
    if (!disposed && child?.stdin.writable) child.stdin.write(JSON.stringify(message) + "\n");
  }
  async function update() {
    if (disposed || !available || updating) return;
    updating = true;
    try {
      const state = await getPlaybackState();
      if (disposed) return;
      send({ type: "state", available: Boolean(state.currentId) && (!state.loading || Boolean(state.opening)), id: state.currentId ?? "", title: (state.items.find((/** @type {{ id: string, name: string }} */ item) => item.id === state.currentId)?.name ?? "Shravanam").slice(0, 4096), paused: state.paused, position: state.time, duration: state.duration, speed: state.effectiveSpeed ?? state.speed, volume: state.volume ?? 100, volumeSupported: typeof onVolume === "function", backward: state.backward, forward: state.forward });
    } catch (failure) { fail(failure); }
    finally { updating = false; }
  }
  async function action(/** @type {any} */ message) {
    if (disposed || !available) return;
    if (message.origin === "shortcut" ? !preferences.shortcuts.some(shortcut => shortcut.action === message.action) : !preferences.mediaEnabled) return;
    try {
      if (message.action === "open") await openWindow();
      else if (message.action === "volume" && typeof onVolume === "function" && systemVolumeValue(message.value)) { await onVolume(message.value); await update(); }
      else {
        const playbackCommand = systemActionCommand(message, await getPlaybackState());
        if (disposed || !playbackCommand) return;
        await command(playbackCommand);
        await update();
      }
    } catch (failure) { console.warn("System media action failed", failure); }
  }
  /** The headphones or another output in use were unplugged: pause as Android does, so the sound does not continue on the speakers. */
  async function outputRemoved() {
    try {
      if ((await getPlaybackState()).paused) return;
      await command({ type: "pause", value: true });
      await update();
    } catch (failure) { console.warn("Cannot pause after the audio output was unplugged", failure); }
  }
  function receive(/** @type {any} */ message) {
    if (disposed || failed || !message || typeof message !== "object") return;
    if (message.type === "ready") { available = true; capabilities = systemCapabilities(message.capabilities) ?? { media: true, shortcuts: "native", screenLock: platform === "win32", displayPower: platform === "win32", activity: platform === "win32" }; configureHelper(); }
    else if (message.type === "capabilities") { const next = systemCapabilities(message.capabilities); if (next) { capabilities = next; ownership(!preferences.mediaEnabled || next.media); } }
    else if (message.type === "configured" && Array.isArray(message.shortcuts)) {
      registered = registered.map(shortcut => { const selected = message.shortcuts.find((/** @type {any} */ selected) => selected.action === shortcut.action && selected.key === shortcut.key && typeof selected.registered === "boolean"); return selected ? { ...shortcut, registered: selected.registered } : { ...shortcut, registered: false }; });
      const conflicts = registered.filter(shortcut => !shortcut.registered).map(shortcut => shortcut.key).join(", ");
      error = conflicts ? message.cause === "portal" ? "Global shortcuts need desktop portal support and permission. Register the app's desktop entry, then apply your shortcuts in Settings. / Глобальным сочетаниям нужны поддержка портала и разрешение. Зарегистрируйте приложение на рабочем столе, затем примените сочетания в Настройках." : message.cause === "pending" ? "Choose the requested shortcuts in the system dialog. / Выберите запрошенные сочетания в системном диалоге." : `Cannot register global shortcuts: ${conflicts}. Choose other combinations or clear them in Settings. / Не удалось включить глобальные сочетания: ${conflicts}. Выберите другие сочетания или очистите их в Настройках.` : "";
      finishReady(true);
    } else if (message.type === "device") {
      const previous = screenLocked;
      screenLocked = systemScreenLocked(message);
      if (message.activity === true || (previous !== undefined && previous !== screenLocked)) void Promise.resolve().then(onScreenActivity).catch(failure => console.warn("Cannot reset the timer after a screen change", failure));
    } else if (message.type === "output-removed") void outputRemoved();
    else if (message.type === "action") void action(message);
    else if (message.type === "error") fail(message.error);
  }
  if (!supported) finishReady(false);
  else {
    try {
      const bootstrap = "$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);& ([ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()))))";
      const helper = platform === "win32" ? null : systemHelperCommand(platform, helperOptions);
      if (platform !== "win32" && !helper) throw new Error("unsupported-platform");
      const [executable, args] = helper ?? ["powershell.exe", ["-NoProfile", "-STA", "-NonInteractive", "-EncodedCommand", Buffer.from(bootstrap, "utf16le").toString("base64")]];
      child = spawnProcess(executable, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      child.stdin.on("error", failure => fail(failure));
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", chunk => {
        output += chunk;
        if (output.length > 65536) { fail("Unexpected helper output"); child?.kill(); return; }
        let newline;
        while ((newline = output.indexOf("\n")) >= 0) {
          const line = output.slice(0, newline).trim(); output = output.slice(newline + 1);
          if (!line) continue;
          try { receive(JSON.parse(line)); } catch { fail("Invalid helper response"); child?.kill(); }
        }
      });
      child.stderr.on("data", chunk => { diagnostic = (diagnostic + chunk.toString()).slice(-2000); });
      child.once("error", fail);
      child.once("exit", () => { if (!disposed) fail(diagnostic || "System-control helper exited"); });
      timer = setInterval(() => void update(), 1000);
      startupTimer = setTimeout(() => { fail("System-control helper did not start"); child?.kill(); }, platform === "darwin" ? 60000 : 10000);
      if (platform === "win32") child.stdin.write(Buffer.from(windowsScript, "utf8").toString("base64") + "\n");
    } catch (failure) { fail(failure); }
  }
  return {
    ready: () => ready,
    screenLocked: () => !disposed && available ? screenLocked : undefined,
    snapshot: () => ({ supported, available: !disposed && available, error: settingsError || error, settings: normalizedSystemControlSettings(preferences), shortcuts: registered.map(shortcut => ({ ...shortcut })), capabilities: { ...capabilities } }),
    configure(/** @type {unknown} */ value) {
      if (!validSystemControlSettings(value) || disposed) return Promise.reject(new Error("Invalid system controls settings"));
      const selected = normalizedSystemControlSettings(value);
      const apply = async () => {
        try {
          await settingsFile?.save({ Hotkeys: hotkeyChanges(selected) });
          if (disposed) return;
          preferences = selected; settingsError = ""; error = "";
          registered = preferences.shortcuts.map(shortcut => ({ ...shortcut, registered: false }));
          if (available) configureHelper(); else ownership(!preferences.mediaEnabled);
        } catch (failure) { settingsError = "Cannot save system controls settings. Check the private app folder access, then apply again. / Не удалось сохранить системное управление. Проверьте доступ к личной папке приложения и повторите сохранение."; console.warn("Cannot save system controls settings", failure); }
      };
      saving = saving.then(apply, apply);
      return saving;
    },
    async close() {
      if (disposed) return;
      await saving;
      send({ type: "quit" });
      disposed = true; available = false; ownership(false); clearInterval(timer); finishReady(false);
      if (!child || child.exitCode !== null || child.signalCode !== null) return;
      await new Promise(resolve => { const timeout = setTimeout(() => { child.kill(); resolve(undefined); }, 1500); child.once("exit", () => { clearTimeout(timeout); resolve(undefined); }); });
    },
    terminate() { if (disposed) return; disposed = true; available = false; ownership(false); clearInterval(timer); finishReady(false); child?.kill(); },
  };
}

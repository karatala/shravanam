import { execFile, spawn } from "node:child_process";
import { join } from "node:path";
import { chooseWithHelper, chooseWithSystemTool } from "@karatala/karatala-ts/file-dialog";
import { errorFacts } from "./error-facts.js";

// Starts a system tool for the windows that the shared module does not have: Save and a message.
/** @param {string} command @param {string[]} args @param {AbortSignal} [signal] @returns {Promise<string>} */
function runPicker(command, args, signal, env = process.env) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { encoding: "utf8", maxBuffer: 1024 * 1024, signal, env, windowsHide: true }, (error, stdout, stderr) => {
      if (!error) { resolve(stdout.replace(/\r?\n$/, "")); return; }
      if (["zenity", "kdialog"].includes(command) && [1, 130].includes(Number(error.code)) || command === "osascript" && stderr.includes("(-128)")) resolve("");
      else reject(error);
    });
  });
}

export function openSystemFolder(/** @type {string} */ path) {
  // Explorer reports an error code also after it opened the folder, so only a failed start is an error.
  return new Promise((resolve, reject) => {
    const child = spawn(process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open", [path], { detached: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(undefined); });
  });
}

/** Shows a message of the operating system and waits until the person closes it. It is for a start that stops before the application has a window. @param {string} text */
export async function showSystemMessage(text) {
  if (process.platform === "darwin") await runPicker("osascript", ["-e", "on run argv", "-e", 'display alert "Shravanam" message (item 1 of argv)', "-e", "end run", text]);
  // The text goes through the environment, so no character of it is a part of the command. 4096 keeps the message above other windows, 48 is the warning sign.
  else if (process.platform === "win32") await runPicker("powershell.exe", ["-NoProfile", "-Command", '$null = (New-Object -ComObject WScript.Shell).Popup($env:SHRAVANAM_MESSAGE, 0, "Shravanam", 4096 + 48)'], undefined, { ...process.env, SHRAVANAM_MESSAGE: text });
  else {
    try { await runPicker("zenity", ["--error", "--no-markup", "--title=Shravanam", `--text=${text}`]); }
    catch (error) { if (errorFacts(error).code !== "ENOENT") throw error; await runPicker("kdialog", ["--title", "Shravanam", "--error", text]); }
  }
}

// The Windows chooser blocks its thread, so it runs in a second process: the same program with an argument, or a small script when Bun runs the source.
const helperCommand = /[\\/](~BUN|\$bunfs)[\\/]/.test(import.meta.path) ? [process.execPath, "--file-dialog-helper"] : [process.execPath, join(import.meta.dir, "file-dialog-helper.js")];
/** @param {import("@karatala/karatala-ts/file-dialog").FileDialogRequest} request @param {AbortSignal} [signal] */
const choose = (request, signal) => process.platform === "win32" ? chooseWithHelper(helperCommand, request, process.env, signal) : chooseWithSystemTool(request, process.platform, signal);

/** @param {AbortSignal} [signal] */
export async function chooseSystemDataFolder(signal) {
  const [path] = await choose({ kind: "folder", title: "Choose the Shravanam library folder / Выберите папку библиотеки Shravanam" }, signal);
  return path ?? null;
}

/** @param {AbortSignal} [signal] */
export const chooseSystemMedia = signal => choose({ kind: "file", title: "Open audio or video / Открыть аудио или видео", multiple: true }, signal);

/** @param {AbortSignal} [signal] */
export async function chooseSystemMpv(signal) {
  const [path] = await choose({ kind: "file", title: "Choose mpv executable / Выберите исполняемый файл mpv", ...(process.platform === "win32" ? { filters: [{ name: "Executable", extensions: ["exe"] }] } : {}) }, signal);
  return path ?? null;
}

/**
 * Asks where to save a file; the system window asks before it replaces an existing one. The name goes through the arguments or the environment, so no character of it is a part of a command.
 * @param {string} name @param {AbortSignal} [signal] @returns {Promise<string | null>}
 */
export async function chooseSystemSave(name, signal) {
  const title = "Save the clip", extension = name.slice(name.lastIndexOf(".") + 1);
  if (process.platform === "darwin") return await runPicker("osascript", ["-e", "on run argv", "-e", `POSIX path of (choose file name with prompt "${title}" default name (item 1 of argv))`, "-e", "end run", name], signal) || null;
  if (process.platform === "win32") {
    const path = await runPicker("powershell.exe", ["-NoProfile", "-STA", "-Command", `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $saveDialog = New-Object System.Windows.Forms.SaveFileDialog; $saveDialog.Title = "${title}"; $saveDialog.FileName = $env:SHRAVANAM_FILE_NAME; $saveDialog.DefaultExt = $env:SHRAVANAM_FILE_EXTENSION; $saveDialog.Filter = "*." + $env:SHRAVANAM_FILE_EXTENSION + "|*." + $env:SHRAVANAM_FILE_EXTENSION; if ($saveDialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $saveDialog.FileName }; $saveDialog.Dispose()`], signal, { ...process.env, SHRAVANAM_FILE_NAME: name, SHRAVANAM_FILE_EXTENSION: extension });
    return path.replace(/^\uFEFF/, "") || null;
  }
  try { return await runPicker("zenity", ["--file-selection", "--save", "--confirm-overwrite", `--filename=${name}`, `--title=${title}`], signal) || null; }
  catch (error) { if (errorFacts(error).code !== "ENOENT") throw error; return await runPicker("kdialog", ["--getsavefilename", name, "", "--title", title], signal) || null; }
}

import { execFile, spawn } from "node:child_process";

// Same OS-dialog pattern as Rachana's project-folder-picker, without a WebView.
function runPicker(command, args, signal, env = process.env) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { encoding: "utf8", maxBuffer: 1024 * 1024, signal, env, windowsHide: true }, (error, stdout, stderr) => {
      if (!error) { resolve(stdout.replace(/\r?\n$/, "")); return; }
      if (["zenity", "kdialog"].includes(command) && [1, 130].includes(Number(error.code)) || command === "osascript" && stderr.includes("(-128)")) resolve("");
      else reject(error);
    });
  });
}

export function openSystemFolder(path) {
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
    catch (error) { if (error.code !== "ENOENT") throw error; await runPicker("kdialog", ["--title", "Shravanam", "--error", text]); }
  }
}

export async function chooseSystemDataFolder(signal) {
  if (process.platform === "darwin") return await runPicker("osascript", ["-e", 'POSIX path of (choose folder with prompt "Choose the Shravanam library folder")'], signal) || null;
  if (process.platform === "win32") return await runPicker("powershell.exe", ["-NoProfile", "-STA", "-Command", '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $folderDialog = New-Object System.Windows.Forms.FolderBrowserDialog; $folderDialog.Description = "Choose the Shravanam library folder"; if ($folderDialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $folderDialog.SelectedPath }; $folderDialog.Dispose()'], signal) || null;
  try { return await runPicker("zenity", ["--file-selection", "--directory", "--title=Choose the Shravanam library folder"], signal) || null; }
  catch (error) { if (error.code !== "ENOENT") throw error; return await runPicker("kdialog", ["--getexistingdirectory", ".", "--title", "Choose the Shravanam library folder"], signal) || null; }
}

export async function chooseSystemMedia(signal) {
  if (process.platform === "darwin") {
    const result = await runPicker("osascript", ["-l", "JavaScript", "-e", 'const app = Application.currentApplication(); app.includeStandardAdditions = true; JSON.stringify(app.chooseFile({ withPrompt: "Open audio or video / Открыть аудио или видео", multipleSelectionsAllowed: true }).map(path => path.toString()));'], signal);
    return result ? JSON.parse(result) : [];
  }
  if (process.platform === "win32") {
    const result = await runPicker("powershell.exe", ["-NoProfile", "-STA", "-Command", '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $mediaDialog = New-Object System.Windows.Forms.OpenFileDialog; $mediaDialog.Title = "Open audio or video"; $mediaDialog.Multiselect = $true; if ($mediaDialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { ConvertTo-Json -Compress -InputObject @($mediaDialog.FileNames) }; $mediaDialog.Dispose()'], signal);
    return result ? JSON.parse(result.replace(/^\uFEFF/, "")) : [];
  }
  const separator = "\u001f";
  let result;
  try { result = await runPicker("zenity", ["--file-selection", "--multiple", `--separator=${separator}`, "--title=Open audio or video"], signal); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    result = await runPicker("kdialog", ["--getopenfilename", ".", "", "--multiple", "--separate-output", "--title", "Open audio or video"], signal);
    return result ? result.split("\n") : [];
  }
  return result ? result.split(separator) : [];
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
  catch (error) { if (error.code !== "ENOENT") throw error; return await runPicker("kdialog", ["--getsavefilename", name, "", "--title", title], signal) || null; }
}

export async function chooseSystemMpv(signal) {
  if (process.platform === "darwin") {
    const result = await runPicker("osascript", ["-l", "JavaScript", "-e", 'const app = Application.currentApplication(); app.includeStandardAdditions = true; JSON.stringify(app.chooseFile({ withPrompt: "Choose mpv executable / Выберите исполняемый файл mpv" }).toString());'], signal);
    return result ? JSON.parse(result) : null;
  }
  if (process.platform === "win32") {
    const result = await runPicker("powershell.exe", ["-NoProfile", "-STA", "-Command", '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $playerDialog = New-Object System.Windows.Forms.OpenFileDialog; $playerDialog.Title = "Choose mpv executable"; $playerDialog.Filter = "Executable (*.exe)|*.exe"; if ($playerDialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { ConvertTo-Json -Compress -InputObject $playerDialog.FileName }; $playerDialog.Dispose()'], signal);
    return result ? JSON.parse(result.replace(/^\uFEFF/, "")) : null;
  }
  try { return await runPicker("zenity", ["--file-selection", "--title=Choose mpv executable"], signal) || null; }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    return await runPicker("kdialog", ["--getopenfilename", ".", "", "--title", "Choose mpv executable"], signal) || null;
  }
}

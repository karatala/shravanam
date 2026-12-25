import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createConfigFile } from "../desktop/config-file.js";

async function profile() { await mkdir(resolve("tmp"), { recursive: true }); return mkdtemp(join(resolve("tmp"), "config-file-")); }
const old = {
  "window.json": { version: 1, normal: { x: -120, y: 80, width: 1280.5, height: 800 }, maximized: true },
  "player.json": { mpvPath: "C:\\Программы\\mpv.exe" },
  "system-controls.json": { mediaEnabled: false, shortcuts: [{ action: "toggle", key: "Ctrl+Alt+P" }, { action: "open", key: "Ctrl+Alt+O" }] },
  "transcription.json": { config: { executable: "C:\\whisper\\whisper-cli.exe", model: "C:\\whisper\\base.bin", ffmpeg: "", language: "ru" }, job: null },
};

test("old settings files are read until the first save, which writes them all and leaves them unchanged", async () => {
  const directory = await profile();
  for (const [name, value] of Object.entries(old)) await writeFile(join(directory, name), JSON.stringify(value));
  const file = createConfigFile(directory);
  const first = file.read();
  expect(first.Window).toEqual({ X: -120, Y: 80, Width: 1280.5, Height: 800, Maximized: true });
  expect(first.Player.MpvPath).toBe("C:\\Программы\\mpv.exe");
  expect(first.Hotkeys).toEqual({ MediaKeys: false, PlayPause: "Ctrl+Alt+P", Back: "", Forward: "", Open: "Ctrl+Alt+O" });
  expect(first.Transcription).toEqual({ Whisper: "C:\\whisper\\whisper-cli.exe", Model: "C:\\whisper\\base.bin", Ffmpeg: "", Language: "ru" });
  expect(await readdir(directory)).toHaveLength(4);
  await file.save({ Player: { MpvPath: "" } });
  for (const [name, value] of Object.entries(old)) expect(JSON.parse(await readFile(join(directory, name), "utf8"))).toEqual(value);
  // After the first save an old file has no effect.
  await writeFile(join(directory, "player.json"), JSON.stringify({ mpvPath: "C:\\old.exe" }));
  const second = createConfigFile(directory).read();
  expect(second.Player.MpvPath).toBe("");
  expect(second).toEqual({ ...first, Player: { ...first.Player, MpvPath: "" } });
});

test("a damaged old file does not stop the others", async () => {
  const directory = await profile();
  await writeFile(join(directory, "window.json"), "damaged");
  await writeFile(join(directory, "system-controls.json"), JSON.stringify({ mediaEnabled: "no" }));
  await writeFile(join(directory, "player.json"), JSON.stringify(old["player.json"]));
  const config = createConfigFile(directory).read();
  expect(config.Window.Width).toBe(0);
  expect(config.Hotkeys.MediaKeys).toBe(true);
  expect(config.Player.MpvPath).toBe("C:\\Программы\\mpv.exe");
});

test("saves of several owners at one time all stay, together with text that a person wrote", async () => {
  const directory = await profile(), path = join(directory, "config.ini");
  await writeFile(path, "; mine\n[Shared]\nSpeed=1.5\nFuture=7\n");
  await Promise.all([createConfigFile(directory).save({ Window: { X: 5 } }), createConfigFile(directory).save({ Hotkeys: { MediaKeys: false } }), createConfigFile(directory).save({ Window: { Y: 6 } })]);
  expect(await readFile(path, "utf8")).toBe("; mine\n[Shared]\nSpeed=1.5\nFuture=7\n\n[Window]\nX=5\nY=6\n\n[Hotkeys]\nMediaKeys=0\n");
});

test("a damaged config.ini is reported and never replaced", async () => {
  const directory = await profile(), path = join(directory, "config.ini"), file = createConfigFile(directory);
  await writeFile(path, "[Player]\nword\n");
  expect(() => file.read()).toThrow('"word"');
  await expect(file.save({ Player: { MpvPath: "" } })).rejects.toThrow('"word"');
  expect(await readFile(path, "utf8")).toBe("[Player]\nword\n");
  await writeFile(path, "[Player]\nMode=listen\n");
  await file.save({ Player: { MpvPath: "x" } });
  expect(await readFile(path, "utf8")).toBe("[Player]\nMode=listen\nMpvPath=x\n");
});

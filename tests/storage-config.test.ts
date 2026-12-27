import { expect, test } from "bun:test";
import { changeConfig, configProblemText, readConfig } from "../src/data/db/config";
import { IniDocument } from "../src/data/db/ini";
import { playbackSpeed } from "../src/playback";

const file = "config.ini";

test("a missing file gives the default settings", () => {
  const { config, problems } = readConfig(new IniDocument(file, ""));
  expect(problems).toEqual([]);
  expect(config.Shared).toEqual({ Speed: 1, SeekBack: 15, SeekForward: 30 });
  expect(config.Hotkeys.MediaKeys).toBe(true);
  expect(config.Browser.DisabledScripts).toEqual([]);
});

test("values have types: numbers, 1/0, lists and paths with any letters", () => {
  const { config } = readConfig(new IniDocument(file, "[shared]\nspeed = 1.25\n[Hotkeys]\nMediaKeys=0\n[Browser]\nDisabledScripts=a.user.js, b.user.js\n[Sync]\nFolder=G:/Мой диск/Shravanam=1;2\n"));
  expect(config.Shared.Speed).toBe(1.25);
  expect(config.Hotkeys.MediaKeys).toBe(false);
  expect(config.Browser.DisabledScripts).toEqual(["a.user.js", "b.user.js"]);
  expect(config.Sync.Folder).toBe("G:/Мой диск/Shravanam=1;2");
});

test("a change keeps comments, unknown keys, order, line ends and BOM", () => {
  const source = "\uFEFF; my notes\r\n[Shared] ; common\r\nSpeed=1\r\nFuture=abc\r\n\r\n# player\r\n[Player]\r\nMode=listen\r\n";
  const document = new IniDocument(file, source);
  expect(document.render()).toBe(source);
  changeConfig(document, { Shared: { Speed: 1.5, SeekBack: 10 }, Hotkeys: { MediaKeys: false, Back: "Ctrl+Alt+Left" } });
  expect(document.render()).toBe("\uFEFF; my notes\r\n[Shared] ; common\r\nSpeed=1.5\r\nFuture=abc\r\nSeekBack=10\r\n\r\n# player\r\n[Player]\r\nMode=listen\r\n\r\n[Hotkeys]\r\nMediaKeys=0\r\nBack=Ctrl+Alt+Left\r\n");
  const again = readConfig(new IniDocument(file, document.render())).config;
  expect(again.Shared).toEqual({ Speed: 1.5, SeekBack: 10, SeekForward: 30 });
  expect(again.Hotkeys.Back).toBe("Ctrl+Alt+Left");
});

test("the first change of an empty file starts with its section", () => {
  const document = new IniDocument(file, "");
  changeConfig(document, { Player: { MpvPath: "C:\\mpv\\mpv.exe" }, Browser: { DisabledScripts: ["a.user.js", "b.user.js"] } });
  expect(document.render()).toBe("[Player]\nMpvPath=C:\\mpv\\mpv.exe\n\n[Browser]\nDisabledScripts=a.user.js,b.user.js\n");
});

test("a wrong value uses the default and names the correct form", () => {
  const { config, problems } = readConfig(new IniDocument(file, "[Shared]\nSpeed=fast\nSeekBack=\n[Hotkeys]\nMediaKeys=yes\n"));
  expect(config.Shared.Speed).toBe(1);
  expect(config.Hotkeys.MediaKeys).toBe(true);
  expect(problems.map(problem => problem.key)).toEqual(["Speed", "SeekBack", "MediaKeys"]);
  expect(configProblemText(problems[0])).toContain('"fast"');
  expect(configProblemText(problems[0])).toContain("0.25..3");
});

test("a damaged file is refused with the wrong line in the message", () => {
  expect(() => new IniDocument(file, "[Shared]\nSpeed=1\nspeed=2\n")).toThrow('"speed=2"');
  expect(() => new IniDocument(file, "Speed=1\n")).toThrow('"Speed=1"');
  expect(() => new IniDocument(file, "[A]\n[a]\n")).toThrow('"[a]"');
  expect(() => new IniDocument(file, "[A]\nword\n")).toThrow('"word"');
  expect(() => new IniDocument(file, "").set("A", "b", "one\ntwo=1")).toThrow();
});

test("an Android float speed is read, written and shown in the 0.01 steps of the application", () => {
  for (const speed of [0.8, 1.1, 1.25, 0.95]) {
    const float = Math.fround(speed);
    expect(playbackSpeed(float)).toBe(speed);
    const document = new IniDocument(file, `[Shared]\nSpeed=${float}\n`);
    expect(readConfig(document).config.Shared.Speed).toBe(speed);
    changeConfig(document, { Shared: { Speed: float } });
    expect(document.render()).toBe(`[Shared]\nSpeed=${speed}\n`);
  }
});
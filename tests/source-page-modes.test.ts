import { expect, test } from "bun:test";
import { desktopViewportScript, nextPageModeHosts, pageModeHost, pageModeHostLimit, readerModeScript, validPageModeHosts } from "../src/source-page-modes";
import { sourceToolbar } from "../src/source-toolbar";
import { validSourceCommand } from "../src/sources";

test("page modes use one site key without www", () => {
  expect(pageModeHost("https://www.AudioVeda.ru/audios/1762")).toBe("audioveda.ru");
  expect(pageModeHost("http://audioveda.ru/")).toBe("audioveda.ru");
  expect(pageModeHost("file:///etc/passwd")).toBeUndefined();
  expect(pageModeHost("not an address")).toBeUndefined();
});

test("site lists keep the newest choice first and stay bounded", () => {
  expect(nextPageModeHosts(["a.ru", "b.ru"], "b.ru", true)).toEqual(["b.ru", "a.ru"]);
  expect(nextPageModeHosts(["a.ru", "b.ru"], "a.ru", false)).toEqual(["b.ru"]);
  const full = Array.from({ length: pageModeHostLimit }, (_, idx) => `site${idx}.ru`);
  expect(nextPageModeHosts(full, "new.ru", true)).toHaveLength(pageModeHostLimit);
  expect(validPageModeHosts(["audioveda.ru"])).toBe(true);
  expect(validPageModeHosts(["<script>"])).toBe(false);
  expect(validPageModeHosts("audioveda.ru")).toBe(false);
});

test("page scripts are self-contained JavaScript and reach the Android policy", () => {
  expect(() => new Function(`return ${readerModeScript}`)).not.toThrow();
  expect(typeof new Function(`return ${readerModeScript}`)()).toBe("function");
  expect(() => new Function(desktopViewportScript)).not.toThrow();
  expect(sourceToolbar.readerMode).toBe(readerModeScript);
  expect(sourceToolbar.desktopViewport).toBe(desktopViewportScript);
  expect(JSON.stringify(sourceToolbar).length).toBeLessThan(65536);
});

test("reading mode command is validated", () => {
  expect(validSourceCommand({ type: "reader-mode", enabled: true })).toBe(true);
  expect(validSourceCommand({ type: "reader-mode", enabled: "yes" } as never)).toBe(false);
  expect(validSourceCommand({ type: "reader-mode", enabled: true, host: "x" } as never)).toBe(false);
});

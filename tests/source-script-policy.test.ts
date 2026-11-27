import { expect, test } from "bun:test";
import { parseSourceScriptMetadata, sourceScriptPreload, sourceScriptOrigins } from "../src/source-script-policy";
import { runInNewContext } from "node:vm";

const source = (code: string, extra = "") => `// ==UserScript==\n// @name Cleanup\n// @match https://example.com/*\n// @grant none\n${extra}// ==/UserScript==\n${code}`;
test("portable script policy bounds UTF-8 and validates modern code without executing it", () => {
  expect(() => parseSourceScriptMetadata(source("😀".repeat(40000)), "large.js")).toThrow("128");
  expect(() => parseSourceScriptMetadata(source("window.secret=1;", "// @grant GM_openInTab\n"), "bad.js")).toThrow("@grant none");
  expect(() => parseSourceScriptMetadata(source("", "// @match https://bad..example/*\n"), "bad-host.js")).toThrow("HTTPS");
  const metadata = parseSourceScriptMetadata(source("window.used = window?.value ?? 1;"), "modern.js");
  expect(metadata.name).toBe("Cleanup");
  expect(metadata.identity).toBe("\0Cleanup");
  expect(sourceScriptOrigins([{enabled:true,matches:["*://*.youtube.com/*"]},{enabled:false,matches:["https://ignored.com/*"]}])).toEqual(["https://*.youtube.com","https://youtube.com"]);
  expect(sourceScriptOrigins([{enabled:true,matches:["https://*/*"]}])).toEqual(["*"]);
});
test("idle scripts remain top-frame-only and disabled scripts never reach the website", () => {
  const script = { ...parseSourceScriptMetadata(source("window.executed = true;", "// @run-at document-idle\n"), "cleanup.js"), id: "example" };
  const window: Record<string, unknown> = {}; window.top = window; window.self = window;
  const scheduled: (() => void)[] = [];
  runInNewContext(sourceScriptPreload([script]), { window, location: new URL("https://example.com/"), document: { readyState: "complete" }, setTimeout: (callback: () => void) => scheduled.push(callback) });
  expect(window.executed).toBeUndefined(); scheduled[0](); expect(window.executed).toBe(true);
  expect(sourceScriptPreload([{ ...script, enabled: false }])).toBe("");
  const frame = { top: {}, self: {} };
  runInNewContext(sourceScriptPreload([script]), { window: frame });
  expect(scheduled).toHaveLength(1);
});

import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { siteSource } from "../desktop/site-media.js";
import { createSourceBrowser } from "../desktop/source-browser.js";
import { downloadMedia } from "./open-library.ts";
import { sourceAddress, validSourceCommand } from "../src/sources.ts";
import { readerModeScript } from "../src/source-page-modes.ts";

test("source address and command validation rejects privileged or oversized input", () => {
  expect(sourceAddress("music for sleep")).toBe("https://www.youtube.com/results?search_query=music%20for%20sleep");
  for (const address of ["http://localhost:3000/", "file:///etc/passwd", "javascript:alert(1)", "https://user:pass@example.com/"]) expect(() => sourceAddress(address)).toThrow();
  expect(validSourceCommand({ type: "download", url: "https://youtu.be/dQw4w9WgXcQ", audioOnly: true, quality: 720 })).toBe(true);
  expect(validSourceCommand({ type: "download", url: "x", audioOnly: true, quality: 9999 })).toBe(false);
  expect(validSourceCommand({ type: "import-script", name: "script.js", source: "x".repeat(128 * 1024 + 1) })).toBe(false);
  expect(validSourceCommand({ type: "open-download", id: "../../private" })).toBe(false);
  expect(validSourceCommand({ type: "open-files", paths: ["C:/private"] })).toBe(false);
  expect(validSourceCommand({ type: "toolbar-overlay", value: "true" })).toBe(false);
});

test("downloads use the saved filename rules at startup and new rules later, and old files stay ready", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "source-rules-"));
  const queued = "https://talks.example.org/recordings/one.mp3", later = "https://talks.example.org/recordings/two.mp3", old = "https://example.org/old.mp3";
  const idOf = url => createHash("sha256").update([siteSource(url).id, true, 720].join("\0")).digest("hex");
  await mkdir(join(profile, "downloads", idOf(old)), { recursive: true });
  await writeFile(join(profile, "downloads", idOf(old), "media.mp3"), "old fixture");
  await writeFile(join(profile, "source-preferences.json"), JSON.stringify({ idRules: [{ host: "talks.example.org", prefix: "talk", segment: 0 }] }));
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response("ID3 fixture", { status: 200, headers: { "content-type": "audio/mpeg", "content-length": "11" } });
  const opened = [];
  const sources = await createSourceBrowser({ profile, origin: "http://127.0.0.1:47870", media: await downloadMedia(profile, { async openDownloaded(path) { opened.push(path); } }, [{ id: idOf(old), url: old, name: "Old", audioOnly: true, quality: 720, status: "ready", filename: `${idOf(old)}/media.mp3` }, { id: idOf(queued), url: queued, name: "Queued", audioOnly: true, quality: 720, status: "queued" }]), getApplication: async () => null });
  const ready = async count => { for (let attempt = 0; attempt < 300; attempt++) { const { downloads } = await sources.bridge.getState(); if (downloads.filter(item => item.status === "ready").length === count) return; await Bun.sleep(20); } throw new Error("The downloads did not finish"); };
  try {
    await ready(2);
    await sources.bridge.command({ type: "source-id-rules", rules: [{ host: "talks.example.org", prefix: "lecture", segment: 0 }] });
    await sources.bridge.command({ type: "download", url: later, audioOnly: true, quality: 720 });
    await ready(3);
    for (const url of [old, queued, later]) await sources.bridge.command({ type: "open-download", id: idOf(url) });
    expect(opened.map(path => basename(path))).toEqual(["media.mp3", "talk_recordings.mp3", "lecture_recordings.mp3"]);
  } finally { globalThis.fetch = original; await sources.close(); }
});

test("source pages use a separate context and receive no application bridge", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "source-browser-"));
  const views = [];
  const contexts = [];
  let disposed = false;
  let created = 0;
  let hidden = false;
  let playing = false;
  const evaluated = [];
  const window = { setMinSize() {}, setMinimized() {}, focus() {}, hide() { hidden = true; }, show() { hidden = false; }, getInnerSize: () => ({ width: 1000, height: 800 }), on() {}, dispose() { disposed = true; }, createWebview(options) {
    const view = { options, exposed: [], disposed: false, bounds: { x: options.x, y: options.y, width: options.width, height: options.height }, setBounds(bounds) { this.bounds = bounds; }, expose(name) { this.exposed.push(name); }, on() {}, url: () => options.url, loadUrl(url) { options.url = url; }, evaluateScript(script) { evaluated.push(script); }, evaluateScriptWithCallback(_script, callback) { callback(null, playing ? JSON.stringify({url:options.url,title:"Played recording",kind:"video"}) : "null"); }, dispose() { this.disposed = true; } };
    views.push(view); return view;
  } };
  const app = { createBrowserWindow() { created++; return window; }, createWebContext(options) { const context = { ...options, disposed: false, dispose() { this.disposed = true; } }; contexts.push(context); return context; } };
  const commands = [];
  const opened = []; let picked = [];
  const sources = await createSourceBrowser({ profile, origin: "http://127.0.0.1:47870", media: await downloadMedia(profile, { async command(command) { commands.push(command); return { error: null }; }, async openPaths(paths) { opened.push(paths); return { error: null }; } }), chooseFiles: async () => picked, getApplication: async () => app });
  try {
    await sources.bridge.command({ type: "open-browser" });
    expect(views).toHaveLength(2);
    const toolbar = 1, page = 0;
    expect(views[toolbar].exposed).toEqual(["shravanamSources", "shravanamDesktop"]);
    expect(views[page].exposed).toEqual([]);
    expect(views[page].options.webContext).toBe(contexts[0]);
    expect(views[toolbar].options.webContext).toBeUndefined();
    expect(views[toolbar].options.navigationHandler("https://example.com")).toBe(false);
    expect(views[page].options.navigationHandler("file:///etc/passwd")).toBe(false);
    expect(views[page].options.navigationHandler("http://127.0.0.1:3000")).toBe(false);
    expect(views[page].options.newWindowHandler({ event: "new-window", target: "new-window" })).toBe(false);
    expect(views[toolbar].options.transparent).toBe(true);
    expect(views[page].bounds).toMatchObject({ y: 48, height: 752 });
    await sources.bridge.command({ type: "toolbar-overlay", value: true });
    expect(views[toolbar].bounds.height).toBe(800);
    expect(views[page].bounds).toMatchObject({ y: 48, height: 752 });
    await sources.bridge.command({ type: "toolbar-overlay", value: false });
    expect(views[toolbar].bounds.height).toBe(48);
    await sources.bridge.command({ type: "open-files" }); expect(opened).toHaveLength(0);
    picked = ["C:/Selected recording.mp3"];
    await sources.bridge.command({ type: "open-files" }); expect(opened).toEqual([picked]);
    expect((await sources.bridge.getState()).browserHistory).toEqual([]);
    playing = true;
    const visited = await sources.bridge.command({ type: "navigate", address: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42" });
    expect(visited.browserHistory[0]).toMatchObject({url:"https://www.youtube.com/watch?v=dQw4w9WgXcQ",title:"Played recording",kind:"video",thumbnail:"https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg"});
    playing = false;
    await sources.bridge.command({ type: "play", audioOnly: false });
    expect(commands).toEqual([{ type: "open-youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42", audioOnly: false }]);
    await sources.bridge.command({ type: "navigate", address: "https://www.audioveda.ru/audios/1762" });
    const reading = await sources.bridge.command({ type: "reader-mode", enabled: true });
    expect(reading.browser.reader).toBe(true);
    expect(evaluated).toContain(`${readerModeScript}(true)`);
    expect(JSON.parse(await readFile(join(profile, "source-preferences.json"), "utf8")).readerHosts).toEqual(["audioveda.ru"]);
    await sources.bridge.command({ type: "navigate", address: "https://audioveda.ru/audios/1763" });
    expect((await sources.bridge.getState()).browser.reader).toBe(true);
    evaluated.length = 0;
    expect((await sources.bridge.command({ type: "reader-mode", enabled: false })).browser.reader).toBe(false);
    expect(evaluated).toEqual([`${readerModeScript}(false)`]);
    await sources.bridge.command({ type: "close-browser" });
    expect(disposed).toBe(false);
    expect(hidden).toBe(true);
    expect(views.every(view => view.disposed)).toBe(true);
    expect(contexts[0].disposed).toBe(true);
    expect((await sources.bridge.getState()).browser.open).toBe(false);
    await sources.bridge.command({ type: "open-browser" });
    expect(created).toBe(1);
    expect(hidden).toBe(false);
    expect(views).toHaveLength(4);
    // Closing Browser plays the recording that was downloaded there, one time; a download from another page of the application does not play.
    const original = globalThis.fetch;
    globalThis.fetch = async () => new Response("ID3 fixture", { status: 200, headers: { "content-type": "audio/mpeg", "content-length": "11" } });
    try {
      commands.length = 0;
      await sources.bridge.command({ type: "download", url: "https://talks.example.org/one.mp3", audioOnly: true, quality: 720, fromBrowser: true });
      await sources.bridge.command({ type: "download", url: "https://talks.example.org/two.mp3", audioOnly: true, quality: 720 });
      expect(commands).toEqual([]);
      for (let round = 0; round < 2; round++) await sources.bridge.command({ type: "close-browser" });
      expect(commands).toEqual([{ type: "open-youtube", url: "https://talks.example.org/one.mp3", audioOnly: true }]);
      await sources.bridge.command({ type: "open-browser" });
      await sources.bridge.command({ type: "download", url: "https://talks.example.org/one.mp3", audioOnly: true, quality: 720, fromBrowser: true });
      sources.closeBrowser();
      expect(commands).toHaveLength(1);
    } finally { globalThis.fetch = original; }
  } finally { await sources.close(); }
});

test("an embedded browser uses the main window and releases only its own views", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "source-browser-embedded-"));
  const origin = "http://127.0.0.1:47870";
  const views = [], contexts = [], windowEvents = new Map(), activeStates = [];
  let size = { width: 900, height: 700 };
  let failToolbar = true, hidden = 0, disposed = 0;
  const window = {
    setMinimized() {}, show() {}, focus() {},
    hide() { hidden++; },
    dispose() { disposed++; },
    getInnerSize() { return size; },
    on(name, listener) { windowEvents.set(name, listener); },
    off(name, listener) { if (windowEvents.get(name) === listener) windowEvents.delete(name); },
    createWebview(options) {
      if (failToolbar && options.url.startsWith(origin)) throw new Error("Cannot create fixture toolbar");
      const { x, y, width, height } = options;
      const view = {
        options, bounds: { x, y, width, height }, exposed: [], disposed: false,
        on() {}, focus() {},
        url() { return this.options.url; },
        loadUrl(url) { this.options.url = url; },
        setBounds(bounds) { this.bounds = bounds; },
        expose(name) { this.exposed.push(name); },
        dispose() { this.disposed = true; },
      };
      views.push(view);
      return view;
    },
  };
  const app = {
    createBrowserWindow() { throw new Error("The main window already exists"); },
    createWebContext(options) {
      const context = { ...options, disposed: false, dispose() { this.disposed = true; } };
      contexts.push(context);
      return context;
    },
  };
  const sources = await createSourceBrowser({ profile, origin, media: await downloadMedia(profile), getApplication: async () => app, embedded: { window, setActive(active) { activeStates.push(active); } }, reachable: async url => !url.startsWith("https://plain.example/") });
  try {
    await expect(sources.bridge.command({ type: "open-browser" })).rejects.toThrow("Cannot create fixture toolbar");
    expect(views[0].disposed).toBe(true);
    expect(contexts[0].disposed).toBe(true);
    expect(activeStates.at(-1)).toBe(false);
    expect((await sources.bridge.getState()).browser.open).toBe(false);

    failToolbar = false;
    await sources.bridge.command({ type: "open-browser" });
    await sources.bridge.command({ type: "open-browser" });
    expect(views).toHaveLength(3);
    expect(activeStates.at(-1)).toBe(true);
    expect(windowEvents.has("close")).toBe(false);
    const [, page, toolbar] = views;
    expect(page.options).toMatchObject({ child: true, webContext: contexts[1] });
    expect(page.exposed).toEqual([]);
    expect(page.options.navigationHandler("https://example.com/")).toBe(true);
    expect(page.options.navigationHandler(origin)).toBe(false);
    expect(page.options.newWindowHandler({ event: "new-window", target: "new-window", url: "https://audioveda.ru/tags/146" })).toBe(false);
    // http:// opens over HTTPS; only a host whose HTTPS does not connect stays on HTTP, and the state marks it insecure.
    expect(page.options.navigationHandler("http://secure.example/a")).toBe(false);
    await Bun.sleep(10);
    expect(page.url()).toBe("https://secure.example/a");
    expect(page.options.navigationHandler("http://plain.example/a")).toBe(false);
    await Bun.sleep(10);
    expect(page.url()).toBe("http://plain.example/a");
    expect(page.options.navigationHandler("http://plain.example/b")).toBe(true);
    expect((await sources.bridge.getState()).browser).toMatchObject({ url: "http://plain.example/a", insecure: true });
    expect(page.options.navigationHandler("http://secure.example/b")).toBe(false);
    await Bun.sleep(10);
    expect(page.url()).toBe("https://secure.example/b");
    expect(toolbar.options).toMatchObject({ child: true, transparent: true, url: `${origin}/?tool=sources` });
    expect(toolbar.exposed).toContain("shravanamSources");
    expect(toolbar.options.navigationHandler("https://example.com/")).toBe(false);

    await sources.bridge.command({ type: "toolbar-overlay", value: true });
    size = { width: 720, height: 540 };
    windowEvents.get("resize")();
    expect(toolbar.bounds).toEqual({ x: 0, y: 0, width: 720, height: 540 });
    expect(page.bounds).toEqual({ x: 0, y: 48, width: 720, height: 492 });
    await sources.bridge.command({ type: "toolbar-overlay", value: false });
    expect(toolbar.bounds.height).toBe(48);
    expect(page.bounds.height).toBe(492);

    const address = "https://example.com/recording";
    await sources.bridge.command({ type: "navigate", address });
    await sources.bridge.command({ type: "close-browser" });
    expect(activeStates.at(-1)).toBe(false);
    expect(page.disposed).toBe(true);
    expect(toolbar.disposed).toBe(true);
    expect(contexts[1].disposed).toBe(true);
    await sources.bridge.command({ type: "open-browser" });
    expect(views[3].options.url).toBe(address);
    expect(views[4].bounds).toEqual({ x: 0, y: 0, width: 720, height: 48 });
    await sources.closeBrowser();
    expect(activeStates.at(-1)).toBe(false);
    expect((await sources.bridge.getState()).browser.open).toBe(false);
    await sources.bridge.command({ type: "open-browser" });
  } finally { await sources.close(); }
  expect(activeStates.at(-1)).toBe(false);
  expect(views.every(view => view.disposed)).toBe(true);
  expect(contexts.every(context => context.disposed)).toBe(true);
  expect(windowEvents.has("resize")).toBe(false);
  expect(hidden).toBe(0);
  expect(disposed).toBe(0);
});

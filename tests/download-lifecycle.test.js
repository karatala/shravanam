import { expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { EventEmitter } from "node:events";
import * as childProcess from "node:child_process";
import * as youtube from "../desktop/youtube.js";
import { createDownloads } from "../desktop/downloads.js";
import { downloadMedia } from "./open-library.ts";

const nativeTest = process.platform === "win32" ? test.skip : test;
nativeTest("downloads publish only completed files, cancel, retry, persist, and open through owned IDs", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "download-lifecycle-"));
  const executable = join(profile, "fake-downloader.js");
  await writeFile(executable, `#!/usr/bin/env bun
import { writeFile } from "node:fs/promises";
const args = Bun.argv.slice(2);
const output = args[args.indexOf("--output") + 1].replace("%(ext)s", "m4a");
console.log('TITLE:"Test media"');
console.log('PROGRESS:35.0%');
await Bun.sleep(300);
await writeFile(output, "downloaded fixture");
console.log('FILE:' + JSON.stringify(output));
`, { mode: 0o700 });
  const spawnProcess = childProcess.spawn;
  const discovery = spyOn(youtube, "findDownloader").mockResolvedValue(executable);
  const spawning = spyOn(childProcess, "spawn").mockImplementation((path, args, options) => {
    if (path !== executable) throw new Error("Test must not run a real downloader");
    return spawnProcess(path, args, options);
  });
  const opened = [];
  const media = { async openDownloaded(...args) { opened.push(args); } };
  let downloads;
  async function waitFor(status) {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) { if (downloads.snapshot()[0]?.status === status) return; await Bun.sleep(20); }
    throw new Error(`Expected ${status}: ${JSON.stringify(downloads.snapshot())}`);
  }
  try {
    downloads = await createDownloads(profile, await downloadMedia(profile, media));
    await downloads.download("https://youtu.be/dQw4w9WgXcQ", true, 720);
    const id = downloads.snapshot()[0].id;
    expect(downloads.snapshot()[0].status).toBe("downloading");
    await expect(downloads.open(id)).rejects.toThrow("not ready");
    await downloads.cancel(id);
    await waitFor("interrupted");
    await downloads.retry(id);
    await waitFor("ready");
    expect(downloads.snapshot()[0].name).toBe("Test media");
    expect(downloads.snapshot()[0]).not.toHaveProperty("filename");
    await downloads.close();
    downloads = await createDownloads(profile, await downloadMedia(profile, media));
    await downloads.open(id);
    expect(opened[0][1]).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(opened[0][2]).toBe(true);
    expect(await readFile(opened[0][0], "utf8")).toBe("downloaded fixture");
    expect(spawning).toHaveBeenCalledTimes(1);
  } finally { await downloads?.close(); spawning.mockRestore(); discovery.mockRestore(); }
});

test("playlist downloads run sequentially and register source filenames before becoming ready", async () => {
  const profile = await mkdtemp(join(resolve("tmp"), "download-queue-"));
  const discovery = spyOn(youtube, "findDownloader").mockResolvedValue("mock-downloader");
  const registered = [], started = [];
  let finish;
  const media = { async registerDownloaded(path, url) { registered.push({path,url}); } };
  const spawning = spyOn(childProcess, "spawn").mockImplementation((_executable, args) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    const url = args.at(-1), output = args[args.indexOf("--output") + 1].replace("%(ext)s", "m4a");
    started.push(url);
    finish = async () => {
      await writeFile(output, "fixture");
      child.stdout.end("TITLE:" + JSON.stringify("Recording") + "\nFACTS:NA|128\nFILE:" + JSON.stringify(output) + "\n");
      child.stderr.end();
      child.emit("close", 0);
    };
    return child;
  });
  const urls = ["https://www.youtube.com/watch?v=dQw4w9WgXcQ","https://www.youtube.com/watch?v=jNQXAC9IVRw"];
  let downloads;
  async function until(condition) {
    // The full test run shares the processor with many files, so a waiting step can take seconds there; the deadline only stops a queue that never finishes.
    const deadline = Date.now() + 10000;
    while (!condition()) {
      if (Date.now() > deadline) throw new Error("The download queue did not finish");
      await Bun.sleep(20);
    }
  }
  try {
    downloads = await createDownloads(profile, await downloadMedia(profile, media));
    await downloads.playlist(urls, true, 720);
    expect(downloads.snapshot().map(item => item.status)).toEqual(["downloading","queued"]);
    await until(() => started.length === 1);
    await finish();
    await until(() => started.length === 2);
    expect(downloads.snapshot()[0].status).toBe("ready");
    expect(registered[0].path).toEndWith("yt_dQw4w9WgXcQ.m4a");
    await finish();
    await until(() => downloads.snapshot().every(item => item.status === "ready"));
    expect(registered.map(item => item.url)).toEqual(urls);
    expect(started).toEqual(urls);
  } finally { if (finish && downloads?.snapshot().some(item => item.status === "downloading")) await finish(); await downloads?.close(); spawning.mockRestore(); discovery.mockRestore(); }
}, 30000);

test("queue control changes the order, pauses the running download and keeps the choice after a restart", async () => {
  const profile = await mkdtemp(join(resolve("tmp"), "download-control-"));
  const discovery = spyOn(youtube, "findDownloader").mockResolvedValue("mock-downloader");
  const started = [];
  const spawning = spyOn(childProcess, "spawn").mockImplementation((_executable, args) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.end = () => child.emit("close", 1);
    started.push({ url: args.at(-1), child });
    return child;
  });
  const urls = ["dQw4w9WgXcQ", "jNQXAC9IVRw", "vejUfsSFYaM"].map(id => `https://www.youtube.com/watch?v=${id}`);
  const until = async condition => { for (let attempt = 0; attempt < 150; attempt++) { if (condition()) return; await Bun.sleep(20); } throw new Error("The expected state did not appear"); };
  let downloads;
  const states = () => downloads.snapshot().map(item => `${urls.indexOf(item.url)} ${item.status}`);
  try {
    downloads = await createDownloads(profile, await downloadMedia(profile));
    await downloads.playlist(urls, true, 720);
    await until(() => started.length === 1);
    const ids = downloads.snapshot().map(item => item.id);
    await downloads.control("move", [ids[2]], ids[1]);
    expect(states()).toEqual(["0 downloading", "2 queued", "1 queued"]);
    await downloads.control("pause", [ids[0], ids[1]]);
    started[0].child.end();
    await until(() => started.length === 2);
    expect(states()).toEqual(["0 paused", "2 downloading", "1 paused"]);
    await downloads.control("cancel", [ids[2]]);
    started[1].child.end();
    await until(() => states()[1] === "2 interrupted");
    await downloads.close();
    downloads = await createDownloads(profile, await downloadMedia(profile));
    expect(states()).toEqual(["0 paused", "2 interrupted", "1 paused"]);
    await downloads.control("resume", [ids[1]]);
    await until(() => started.length === 3);
    expect(started[2].url).toBe(urls[1]);
  } finally { const closing = downloads?.close(); for (const { child } of started) child.end(); await closing; spawning.mockRestore(); discovery.mockRestore(); }
});

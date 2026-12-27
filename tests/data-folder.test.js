import { test, expect } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createDataFolder } from "../desktop/data-folder.js";
/** The exchange keeps the chosen folder in config.ini. */
function exchange() { let path = ""; const value = { folder: () => path, setFolder: async next => { path = next; }, webdav: () => ({ url: "", user: "", rememberSupported: false }), request: async command => ({ command }) }; return () => value; }
test("selected data folder survives restart, preserves old files and leaves cancel unchanged", async () => {
  await mkdir("tmp", { recursive: true });
  // A new folder for each run: a folder that an earlier run left with the same process id made the first state "prompted".
  const root = await mkdtemp(resolve("tmp", "data-folder-"));
  const profile = join(root, "profile"), folder = join(root, "user-cloud");
  await mkdir(profile, { recursive: true }); await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "user.txt"), "Keep");
  const saved = exchange(), owner = await createDataFolder(profile, async () => folder, undefined, saved);
  expect((await owner.request({ type: "state" })).prompted).toBe(false);
  expect((await owner.request({ type: "choose" })).configured).toBe(true);
  expect(await owner.request({ type: "exchange", command: { type: "sync" } })).toEqual({ command: { type: "sync" } });
  const restarted = await createDataFolder(profile, async () => null, undefined, saved);
  expect((await restarted.request({ type: "choose" })).label).toBe(folder);
  await restarted.request({ type: "disconnect" });
  expect((await restarted.request({ type: "state" })).configured).toBe(false);
  expect(await readFile(join(folder, "user.txt"), "utf8")).toBe("Keep");
  await expect(owner.request({ type: "read", name: "user.txt" })).rejects.toThrow();
});
test("the app data folder is shown and opened without changing the selected folder", async () => {
  await mkdir("tmp", { recursive: true });
  const profile = await mkdtemp(resolve("tmp", "data-folder-")), opened = [];
  await mkdir(profile, { recursive: true });
  const owner = await createDataFolder(profile, async () => null, async path => { opened.push(path); });
  expect(await owner.request({ type: "profile" })).toEqual({ path: profile });
  await owner.request({ type: "open-profile" });
  expect(opened).toEqual([profile]);
  expect((await owner.request({ type: "state" })).configured).toBe(false);
  await expect(owner.request({ type: "open-profile", path: "C:\\Windows" })).rejects.toThrow();
});

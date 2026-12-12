import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { createDesktopWebUpdates } from "../desktop/web-updates.js";
import { prepareWebUpdate, webUpdateZip } from "../scripts/prepare-web-update";
import { unpackWebUpdate } from "@karatala/karatala-ts/web-updater/zip";
import { flushApplicationWrites, registerApplicationWriter } from "../src/application-writes";

const builtin = { appId: "org.karatala.shravanam", runtime: "1".repeat(64), revision: "a".repeat(40), version: "v1", sequence: 100 };
const build = { ...builtin, revision: "b".repeat(40), version: "v2", sequence: 101 };
async function directory() { await mkdir("tmp", { recursive: true }); return mkdtemp(join(resolve("tmp"), "web-updates-")); }
function updateFetch() {
  const archive = webUpdateZip(new Map([["index.html", Buffer.from("new complete interface")], ["app-build.json", Buffer.from(JSON.stringify(build))], ["assets/new.js", Buffer.from("new code")]]));
  const checksum = createHash("sha256").update(archive).digest("hex");
  const prefix = "https://github.com/karatala/shravanam/releases/download/v2/";
  const name = "shravanam-v2-web-update.zip", manifestName = "shravanam-v2-web-update.json";
  const manifest = { ...build, format: 1, archive: { name, size: archive.length, sha256: checksum } };
  const original = globalThis.fetch;
  globalThis.fetch = (async input => {
    const url = String(input);
    if (url === "https://api.github.com/repos/karatala/shravanam/releases/latest") return Response.json({ tag_name: "v2", assets: [{ name: manifestName, browser_download_url: prefix + manifestName, size: 500 }, { name, browser_download_url: prefix + name, size: archive.length }] });
    if (url === prefix + manifestName) return Response.json(manifest);
    if (url === prefix + name) return new Response(archive);
    throw new Error("Unexpected update request");
  }) as typeof fetch;
  return () => { globalThis.fetch = original; };
}
test("desktop stages a complete map and activation waits for saved paused state", async () => {
  const restore = updateFetch();
  try {
    const root = await directory(); let saved = false;
    const updates = await createDesktopWebUpdates(root, builtin, true, async () => { if (!saved) throw new Error("save failed"); });
    expect((await updates!.request("prepare")).kind).toBe("available"); expect(updates!.files()).toBeUndefined();
    await expect(updates!.request("apply")).rejects.toThrow("save failed"); expect(updates!.files()).toBeUndefined();
    saved = true; expect((await updates!.request("apply")).kind).toBe("available");
    expect(Object.keys(updates!.files()!).sort()).toEqual(["/app-build.json", "/assets/new.js", "/index.html"]);
    expect(await readFile(updates!.files()!["/index.html"], "utf8")).toBe("new complete interface");
    await updates!.request("ready"); expect(await updates!.rollback()).toBe(false);
    const restarted = await createDesktopWebUpdates(root, builtin, true, async () => {});
    expect(await readFile(restarted!.files()!["/app-build.json"], "utf8")).toBe(JSON.stringify(build));
  } finally { restore(); }
});
test("an unconfirmed trial rolls back and a failed bundle cannot be installed repeatedly", async () => {
  const restore = updateFetch();
  try {
    const root = await directory(), updates = await createDesktopWebUpdates(root, builtin, true, async () => {});
    await updates!.request("prepare"); await updates!.request("apply"); expect(await updates!.rollback()).toBe(true); expect(updates!.files()).toBeUndefined();
    await expect(updates!.request("prepare")).rejects.toThrow("failed to start");
    expect(await createDesktopWebUpdates(await directory(), builtin, false, async () => {})).toBeNull();
  } finally { restore(); }
});
test("the current asset list excludes stale files and the resulting ZIP round-trips exact bytes", async () => {
  const root = await directory(), out = join(root, "out");
  await writeFile(join(root, "index.html"), "interface"); await writeFile(join(root, "app-build.json"), JSON.stringify(build)); await writeFile(join(root, "old.js"), "stale");
  await writeFile(join(root, "asset-list.json"), JSON.stringify(["index.html", "app-build.json"]));
  const result = await prepareWebUpdate(root, out), files = unpackWebUpdate(await readFile(join(out, result.archiveName)));
  expect([...files.keys()]).toEqual(["index.html", "app-build.json"]); expect(Buffer.from(files.get("index.html")!).toString()).toBe("interface");
  expect(result.manifest.archive.size).toBe((await readFile(join(out, result.archiveName))).length);
});
test("update write barriers retain a failed draft and do not continue to later activation work", async () => {
  const events: string[] = [];
  const removeFirst = registerApplicationWriter(async () => { events.push("draft"); throw new Error("Retained failed draft"); });
  const removeSecond = registerApplicationWriter(async () => { events.push("later"); });
  try { await expect(flushApplicationWrites()).rejects.toThrow("Retained failed draft"); expect(events).toEqual(["draft"]); }
  finally { removeFirst(); removeSecond(); }
});

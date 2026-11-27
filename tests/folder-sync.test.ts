import { test, expect } from "bun:test";
import { encodeArchive, decodeArchive } from "../src/data/archive";
import { inspectFolder, publishFolder, applyFolder, latestFolderFiles, validFolderRequest, type FolderBridge, type DataFolderState } from "../src/data/folder-sync";
import type { Library } from "../src/data/model";
const firstDevice = "d" + "a".repeat(32), secondDevice = "d" + "b".repeat(32);
const library = (title = "One"): Library => ({ schemaVersion: 1, records: [{ id: "media-one", kind: "media", updatedAt: 1, value: { title, mediaType: "audio", file: null, sourceId: null } }] });
function fixture() {
  const files = new Map<string, string>();
  const state: DataFolderState = { supported: true, configured: true, prompted: true, available: true, label: "Test folder" };
  const bridge: FolderBridge = { state: async () => state, choose: async () => state, dismissSetup: async () => state, disconnect: async () => state,
    list: async () => ({ files: [...files].map(([name, text]) => ({ name, size: new TextEncoder().encode(text).length })) }), read: async ({ name }) => ({ text: files.get(name)! }), write: async ({ name, text }) => { if (files.has(name)) throw new Error("Exists"); files.set(name, text); }, remove: async ({names}) => { names.forEach(name => files.delete(name)); } };
  return { bridge, files };
}
test("folder publications are immutable, skip unchanged copies and choose numeric sequences", async () => {
  const { bridge, files } = fixture();
  expect((await publishFolder(bridge, firstDevice, await encodeArchive(library()))).written).toBe(true);
  expect((await publishFolder(bridge, firstDevice, await encodeArchive(library()))).written).toBe(false);
  await publishFolder(bridge, firstDevice, await encodeArchive(library("Two")));
  expect(files.size).toBe(2);
  expect((await decodeArchive(files.get(`${firstDevice}-1.json`)!)).payload.records[0].value).toHaveProperty("title", "One");
  const latest = latestFolderFiles([{ name: `${firstDevice}-9.json`, size: 10 }, { name: `${firstDevice}-10.json`, size: 10 }]);
  expect(latest.get(firstDevice)?.sequence).toBe(10);
});
test("folder preview preserves concurrent versions and rejects changed reviews", async () => {
  const { bridge } = fixture();
  await publishFolder(bridge, secondDevice, await encodeArchive(library("Other device")));
  const local = library();
  const review = await inspectFolder(bridge, local);
  expect(review.conflicts).toBe(1);
  expect((await decodeArchive(await applyFolder(bridge, local, review.token))).payload.records.length).toBe(2);
  await publishFolder(bridge, secondDevice, await encodeArchive(library("New edit")));
  await expect(applyFolder(bridge, local, review.token)).rejects.toThrow();
});
test("partial remote publications never import and failed own publications can be retried", async () => {
  const { bridge, files } = fixture();
  files.set(`${secondDevice}-1.json`, "partial");
  const waiting = await inspectFolder(bridge, library());
  expect(waiting.incomplete).toBe(1);
  expect(waiting.changed).toBe(false);
  files.clear();
  files.set(`${firstDevice}-1.json`, "");
  const result = await publishFolder(bridge, firstDevice, await encodeArchive(library()));
  expect(result.name).toBe(`${firstDevice}-2.json`);
  expect(files.get(`${firstDevice}-1.json`)).toBe("");
  expect((await inspectFolder(bridge, library())).conflicts).toBe(0);
});
test("folder bridge refuses arbitrary paths, oversized files and extra keys", () => {
  expect(validFolderRequest({ type: "read", name: "../../library.json" })).toBe(false);
  expect(validFolderRequest({ type: "read", name: `${firstDevice}-1.json` })).toBe(true);
  expect(validFolderRequest({ type: "state", path: "private" })).toBe(false);
  expect(() => latestFolderFiles([{ name: `${firstDevice}-1.json`, size: 17 * 1024 * 1024 }])).toThrow();
});

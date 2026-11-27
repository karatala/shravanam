import { expect, test } from "bun:test";
import { inspectFolderCleanup, applyFolderCleanup, validCleanupNames } from "../src/data/folder-cleanup";
import { encodeArchive } from "../src/data/archive";
import { validFolderRequest, type FolderBridge } from "../src/data/folder-sync";
import { createDataFolder } from "../desktop/data-folder.js";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
const deviceId = "d" + "a".repeat(32), otherDevice = "b" + "b".repeat(32);
async function fixture() {
  const files = new Map<string,string>();
  const text = await encodeArchive({schemaVersion:1,records:[]});
  for (let idx = 1; idx <= 7; idx++) files.set(`${deviceId}-${idx}.json`, text);
  files.set(`${otherDevice}-1.json`, text); files.set("personal.json", "Personal");
  let removed: string[] = [];
  const bridge = { list: async () => ({files:[...files].map(([name,text]) => ({name,size:text.length}))}), read: async ({name}:{name:string}) => ({text:files.get(name)!}), remove: async ({names}:{names:string[]}) => { removed = names; names.forEach(name=>files.delete(name)); } } as FolderBridge;
  return {bridge,files,text,removed:()=>removed};
}
test("manual cleanup retains three checked own publications and all foreign files", async () => {
  const {bridge,files,removed} = await fixture();
  const preview = await inspectFolderCleanup(bridge,deviceId);
  expect(preview.names).toEqual([4,3,2,1].map(sequence=>`${deviceId}-${sequence}.json`));
  expect(await applyFolderCleanup(bridge,preview)).toBe(4);
  expect(removed()).toHaveLength(4);
  expect([...files.keys()]).toContain(`${otherDevice}-1.json`); expect(files.get("personal.json")).toBe("Personal");
  expect([5,6,7].every(sequence=>files.has(`${deviceId}-${sequence}.json`))).toBe(true);
});
test("cleanup preserves verified fallback copies and rejects a stale review", async () => {
  const {bridge,files,text,removed} = await fixture();
  files.set(`${deviceId}-8.json`, "partial");
  const preview = await inspectFolderCleanup(bridge,deviceId);
  expect(preview.names).not.toContain(`${deviceId}-5.json`);
  files.set(`${deviceId}-9.json`,text);
  await expect(applyFolderCleanup(bridge,preview)).rejects.toMatchObject({code:"changed"});
  expect(removed()).toEqual([]);
  expect(validCleanupNames([...files].map(([name,text])=>({name,size:text.length})),deviceId,[`${deviceId}-9.json`])).toBe(false);
  expect(validFolderRequest({type:"remove",deviceId,names:[`${otherDevice}-1.json`]})).toBe(false);
  expect(validFolderRequest({type:"remove",deviceId,names:["../personal.json"]})).toBe(false);
});
test("desktop cleanup independently guards device identity and newest copies", async () => {
  await mkdir(resolve("tmp"),{recursive:true}); const root=await mkdtemp(join(resolve("tmp"),"cleanup-")), profile=join(root,"profile"), folder=join(root,"folder");
  await mkdir(profile); await mkdir(folder); await writeFile(join(profile,"library.json"),JSON.stringify({identity:{prefix:deviceId}}));
  const {text}=await fixture(); for(let idx=1;idx<=5;idx++)await writeFile(join(folder,`${deviceId}-${idx}.json`),text);
  await writeFile(join(folder,`${otherDevice}-1.json`),text); await writeFile(join(folder,"user.txt"),"Keep");
  const owner=await createDataFolder(profile,async()=>folder); await owner.request({type:"choose"});
  await expect(owner.request({type:"remove",deviceId:otherDevice,names:[`${otherDevice}-1.json`]})).rejects.toThrow();
  await expect(owner.request({type:"remove",deviceId,names:[`${deviceId}-5.json`]})).rejects.toThrow();
  await owner.request({type:"remove",deviceId,names:[`${deviceId}-1.json`,`${deviceId}-2.json`]});
  expect((await owner.request({type:"list"})).files).toHaveLength(4); expect(await readFile(join(folder,"user.txt"),"utf8")).toBe("Keep");
});

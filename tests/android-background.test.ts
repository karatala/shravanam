import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { backgroundRequest, type BackgroundRequest } from "../src/data/android-background";
import { runBackground } from "../src/android-background-runtime";
import { decodeArchive, decodeArchiveSync, encodeArchive, encodeArchiveSync } from "../src/data/archive";
import { readAndroidRecords } from "../src/data/android-records";
import { newSyncState, stampLocalChanges } from "../src/data/causal";
import { canonical, defaultSettings, type Library } from "../src/data/model";
import { utf8Bytes, utf8Length } from "../src/data/utf8";
import type { PlaybackFacts } from "../src/android-data";
import { makeMediaManifest, mediaManifestName } from "../src/data/media-folder";
import type { FileIdentity } from "../src/data/model";
const deviceId = "d" + "a".repeat(32), otherDevice = "d" + "b".repeat(32);
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const invoke = (request: BackgroundRequest) => backgroundRequest(request, hash) as any;
const file = { id: "f".repeat(64), name: "Запись", kind: "video" as const, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", position: 52, duration: 240, completed: false };
const facts: PlaybackFacts = { revision: "r1", currentId: file.id, files: [file], settings: defaultSettings, history: [{ id: "h-android-session-1", file, value: { mediaId: file.id, startedAt: 10, endedAt: 20, from: 50, to: 52 } }], bookmarks: [{file, marker:{id:"mark",kind:"bookmark",time:51,createdAt:15}}] };
const initial = () => invoke({ type: "collect", store: null, facts, now: 100, deviceId }).store as string;
function edited(source: Library, position: number, owner: string) { const target = structuredClone(source), progress = target.records.find(record => record.kind === "progress")!; if (progress.kind === "progress") progress.value.position = position; return stampLocalChanges(source, target, owner, newSyncState()); }

test("sync archive codec matches async consumers and UTF8 rules without browser globals", async () => {
  for (const text of ["", "English Русский 日本語 😀", "\ud800x\udc00"]) { expect(utf8Bytes(text)).toEqual(new TextEncoder().encode(text)); expect(utf8Length(text)).toBe(new TextEncoder().encode(text).length); }
  const library = readAndroidRecords(initial()).library, archive = encodeArchiveSync(library, hash, 100);
  expect((await decodeArchive(archive)).payload).toEqual(library);
  expect(decodeArchiveSync(await encodeArchive(library), hash).payload).toEqual(library);
  const result = JSON.parse(runBackground(JSON.stringify({type:"check-archive",text:archive}), (operation, value) => operation === "sha256" ? hash(value) : JSON.stringify(new URL(value)))); expect(result.valid).toBe(true);
});

test("headless collection persists history, bookmark, deliberate position and outbox once before acknowledgement", () => {
  const first = invoke({type:"collect",store:null,facts,now:100,deviceId}), store = readAndroidRecords(first.store);
  expect(first.ack).toEqual({"h-android-session-1":20});expect(store.library.records.filter(record=>record.kind==="history")).toHaveLength(1);expect(store.library.records.filter(record=>record.kind==="bookmark")).toHaveLength(1);expect(store.sync!.pending.length).toBeGreaterThan(0);
  const repeated=invoke({type:"collect",store:first.store,facts,now:200});expect(repeated.store).toBe(first.store);expect(repeated.ack).toEqual(first.ack);
  const rewound=invoke({type:"collect",store:first.store,facts:{...facts,files:[{...file,position:12}]},now:300});expect(readAndroidRecords(rewound.store).library.records.find(record=>record.kind==="progress")!.value).toMatchObject({position:12});
});

test("verified publication only acknowledges captured changes and leaves a newer checkpoint queued", () => {
  const first=initial(), publication=invoke({type:"publish",store:first,files:[],own:null,now:100});expect(publication.name).toBe(deviceId+"-1.json");expect(publication.written).toBe(true);expect(publication.text).not.toContain(file.id);
  const next=invoke({type:"collect",store:first,facts:{...facts,files:[{...file,position:17}]},now:200}), acknowledged=invoke({type:"ack",store:next.store,changes:publication.changes});expect(readAndroidRecords(acknowledged.store).sync!.pending).toHaveLength(1);
  const unchanged=invoke({type:"publish",store:first,files:[{name:publication.name,size:utf8Length(publication.text)}],own:publication.text,now:300});expect(unchanged).toMatchObject({written:false,name:null,text:null});
});

test("paused headless merge persists recovery and waits for a matching projection acknowledgement", () => {
  const before=initial(), local=readAndroidRecords(before), incoming=edited(local.library,19,otherDevice), archive=encodeArchiveSync(incoming,hash,200);
  const result=invoke({type:"merge",store:before,archives:[archive],facts,paused:true,now:300}), changed=readAndroidRecords(result.store);expect(result.changed).toBe(true);expect(changed.previous!.library).toEqual(local.library);expect(result.pending.positions[file.id]).toMatchObject({position:19});
  expect(invoke({type:"collect",store:result.store,facts,now:400}).store).toBe(result.store);
  expect(invoke({type:"project-clear",store:result.store,expectedPending:{positions:{}}})).toMatchObject({store:result.store,cleared:false});
  const cleared=invoke({type:"project-clear",store:result.store,expectedPending:result.pending});expect(cleared.cleared).toBe(true);expect(readAndroidRecords(cleared.store).pending).toBeNull();
  const checkpoint=invoke({type:"collect",store:cleared.store,facts:{...facts,files:[{...file,position:19}]},now:500});expect(readAndroidRecords(checkpoint.store).library).toEqual(changed.library);
});

test("background merges skip playing, visible interface and concurrent edits without changing local data", () => {
  const before=initial(), base=readAndroidRecords(before).library, incoming=encodeArchiveSync(edited(base,19,otherDevice),hash,200);
  expect(invoke({type:"merge",store:before,archives:[incoming],facts,paused:false,now:300})).toMatchObject({store:before,changed:false,blocked:"playing"});
  expect(invoke({type:"merge",store:before,archives:[incoming],facts,paused:true,interfaceVisible:true,now:300})).toMatchObject({store:before,changed:false,blocked:"visible"});
  const newer=invoke({type:"collect",store:before,facts:{...facts,files:[{...file,position:30}]},now:300}).store;
  expect(invoke({type:"merge",store:newer,archives:[incoming],facts,paused:true,now:400})).toMatchObject({store:newer,changed:false,conflicts:1});
});

test("Play then Pause after a folder commit invalidates pending rewind and saves the newer user position", () => {
  const before=initial(), incoming=encodeArchiveSync(edited(readAndroidRecords(before).library,19,otherDevice),hash,200), merged=invoke({type:"merge",store:before,archives:[incoming],facts,paused:true,now:300});expect(merged.pending.expectedRevision).toBe("r1");
  const active=invoke({type:"collect",store:merged.store,facts:{...facts,revision:"r3",files:[{...file,position:67}]},now:400}), saved=readAndroidRecords(active.store);
  expect(saved.pending).toBeNull();expect(saved.library.records.find(record=>record.kind==="progress")!.value).toMatchObject({position:67});expect(saved.sync!.pending.length).toBeGreaterThan(0);expect(saved.previous!.library).toEqual(readAndroidRecords(before).library);
});

test("folder plan bounds fallback reads and rejects duplicate provider names and broken archives", () => {
  const files=Array.from({length:12},(_,idx)=>({name:`${deviceId}-${idx+1}.json`,size:100})),result=invoke({type:"folder-plan",files});expect(result.groups[0].files).toHaveLength(10);expect(result.groups[0].files[0].name).toBe(deviceId+"-12.json");
  expect(()=>invoke({type:"folder-plan",files:[files[0],files[0]]})).toThrow("changed");expect(invoke({type:"check-archive",text:"partially copied"}).valid).toBe(false);
  const archive=JSON.parse(encodeArchiveSync(readAndroidRecords(initial()).library,hash,100));archive.sha256="0".repeat(64);expect(invoke({type:"check-archive",text:JSON.stringify(archive)}).valid).toBe(false);
});

test("headless checked media binding keeps source identity, position and notes and rejects a changed queued target", () => {
  const before=initial(), saved=readAndroidRecords(before), media=saved.library.records.find(record=>record.kind==="media")!, restored={mediaId:media.id,key:"a".repeat(64),kind:"audio" as const,file:{name:"media.webm",size:100,lastModified:1,sha256:"1".repeat(64)}};
  const result=invoke({type:"media-bind",store:before,restored,expected:canonical(media),now:200}), next=readAndroidRecords(result.store), bound=next.library.records.find(record=>record.id===media.id)!;
  expect(bound.value).toMatchObject({sourceId:media.value.sourceId,mediaType:"video",file:restored.file});expect(next.bindings[restored.key].mediaId).toBe(media.id);expect(result.pending.positions[restored.key].position).toBe(52);expect(next.library.records.filter(record=>record.kind==="history")).toHaveLength(1);
  expect(()=>invoke({type:"media-bind",store:result.store,restored,expected:canonical(media),now:300})).toThrow("changed");expect(next.sync!.pending.length).toBeGreaterThan(0);
});

test("auto media plans match actual sidecar bytes, skip completed copies and give changed files a new queue key", () => {
  const store=readAndroidRecords(initial()), before=store.library, file={name:"Book.mp3",size:10,lastModified:3,sha256:"1".repeat(64)}, media=store.library.records.find(record=>record.kind==="media")!;
  const withFile=(identity:FileIdentity|null)=>{const copy=structuredClone(before),record=copy.records.find(record=>record.id===media.id)!;if(record.kind==="media")record.value.file=identity;return JSON.stringify({...store,library:stampLocalChanges(before,copy,deviceId,newSyncState())});};
  const text=JSON.stringify(makeMediaManifest(media.id,"Book","audio",file)), entry={name:mediaManifestName(JSON.parse(text)),text,blobSize:10};
  const plan=(source=withFile(file),manifests=[entry],queueRequests:any[]=[])=>invoke({type:"plan-media",store:source,availableIds:[media.id],manifests,queueRequests}).requests;
  expect(plan()).toEqual([]);expect(plan(withFile(file),[{...entry,blobSize:null} as any])).toHaveLength(1);
  const next=plan(withFile(file),[])[0];expect(next.sourceRevision).toBe(hash(canonical(file)));expect(plan(withFile(file),[],[next])).toEqual([]);
  expect(plan(withFile(file),[],Array.from({length:256},(_,idx)=>({type:"media",mediaId:"other-"+idx,direction:"copy"})))).toEqual([]);
  const different={...file,size:20,sha256:"2".repeat(64)},changed=plan(withFile(different),[entry],[next]);expect(changed).toHaveLength(1);expect(changed[0].sourceRevision).not.toBe(next.sourceRevision);
  expect(plan(withFile({...file,sha256:undefined}))).toEqual([]);expect(plan(withFile({...file,name:"Changed.mp3",sha256:undefined}))).toHaveLength(1);expect(plan(withFile(null),[])).toEqual([]);
  const renamed=JSON.parse(withFile(file));renamed.library.records.find((record:any)=>record.id===media.id).value.title="New title";
  expect(invoke({type:"check-media-source",store:JSON.stringify(renamed),mediaId:media.id,sourceRevision:next.sourceRevision}).valid).toBe(true);
  expect(invoke({type:"check-media-source",store:withFile(different),mediaId:media.id,sourceRevision:next.sourceRevision}).valid).toBe(false);
  expect(invoke({type:"check-media-source",store:withFile(file),mediaId:"missing",sourceRevision:next.sourceRevision}).valid).toBe(false);
});

test("caching a restored key clears only that matching projection and keeps other playback values", () => {
  const source=readAndroidRecords(initial()), key="a".repeat(64), other="b".repeat(64), value={position:67,duration:240,completed:false};
  source.pending={positions:{[key]:value,[other]:{...value,position:19}},settings:defaultSettings,expectedRevision:"r1"};
  const store=JSON.stringify(source), expectedPending=structuredClone(source.pending), result=invoke({type:"project-clear-key",store,key,expectedPending});
  expect(result.cleared).toBe(true);expect(result.pending).toEqual({positions:{[other]:{...value,position:19}},settings:defaultSettings,expectedRevision:"r1"});expect(readAndroidRecords(result.store).library).toEqual(source.library);
  expect(invoke({type:"project-clear-key",store:result.store,key:other,expectedPending})).toMatchObject({store:result.store,cleared:false});
  source.pending={positions:{[key]:value},expectedRevision:"r1"};const only=invoke({type:"project-clear-key",store:JSON.stringify(source),key,expectedPending:source.pending});expect(only.pending).toBeNull();expect(readAndroidRecords(only.store).pending).toBeNull();
});

test("restoring an inactive copy uses the latest bound native position and never collects its new zero-position key", () => {
  const before=initial(), saved=readAndroidRecords(before), media=saved.library.records.find(record=>record.kind==="media")!, key="a".repeat(64), identity={name:"media.webm",size:100,lastModified:1,sha256:"1".repeat(64)};
  const native={...facts,revision:"r3",files:[{...file,position:67},{id:key,name:identity.name,kind:"audio" as const,file:identity,position:0,duration:240,completed:false}]};
  const bound=invoke({type:"media-bind",store:before,restored:{mediaId:media.id,key,kind:"audio",file:identity},expected:canonical(media),facts:native,now:300});expect(bound.pending.positions[key].position).toBe(67);expect(readAndroidRecords(bound.store).library.records.filter(record=>record.kind==="media")).toHaveLength(1);
  const cached=invoke({type:"project-clear-key",store:bound.store,key,expectedPending:bound.pending});const checkpoint=invoke({type:"collect",store:cached.store,facts:{...native,revision:"r4",files:native.files.map(value=>value.id===key?{...value,position:67}:value)},now:400});expect(readAndroidRecords(checkpoint.store).library.records.find(record=>record.kind==="progress")!.value).toMatchObject({position:67});
});

import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { backgroundRequest, type BackgroundRequest } from "../src/data/android-background";
import { runBackground } from "../src/android-background-runtime";
import { decodeArchive, decodeArchiveSync, encodeArchive, encodeArchiveSync } from "../src/data/archive";
import { readAndroidRecords } from "../src/data/android-records";
import { defaultSettings } from "../src/data/model";
import { utf8Bytes, utf8Length } from "../src/data/utf8";
import type { PlaybackFacts } from "../src/android-data";
const deviceId = "d" + "a".repeat(32);
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const invoke = (request: BackgroundRequest) => backgroundRequest(request, hash) as any;
const file = { id: "f".repeat(64), name: "Запись", kind: "video" as const, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", position: 52, duration: 240, completed: false };
const facts: PlaybackFacts = { revision: "r1", currentId: file.id, files: [file], settings: defaultSettings, history: [{ id: "h-android-session-1", file, value: { mediaId: file.id, startedAt: 10, endedAt: 20, from: 50, to: 52 } }], bookmarks: [{file, marker:{id:"mark",kind:"bookmark",time:51,createdAt:15}}] };
const initial = () => invoke({ type: "collect", store: null, facts, now: 100, deviceId }).store as string;

test("sync archive codec matches async consumers and UTF8 rules without browser globals", async () => {
  for (const text of ["", "English Русский 日本語 😀", "\ud800x\udc00"]) { expect(utf8Bytes(text)).toEqual(new TextEncoder().encode(text)); expect(utf8Length(text)).toBe(new TextEncoder().encode(text).length); }
  const library = readAndroidRecords(initial()).library, archive = encodeArchiveSync(library, hash, 100);
  expect((await decodeArchive(archive)).payload).toEqual(library);
  expect(decodeArchiveSync(await encodeArchive(library), hash).payload).toEqual(library);
  const result = JSON.parse(runBackground(JSON.stringify({type:"collect",store:null,facts,now:100,deviceId}), (operation, value) => operation === "sha256" ? hash(value) : JSON.stringify(new URL(value)))); expect(result.store).toBe(initial());
});

test("headless collection persists history, bookmark, deliberate position and outbox once before acknowledgement", () => {
  const first = invoke({type:"collect",store:null,facts,now:100,deviceId}), store = readAndroidRecords(first.store);
  expect(first.ack).toEqual({"h-android-session-1":20});expect(store.library.records.filter(record=>record.kind==="history")).toHaveLength(1);expect(store.library.records.filter(record=>record.kind==="bookmark")).toHaveLength(1);expect(store.sync!.pending.length).toBeGreaterThan(0);
  const repeated=invoke({type:"collect",store:first.store,facts,now:200});expect(repeated.store).toBe(first.store);expect(repeated.ack).toEqual(first.ack);
  const rewound=invoke({type:"collect",store:first.store,facts:{...facts,files:[{...file,position:12}]},now:300});expect(readAndroidRecords(rewound.store).library.records.find(record=>record.kind==="progress")!.value).toMatchObject({position:12});
});

test("headless checked media binding keeps source identity, position and notes", () => {
  const before=initial(), saved=readAndroidRecords(before), media=saved.library.records.find(record=>record.kind==="media")!, restored={mediaId:media.id,key:"a".repeat(64),kind:"audio" as const,file:{name:"media.webm",size:100,lastModified:1,sha256:"1".repeat(64)}};
  const result=invoke({type:"media-bind",store:before,restored,now:200}), next=readAndroidRecords(result.store), bound=next.library.records.find(record=>record.id===media.id)!;
  expect(bound.value).toMatchObject({sourceId:media.value.sourceId,mediaType:"video",file:restored.file});expect(next.bindings[restored.key].mediaId).toBe(media.id);expect(result.pending.positions[restored.key].position).toBe(52);expect(next.library.records.filter(record=>record.kind==="history")).toHaveLength(1);
  expect(next.sync!.pending.length).toBeGreaterThan(0);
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
  const bound=invoke({type:"media-bind",store:before,restored:{mediaId:media.id,key,kind:"audio",file:identity},facts:native,now:300});expect(bound.pending.positions[key].position).toBe(67);expect(readAndroidRecords(bound.store).library.records.filter(record=>record.kind==="media")).toHaveLength(1);
  const cached=invoke({type:"project-clear-key",store:bound.store,key,expectedPending:bound.pending});const checkpoint=invoke({type:"collect",store:cached.store,facts:{...native,revision:"r4",files:native.files.map(value=>value.id===key?{...value,position:67}:value)},now:400});expect(readAndroidRecords(checkpoint.store).library.records.find(record=>record.kind==="progress")!.value).toMatchObject({position:67});
});

import {expect, test} from "bun:test";
import {mkdir, mkdtemp} from "node:fs/promises";
import {resolve, join} from "node:path";
import {createLibraryStore} from "../desktop/library-store.js";
import {mergeLibraries, decodeArchive, encodeArchive} from "../src/data/archive";
import {canonical, validateLibrary, type Library} from "../src/data/model";
import {stampLocalChanges, newSyncState, publicationChanges, conflictChoices, conflictGroups, dominates} from "../src/data/causal";
const deviceA = "d" + "a".repeat(32), deviceB = "d" + "b".repeat(32);
const base: Library = {schemaVersion:1,records:[{id:"book",kind:"media",updatedAt:1,value:{title:"Book",mediaType:"audio",file:null,sourceId:null}},{id:"mark",kind:"bookmark",updatedAt:1,value:{mediaId:"book",time:7,label:""}}]};
function changed(library:Library, time:number) { const result=structuredClone(library); result.records.find(record=>record.kind==="bookmark")!.updatedAt=time; const record=result.records.find(record=>record.kind==="bookmark")!; if(record.kind==="bookmark") record.value.time=time; return result; }
test("causal merge accepts a new rewind despite older clocks and never lets a stale snapshot replace it",()=>{
  const state=newSyncState(), first=stampLocalChanges({schemaVersion:1,records:[]},base,deviceA,state);
  const next=stampLocalChanges(first,changed(first,2),deviceA,state);
  expect(mergeLibraries(next,first,true).library.records.find(record=>record.id==="mark")!.value).toMatchObject({time:2});
  expect(mergeLibraries(first,next).conflicts).toBe(0);
  expect(mergeLibraries(first,next).library).toEqual(next);
  expect(state.pending.length).toBe(2);
});
test("concurrent edit/delete is reviewable and an observed deletion cannot be resurrected by a stale device",async()=>{
  const state=newSyncState(), first=stampLocalChanges({schemaVersion:1,records:[]},base,deviceA,state);
  const erased=stampLocalChanges(first,{...first,records:first.records.filter(record=>record.id!=="mark")},deviceA,state);
  expect(mergeLibraries(erased,first).library.records.some(record=>record.id==="mark")).toBe(false);
  const edited=stampLocalChanges(first,changed(first,9),deviceB,newSyncState());
  const conflict=mergeLibraries(erased,edited);
  expect(conflict.conflicts).toBe(1); expect(conflictChoices(conflict.library,"mark").length).toBe(2);
  const archive=await decodeArchive(await encodeArchive(conflict.library)); expect(archive.payload.tombstones?.length).toBe(1);
});
test("restore publishes a new descendant so an old deletion cannot delete the recovered marker",()=>{
  const state=newSyncState(), first=stampLocalChanges({schemaVersion:1,records:[]},base,deviceA,state);
  const erased=stampLocalChanges(first,{...first,records:first.records.filter(record=>record.id!=="mark")},deviceA,state);
  const restored=stampLocalChanges(erased,first,deviceA,state);
  expect(restored.tombstones).toBeUndefined();
  expect(mergeLibraries(restored,erased).library.records.some(record=>record.id==="mark")).toBe(true);
  expect(dominates(restored.records.find(record=>record.id==="mark")!.revision,erased.tombstones![0].revision)).toBe(true);
});
test("revision validation rejects changed payloads under a reused change ID and unsafe vectors",()=>{
  const first=stampLocalChanges({schemaVersion:1,records:[]},base,deviceA,newSyncState());
  const altered=changed(first,20); expect(()=>mergeLibraries(first,altered)).toThrow();
  const broken=structuredClone(first); broken.records[0].revision!.clock["__proto__"]=3; // Not an own vector entry in a plain object.
  broken.records[0].revision!.clock.bad=3; expect(()=>validateLibrary(broken)).toThrow();
});
async function profile(){await mkdir(resolve("tmp"),{recursive:true});return mkdtemp(join(resolve("tmp"),"causal-sync-"));}
test("native outbox survives reopen, coalesces repeated progress writes and only acknowledges the published generation",async()=>{
  const directory=await profile(); let store=await createLibraryStore(directory);
  const binding=await store.bindLocal({key:"file",name:"Book.mp3",kind:"audio",file:{name:"Book.mp3",size:5,lastModified:1}});
  for(let count=0;count<15;count++) await store.saveProgress(binding,count,100,false);
  const queued=store.pendingChanges(), published=publicationChanges(store.snapshot());
  expect(queued).toBe(3); store=await createLibraryStore(directory); expect(store.pendingChanges()).toBe(queued);
  await store.saveProgress(store.binding("file"),2,100,false);
  await store.acknowledge(published); expect(store.pendingChanges()).toBe(1);
  await store.acknowledge(publicationChanges(store.snapshot())); expect(store.pendingChanges()).toBe(0);
});
test("per-record resolution rejects stale review then publishes the selected concurrent version",async()=>{
  const first=await createLibraryStore(await profile()), second=await createLibraryStore(await profile());
  const binding=await first.bindLocal({key:"file",name:"Book.mp3",kind:"audio",file:{name:"Book.mp3",size:5,lastModified:1}});
  const note=await first.put("note",{targetId:binding.mediaId,text:"original",time:null});
  await second.importArchive(await first.exportArchive());
  await first.put("note",{targetId:binding.mediaId,text:"first edit",time:null},note.id);
  await second.put("note",{targetId:binding.mediaId,text:"second edit",time:null},note.id);
  await first.importArchive(await second.exportArchive());
  const choices=conflictChoices(first.snapshot(),note.id); expect(choices.length).toBe(2);
  await expect(first.resolveConflict(note.id,1,"stale")).rejects.toMatchObject({code:"changed"});
  await first.resolveConflict(note.id,1,canonical(choices));
  const merged=mergeLibraries(first.snapshot(),second.snapshot()); expect(merged.conflicts).toBe(0);
  expect(merged.library.records.find(record=>record.id===note.id)!.value).toMatchObject({text:"second edit"});
});

test("conflict grouping handles a large archive and ignores equal-value concurrent heads",()=>{
 const library:Library={schemaVersion:1,records:Array.from({length:20000},(_,idx)=>({id:`record-${idx}`,kind:"media",updatedAt:1,value:{title:`Book ${idx}`,mediaType:"audio",file:null,sourceId:null}}))};
 expect(conflictGroups(library)).toHaveLength(0);
 const equal:Library={schemaVersion:1,records:[{...base.records[0],revision:{changeId:deviceA+"-1",clock:{[deviceA]:1}}},{...base.records[0],revision:{changeId:deviceB+"-1",clock:{[deviceB]:1}}}]};
 expect(conflictGroups(equal)).toHaveLength(0);
 const state=newSyncState(),versioned=stampLocalChanges({schemaVersion:1,records:[]},library,deviceA,state),changed=structuredClone(versioned);
 if(changed.records[19999].kind==="media")changed.records[19999].value.title="New title";
 const next=stampLocalChanges(versioned,changed,deviceA,state);expect(state.pending).toHaveLength(20000);expect(mergeLibraries(versioned,next).library.records).toHaveLength(20000);
},30000);

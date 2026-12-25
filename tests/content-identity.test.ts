import {expect,test} from "bun:test";
import {createHash} from "node:crypto";
import {mkdir,mkdtemp,writeFile,readFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {ContentHash,hashContent,compareContent} from "../src/data/content-identity";
import {createRelinker,inspectContent} from "../desktop/relink.js";
import { openLibraryStore } from "./open-library";
import {canonical} from "../src/data/model";
test("portable streaming SHA256 matches the platform digest across every padding boundary and chunk division",async()=>{
 for(const length of [0,1,3,55,56,63,64,65,127,128,1000000]){
  const bytes=Uint8Array.from({length},(_,idx)=>idx*31&255), expected=createHash("sha256").update(bytes).digest("hex");
  const hash=new ContentHash();for(let offset=0;offset<length;offset+=37)hash.update(bytes.subarray(offset,offset+37));expect(hash.digest()).toBe(expected);
  const stream=new ReadableStream<Uint8Array>({start(controller){for(let offset=0;offset<length;offset+=19)controller.enqueue(bytes.subarray(offset,offset+19));controller.close();}});
  expect(await hashContent(stream)).toBe(expected);
 }
});

test("content verification cancellation interrupts a pending read and releases the source",async()=>{
 const abort=new AbortController();let cancelled=false;
 const stream=new ReadableStream<Uint8Array>({pull(){return new Promise(()=>{});},cancel(){cancelled=true;}});
 const pending=hashContent(stream,abort.signal);setTimeout(()=>abort.abort(),5);
 await expect(pending).rejects.toThrow();expect(cancelled).toBe(true);expect(stream.locked).toBe(false);
});
test("relink requires explicit content verification and keeps logical identity, notes and positions across a renamed file",async()=>{
 await mkdir(resolve("tmp"),{recursive:true}); const directory=await mkdtemp(join(resolve("tmp"),"relink-")), path=join(directory,"renamed.wav");await writeFile(path,"same audio data");
 const library=await openLibraryStore(directory), binding=await library.bindLocal({key:"old-file",name:"Old.wav",kind:"audio",file:{name:"Old.wav",size:15,lastModified:1}});
 await library.saveProgress(binding,42,100,false);await library.put("note",{targetId:binding.mediaId,text:"Keep me",time:30});
 const relink=createRelinker(library,async()=>[path]), preview=await relink({type:"choose",mediaId:binding.mediaId});
 expect(preview.comparison).toBe("unverified");expect(JSON.stringify(preview)).not.toContain(directory);
 const before=canonical(library.snapshot());expect(await readFile(path,"utf8")).toBe("same audio data");expect(canonical(library.snapshot())).toBe(before);
 await relink({type:"apply",token:preview.token});
 expect(library.snapshot().records.find(record=>record.kind==="media")!.id).toBe(binding.mediaId);
 expect(library.position(library.binding("old-file"))).toBe(42);expect(library.resolve(binding.mediaId).path).toBe(path);
 expect(library.snapshot().records.find(record=>record.kind==="note")!.value.text).toBe("Keep me");
 const verified=await relink({type:"choose",mediaId:binding.mediaId});expect(verified.comparison).toBe("same");
 await writeFile(path,"different data");await expect(relink({type:"apply",token:verified.token})).rejects.toMatchObject({code:"changed"});
 const changed=await relink({type:"choose",mediaId:binding.mediaId});expect(changed.comparison).toBe("changed");
 const reopened=await openLibraryStore(directory);expect(reopened.resolve(binding.mediaId).path).toBe(path);
});
test("cancel and stale review never replace file bindings, and content comparison never guesses from names",async()=>{
 await mkdir(resolve("tmp"),{recursive:true}); const directory=await mkdtemp(join(resolve("tmp"),"relink-cancel-")), path=join(directory,"Book.mp3");await writeFile(path,"audio");
 const library=await openLibraryStore(directory), binding=await library.bindLocal({key:"old",name:"Book.mp3",kind:"audio",file:{name:"Book.mp3",size:5,lastModified:1}});
 expect(await createRelinker(library,async()=>[])({type:"choose",mediaId:binding.mediaId})).toBeNull();
 const relink=createRelinker(library,async()=>[path]), chosen=await relink({type:"choose",mediaId:binding.mediaId});
 const media=library.snapshot().records.find(record=>record.kind==="media")!;await library.put("media",{...media.value,title:"New title"},media.id);
 await expect(relink({type:"apply",token:chosen.token})).rejects.toMatchObject({code:"changed"});expect(library.resolve(media.id).path).toBeUndefined();
 const file=(await inspectContent(path)).file;expect(compareContent({...file,sha256:"0".repeat(64)},file)).toBe("changed");
});

test("late transcript writes cannot use a replaced binding even while the library generation is unchanged",async()=>{
 await mkdir(resolve("tmp"),{recursive:true});const directory=await mkdtemp(join(resolve("tmp"),"late-transcript-")),oldPath=join(directory,"Old.mp3"),newPath=join(directory,"New.mp3");await writeFile(oldPath,"old");await writeFile(newPath,"new");
 const library=await openLibraryStore(directory),binding=await library.bindLocal({key:"old",name:"Old.mp3",kind:"audio",file:{name:"Old.mp3",size:3,lastModified:1},path:oldPath});
 const media=library.snapshot().records.find(record=>record.id===binding.mediaId)!,generation=library.generation(),source={mediaId:media.id,path:oldPath,file:media.value.file};
 const candidate=await inspectContent(newPath),change=library.relinkFile(media.id,candidate,generation,canonical(media));
 const assertion=expect(library.put("text",{targetId:media.id,role:"transcript",language:"en",original:"1\n00:00:00,000 --> 00:00:01,000\nOld recording",edited:null,cues:[]},undefined,generation,source)).rejects.toMatchObject({code:"changed"});await change;await assertion;expect(library.generation()).toBe(generation);
 const current=library.snapshot().records.find(record=>record.id===media.id)!;await library.put("media",{...current.value,title:"Renamed title"},media.id);
 await library.put("text",{targetId:media.id,role:"transcript",language:"en",original:"1\n00:00:00,000 --> 00:00:01,000\nNew recording",edited:null,cues:[]},undefined,generation,{mediaId:media.id,path:newPath,file:current.value.file});expect(library.snapshot().records.filter(record=>record.kind==="text")).toHaveLength(1);
});

import {expect,test} from "bun:test";
import {mkdtemp,mkdir,writeFile,readFile,readdir} from "node:fs/promises";
import {join,resolve} from "node:path";
import {createHash} from "node:crypto";
import {createDataFolder} from "../desktop/data-folder.js";
import {createLibraryStore} from "../desktop/library-store.js";
import {bindRestoredMedia,verifyMediaContent} from "../desktop/media-folder.js";
import {canonical} from "../src/data/model";
import {makeMediaManifest,mediaCopyKind,mediaManifestName,readMediaManifest,validMediaFolderCommand,maxMediaBytes} from "../src/data/media-folder";
async function ready(folder){for(let idx=0;idx<200;idx++){const state=await folder.request({type:"media",command:{type:"state"}});if(state.job?.status!=="copying")return state.job;await new Promise(done=>setTimeout(done,5));}throw new Error("Media copy did not finish");}
async function fixture(){await mkdir(resolve("tmp"),{recursive:true});const root=await mkdtemp(join(resolve("tmp"),"media-folder-")),profile=join(root,"private"),shared=join(root,"shared");await mkdir(profile);await mkdir(shared);const library=await createLibraryStore(profile),folder=await createDataFolder(profile,async()=>shared);await folder.request({type:"choose"});return {root,profile,shared,library,folder};}
test("media manifests only reference bounded checked content and never accept arbitrary paths",()=>{
 const file={name:"Book.mp3",size:9,lastModified:0,sha256:"1".repeat(64)},manifest=makeMediaManifest("book","Book","audio",file);
 expect(readMediaManifest(JSON.stringify(manifest),mediaManifestName(manifest))).toEqual(manifest);
 expect(()=>readMediaManifest(JSON.stringify({...manifest,blob:"../../secret.mp3"}))).toThrow();
 expect(()=>makeMediaManifest("book","Book","audio",{...file,size:maxMediaBytes+1})).toThrow();
 expect(()=>makeMediaManifest("book","Book","audio",{...file,name:"../Book.mp3"})).toThrow();
 expect(validMediaFolderCommand({type:"restore",name:"../x"})).toBe(false);
});

test("an audio-only WebM manifest retains audio identity across native and browser consumers",()=>{
 const file={name:"Audio.webm",size:100,lastModified:0,sha256:"a".repeat(64)};
 const manifest=makeMediaManifest("book","Audio-only recording","audio",file);
 expect(readMediaManifest(JSON.stringify(manifest),mediaManifestName(manifest)).kind).toBe("audio");
 expect(makeMediaManifest("book","Video recording","video",file).kind).toBe("video");
 expect(()=>makeMediaManifest("book","Wrong audio type","audio",{...file,name:"Video.mp4"})).toThrow();
 expect(()=>makeMediaManifest("book","Wrong video type","video",{...file,name:"Audio.mp3"})).toThrow();
 expect(mediaCopyKind(file.name,"audio")).toBe("audio");expect(mediaCopyKind(file.name,"video")).toBe("video");
});
test("media folder copy publishes the verified manifest last, restores the exact source ID and keeps positions and notes",async()=>{
 const {root,shared,library,folder}=await fixture(),path=join(root,"Original.mp3"),bytes=Buffer.alloc(200000,71);await writeFile(path,bytes);
 const binding=await library.bindLocal({key:"original",name:"Original.mp3",kind:"audio",file:{name:"Original.mp3",size:bytes.length,lastModified:1},path});
 await library.saveProgress(binding,42,100,false);await library.put("note",{targetId:binding.mediaId,text:"Keep",time:12});
 expect((await folder.request({type:"media",command:{type:"state"}})).availableIds).toContain(binding.mediaId);
 await folder.request({type:"media",command:{type:"copy",mediaId:binding.mediaId}});expect((await ready(folder)).status).toBe("ready");
 const listed=await folder.request({type:"media",command:{type:"list"}});expect(listed.manifests).toHaveLength(1);
 const item=listed.manifests[0],manifest=readMediaManifest(item.text,item.name);expect(item.text).not.toContain(root);expect(manifest.file.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));expect(await readFile(path)).toEqual(bytes);
 const snapshot=canonical(library.snapshot().records.find(record=>record.id===binding.mediaId));
 const chosen=await folder.request({type:"media",command:{type:"restore",name:item.name}});expect(JSON.stringify(chosen)).not.toContain(shared);
 await bindRestoredMedia(library,{...chosen,expected:snapshot});expect(library.position(library.binding("original"))).toBe(42);expect(library.snapshot().records.find(record=>record.kind==="note").value.text).toBe("Keep");
 expect(library.resolve(binding.mediaId).path).toBe(join(shared,manifest.blob));
 await folder.request({type:"media",command:{type:"copy",mediaId:binding.mediaId}});expect((await ready(folder)).status).toBe("ready");
 expect((await folder.request({type:"media",command:{type:"list"}})).manifests).toHaveLength(1);
 await writeFile(join(shared,manifest.blob),"damaged");await expect(folder.request({type:"media",command:{type:"restore",name:item.name}})).rejects.toThrow();folder.close();
});
test("cancelled media copy does not publish a manifest and can be retried",async()=>{
 const {root,shared,library,folder}=await fixture(),path=join(root,"Book.wav");await writeFile(path,Buffer.alloc(3000000,18));
 const binding=await library.bindLocal({key:"file",name:"Book.wav",kind:"audio",file:{name:"Book.wav",size:3000000,lastModified:1},path});
 await folder.request({type:"media",command:{type:"copy",mediaId:binding.mediaId}});await folder.request({type:"media",command:{type:"cancel"}});expect((await ready(folder)).status).toBe("cancelled");expect((await folder.request({type:"media",command:{type:"list"}})).manifests).toHaveLength(0);
 await folder.request({type:"media",command:{type:"copy",mediaId:binding.mediaId}});expect((await ready(folder)).status).toBe("ready");expect((await readdir(shared)).some(name=>name.startsWith("asset-"))).toBe(true);folder.close();
});
test("an audio copy retains canonical YouTube identity instead of creating a separate recording",async()=>{
 const {root,library,folder}=await fixture(),path=join(root,"Audio.m4a");await writeFile(path,"downloaded audio");
 const binding=await library.bindSource({key:"source",title:"Video","kind":"video",url:"https://www.youtube.com/watch?v=jNQXAC9IVRw"});await library.bindAlias("local",binding.mediaId,path);
 await folder.request({type:"media",command:{type:"copy",mediaId:binding.mediaId}});expect((await ready(folder)).status).toBe("ready");const item=(await folder.request({type:"media",command:{type:"list"}})).manifests[0];
 const chosen=await folder.request({type:"media",command:{type:"restore",name:item.name}}),media=library.snapshot().records.find(record=>record.id===binding.mediaId);await bindRestoredMedia(library,{...chosen,expected:canonical(media)});
 const current=library.snapshot().records.find(record=>record.id===binding.mediaId);expect(current.value.sourceId).toBe(media.value.sourceId);expect(current.value.mediaType).toBe("video");folder.close();
});

test("an audio-only WebM file can be copied and rebound without changing its media kind",async()=>{
 const {root,library,folder}=await fixture(),path=join(root,"Audio.webm");await writeFile(path,"audio-only webm");
 const binding=await library.bindLocal({key:"audio",name:"Audio.webm",kind:"audio",file:{name:"Audio.webm",size:15,lastModified:1},path});
 await folder.request({type:"media",command:{type:"copy",mediaId:binding.mediaId}});expect((await ready(folder)).status).toBe("ready");
 const item=(await folder.request({type:"media",command:{type:"list"}})).manifests[0];expect(readMediaManifest(item.text).kind).toBe("audio");
 const chosen=await folder.request({type:"media",command:{type:"restore",name:item.name}});await bindRestoredMedia(library,{...chosen,expected:canonical(library.snapshot().records.find(record=>record.id===binding.mediaId))});expect(library.snapshot().records.find(record=>record.id===binding.mediaId).value.mediaType).toBe("audio");folder.close();
});

test("desktop restore has a cancellable progress job and leaves the existing binding intact until checked",async()=>{
 const {root,shared,library,folder}=await fixture(),path=join(root,"Original.wav"),bytes=Buffer.alloc(1024*1024,53);await writeFile(path,bytes);
 const binding=await library.bindLocal({key:"original",name:"Original.wav",kind:"audio",file:{name:"Original.wav",size:bytes.length,lastModified:1},path});
 const manifest=makeMediaManifest(binding.mediaId,"Book","audio",{name:"Original.wav",size:bytes.length,lastModified:1,sha256:createHash("sha256").update(bytes).digest("hex")}),name=mediaManifestName(manifest);await writeFile(join(shared,manifest.blob),bytes);await writeFile(join(shared,name),JSON.stringify(manifest));
 const abort=new AbortController();let progress=0;
 await expect(verifyMediaContent(join(shared,manifest.blob),abort.signal,bytes=>{progress=bytes;abort.abort();})).rejects.toThrow();expect(progress).toBeGreaterThan(0);expect(library.resolve(binding.mediaId).path).toBe(path);
 const chosen=await folder.request({type:"media",command:{type:"restore",name}}),job=await ready(folder);expect(job.status).toBe("ready");expect(job.bytes).toBe(bytes.length);expect(chosen.file.sha256).toBe(manifest.file.sha256);folder.close();
});

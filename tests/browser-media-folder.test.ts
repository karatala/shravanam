import {expect,test} from "bun:test";
import {createHash} from "node:crypto";
import {copyBrowserMedia,verifyBrowserMedia} from "../src/browser-media-folder";
import {makeMediaManifest,mediaManifestName} from "../src/data/media-folder";
class MemoryFile {
 kind="file" as const; bytes=new Uint8Array();writes=0;
 constructor(readonly name:string){}
 async getFile(){return new File([this.bytes],this.name,{lastModified:1});}
 async createWritable(){this.writes++;let staged=new Uint8Array();return {write:async(input:string|Uint8Array)=>{const chunk=typeof input==="string"?new TextEncoder().encode(input):input,combined=new Uint8Array(staged.length+chunk.length);combined.set(staged);combined.set(chunk,staged.length);staged=combined;},close:async()=>{this.bytes=staged;},abort:async()=>{}};}
}
function fixture(){const files=new Map<string,MemoryFile>(),root={async getFileHandle(name:string,options?:{create?:boolean}){let file=files.get(name);if(!file){if(!options?.create)throw new DOMException("Not found","NotFoundError");file=new MemoryFile(name);files.set(name,file);}return file;}};let serial=Promise.resolve();const lock=async(_name:string,signal:AbortSignal,perform:()=>Promise<void>)=>{const work=serial.then(()=>{signal.throwIfAborted();return perform();});serial=work.catch(()=>{});return work;};const bytes=Uint8Array.from({length:100000},(_,idx)=>idx&255),source=new File([bytes],"Book.mp3",{lastModified:1}),manifest=makeMediaManifest("book","Book","audio",{name:"Book.mp3",size:bytes.length,lastModified:1,sha256:createHash("sha256").update(bytes).digest("hex")});return {files,root:root as any,lock,source,manifest};}
test("browser media cancellation leaves no advertised copy and retry repairs its zero-length owned blob",async()=>{
 const {files,root,lock,source,manifest}=fixture(),abort=new AbortController();
 await expect(copyBrowserMedia(root,source,manifest,abort.signal,()=>abort.abort(),lock)).rejects.toThrow();
 expect(files.has(mediaManifestName(manifest))).toBe(false);expect(files.get(manifest.blob)!.bytes.length).toBe(0);
 await copyBrowserMedia(root,source,manifest,new AbortController().signal,()=>{},lock);
 expect(files.get(manifest.blob)!.bytes.length).toBe(source.size);expect(files.has(mediaManifestName(manifest))).toBe(true);
});
test("browser media writers hold one blob lock, reuse complete bytes and publish only after verification",async()=>{
 const {files,root,lock,source,manifest}=fixture();await Promise.all([copyBrowserMedia(root,source,manifest,new AbortController().signal,()=>{},lock),copyBrowserMedia(root,source,manifest,new AbortController().signal,()=>{},lock)]);
 expect(files.get(manifest.blob)!.writes).toBe(1);expect(files.get(mediaManifestName(manifest))!.writes).toBe(1);
 expect(createHash("sha256").update(files.get(manifest.blob)!.bytes).digest("hex")).toBe(manifest.file.sha256);
});

test("browser restore reports verification progress, cancels without modifying bytes and retries",async()=>{
 const {files,root,lock,source,manifest}=fixture();await copyBrowserMedia(root,source,manifest,new AbortController().signal,()=>{},lock);
 const before=files.get(manifest.blob)!.bytes.slice(),abort=new AbortController();let progressed=0;
 await expect(verifyBrowserMedia(root,manifest,abort.signal,bytes=>{progressed=bytes;abort.abort();})).rejects.toThrow();
 expect(progressed).toBeGreaterThan(0);expect(files.get(manifest.blob)!.bytes).toEqual(before);
 const verified=await verifyBrowserMedia(root,manifest,new AbortController().signal,bytes=>{progressed=bytes;});expect(progressed).toBe(source.size);expect(verified.sha256).toBe(manifest.file.sha256);
});

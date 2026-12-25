import {readFile,readdir,lstat,stat,realpath,open,rename,link,unlink} from "node:fs/promises";
import {createReadStream} from "node:fs";
import {createHash} from "node:crypto";
import {join,basename} from "node:path";
import {makeMediaManifest,mediaCopyKind,mediaManifestName,readMediaManifest,validMediaManifestName,validMediaFolderCommand,maxMediaBytes} from "../src/data/media-folder.ts";
import {canonical,DataError} from "../src/data/model.ts";
import {createLibraryFiles} from "./library-files.js";
/** @typedef {{id:string,mediaId:string,status:string,bytes:number,total:number,error?:string}} MediaJob */
const restored=new Map();
const failure=()=>new Error("Cannot copy media. Make the source and data folder available offline, check free space, and retry. / Не удалось скопировать медиа. Сделайте исходный файл и папку данных доступными офлайн, проверьте свободное место и повторите.");
async function digest(path,cancel,progress,signal){const info=await lstat(path);if(!info.isFile()||info.isSymbolicLink()||info.size>maxMediaBytes)throw failure();const hash=createHash("sha256");let bytes=0;for await(const chunk of createReadStream(path,{signal})){if(cancel?.())throw failure();bytes+=chunk.length;if(bytes>maxMediaBytes)throw failure();hash.update(chunk);progress?.(bytes);}const after=await lstat(path);if(cancel?.()||bytes!==info.size||after.size!==info.size||after.mtimeMs!==info.mtimeMs)throw new DataError("changed");return {size:info.size,sha256:hash.digest("hex")};}
export function verifyMediaContent(path,signal,progress){return digest(path,()=>signal.aborted,progress,signal);}
export async function bindRestoredMedia(library,request){const selected=restored.get(request.key);if(!selected||selected.mediaId!==request.mediaId||canonical(selected.file)!==canonical(request.file)||selected.kind!==request.kind)throw new DataError("changed");await library.bindMediaAsset(request.mediaId,selected,request.expected);restored.delete(request.key);}
export function createMediaFolder(directory,profile,files=createLibraryFiles(profile)){
 /** @type {MediaJob|null} */
 let job=null;
 /** @type {AbortController|null} */
 let transferAbort=null;
 let sequence=0,cancelled=false;
 function cancel(){cancelled=true;transferAbort?.abort();}
 async function local(){return JSON.parse(await files.read("library.json"));}
 async function available(){const saved=await local(),ids=new Set();for(const binding of Object.values(saved.bindings)){if(!binding.path)continue;try{if((await stat(binding.path)).isFile())ids.add(binding.mediaId);}catch{}}return [...ids];}
 async function list(root){const names=await readdir(root);if(names.length>65536)throw failure();const manifests=[];for(const name of names)if(validMediaManifestName(name)){const info=await lstat(join(root,name));if(!info.isFile()||info.isSymbolicLink()||info.size>16384)continue;const text=await readFile(join(root,name),"utf8");try{readMediaManifest(text,name);manifests.push({name,text});}catch{ }if(manifests.length>2048)throw failure();}return {manifests};}
 async function copy(mediaId){
  if(job?.status==="copying")throw failure();const root=await directory(),saved=await local(),media=saved.library.records.find(record=>record.id===mediaId&&record.kind==="media");
  const binding=Object.values(saved.bindings).find(binding=>binding.mediaId===mediaId&&binding.path);if(!media||!binding)throw failure();
  const source=await realpath(binding.path),before=await stat(source),kind=mediaCopyKind(basename(source),media.value.mediaType);if(!before.isFile()||before.size<1||before.size>maxMediaBytes||!kind)throw failure();
  job={id:`media-${++sequence}`,mediaId,status:"copying",bytes:0,total:before.size};cancelled=false;transferAbort=new AbortController();const signal=transferAbort.signal;
  void(async()=>{let pending="";
   try{
    let output;for(let idx=0;idx<100;idx++){pending=join(root,`.shravanam-media-${saved.identity.prefix}-${sequence}-${idx}.pending`);try{output=await open(pending,"wx",0o600);break;}catch(error){if(error.code!=="EEXIST")throw error;}}if(!output)throw failure();
    const hash=createHash("sha256");try{for await(const chunk of createReadStream(source,{signal})){if(cancelled)throw new Error("cancelled");job.bytes+=chunk.length;if(job.bytes>maxMediaBytes)throw failure();hash.update(chunk);await output.writeFile(chunk);}await output.sync();}finally{await output.close();}
    const after=await stat(source);if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||job.bytes!==before.size)throw new DataError("changed");if(cancelled)throw new Error("cancelled");
    const file={name:basename(source),size:job.bytes,lastModified:Math.trunc(after.mtimeMs),sha256:hash.digest("hex")};if(media.value.file?.sha256&&media.value.file.sha256!==file.sha256)throw new DataError("changed");const manifest=makeMediaManifest(mediaId,media.value.title,kind,file),destination=join(root,manifest.blob);
    let exists=false;try{const checked=await digest(destination,()=>cancelled,undefined,signal);if(checked.size!==file.size||checked.sha256!==file.sha256)throw failure();exists=true;}catch(error){if(error.code!=="ENOENT")throw error;}
    if(!exists){try{await link(pending,destination);}catch(error){
      if(error.code==="EEXIST"){const completed=await digest(destination,()=>cancelled,undefined,signal);if(completed.size!==file.size||completed.sha256!==file.sha256)throw failure();}
      else if(["EPERM","ENOTSUP","EXDEV","EOPNOTSUPP"].includes(error.code)){let appeared=false;try{const completed=await digest(destination,()=>cancelled,undefined,signal);if(completed.size!==file.size||completed.sha256!==file.sha256)throw failure();appeared=true;}catch(check){if(check.code!=="ENOENT")throw check;}if(!appeared)await rename(pending,destination);}
      else throw error;
    }}
    const checked=await digest(destination,()=>cancelled,undefined,signal);if(checked.size!==file.size||checked.sha256!==file.sha256)throw failure();if(cancelled)throw new Error("cancelled");
    const name=mediaManifestName(manifest),text=JSON.stringify(manifest),path=join(root,name);try{const oldInfo=await lstat(path);if(!oldInfo.isFile()||oldInfo.isSymbolicLink()||oldInfo.size>16384)throw failure();const old=await readFile(path,"utf8");const existing=readMediaManifest(old,name);if(existing.mediaId!==manifest.mediaId||existing.file.sha256!==file.sha256||existing.file.size!==file.size)throw failure();}catch(error){if(error.code!=="ENOENT")throw error;const staged=await open(pending+".json","wx",0o600);try{await staged.writeFile(text,"utf8");await staged.sync();}finally{await staged.close();}await rename(pending+".json",path);if(await readFile(path,"utf8")!==text)throw failure();}
    job.status="ready";
   }catch(error){job.status=cancelled?"cancelled":"failed";job.error=cancelled?undefined:failure().message;}
   finally{transferAbort=null;if(pending){await unlink(pending).catch(()=>{});await unlink(pending+".json").catch(()=>{});}}
  })();return {job};
 }
 return {cancel,async request(command){
  if(!validMediaFolderCommand(command))throw failure();if(command.type==="cancel"){cancel();return {job};}
  if(command.type==="state"){let ids=[];try{ids=await available();await directory();}catch{}return {supported:true,availableIds:ids,job};}
  if(command.type==="copy")return copy(command.mediaId);
  const root=await directory();if(command.type==="list")return list(root);if(command.type!=="restore")throw failure();
  const manifestPath=join(root,command.name), manifestInfo=await lstat(manifestPath);if(!manifestInfo.isFile()||manifestInfo.isSymbolicLink()||manifestInfo.size>16384)throw failure();
  const manifest=readMediaManifest(await readFile(manifestPath,"utf8"),command.name),path=join(root,manifest.blob);
  if(job?.status==="copying")throw failure();job={id:`media-${++sequence}`,mediaId:manifest.mediaId,status:"copying",bytes:0,total:manifest.file.size};cancelled=false;transferAbort=new AbortController();restored.clear();
  try{
   const checked=await verifyMediaContent(path,transferAbort.signal,bytes=>{if(job)job.bytes=bytes;});if(checked.sha256!==manifest.file.sha256||checked.size!==manifest.file.size||cancelled)throw failure();
   const info=await stat(path),key=createHash("sha256").update(path).update(`\0${info.size}\0${info.mtimeMs}`).digest("hex");
   if(cancelled)throw failure();const selected={mediaId:manifest.mediaId,key,path,kind:manifest.kind,file:{...manifest.file,name:basename(path),lastModified:Math.trunc(info.mtimeMs)}};restored.set(key,selected);job.status="ready";
   return {mediaId:selected.mediaId,key,kind:selected.kind,file:selected.file};
  }catch(error){job.status=cancelled?"cancelled":"failed";job.error=cancelled?undefined:failure().message;throw failure();}finally{transferAbort=null;}
 }};
}

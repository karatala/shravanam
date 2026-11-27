import {browserMediaDirectory} from "./browser-data-folder";
import {browserLibrary} from "./data/browser-store";
import {hashContent} from "./data/content-identity";
import {DataError} from "./data/model";
import {makeMediaManifest,mediaCopyKind,mediaManifestName,readMediaManifest,validMediaManifestName,maxMediaBytes,type MediaManifest,type MediaFolderCommand,type MediaFolderState,type MediaJob} from "./data/media-folder";
import type {BrowserFileHandle} from "./browser-files";
let job:MediaJob|null=null,sequence=0,cancelled=false,copyAbort:AbortController|null=null;
let restored:{key:string;mediaId:string;file:import("./data/model").FileIdentity;kind:"audio"|"video";handle:FileSystemFileHandle;generation:number}|null=null;
const failure=()=>new Error("Open the source file and grant folder access, then retry the media copy. / Откройте исходный файл, разрешите доступ к папке и повторите копирование медиа.");
async function checked(handle:FileSystemFileHandle,signal?:AbortSignal,progress?:(bytes:number)=>void){const file=await handle.getFile();if(!file.size||file.size>maxMediaBytes)throw failure();return {file,sha256:await hashContent(file.stream(),signal,progress)};}
export function cancelBrowserMediaCopy(){cancelled=true;copyAbort?.abort();}
export async function bindRestoredBrowserMedia(mediaId:string,key:string,expected:string){if(!restored||restored.key!==key||restored.mediaId!==mediaId)throw new DataError("changed");const chosen=restored,library=await browserLibrary();await library.relinkFile(mediaId,chosen.file,chosen.kind,chosen.generation,expected,chosen.handle as unknown as BrowserFileHandle,true);restored=null;}
export async function browserMediaFolderRequest(command:MediaFolderCommand):Promise<any>{
 const library=await browserLibrary();
 if(command.type==="cancel"){cancelBrowserMediaCopy();return {job};}
 if(command.type==="state"){const recent=await library.recentFiles();return {supported:Boolean("showDirectoryPicker" in window&&navigator.locks),availableIds:recent.filter(entry=>entry.handle).map(entry=>entry.id),job} as MediaFolderState;}
 const root=await browserMediaDirectory();
 if(command.type==="list"){
  const manifests=[];for await(const [name,entry] of root.entries()){if(entry.kind!=="file"||!validMediaManifestName(name))continue;const file=await (entry as FileSystemFileHandle).getFile();if(file.size>16384)continue;try{const text=await file.text();readMediaManifest(text,name);manifests.push({name,text});}catch{}if(manifests.length>2048)throw failure();}return {manifests};
 }
 if(command.type==="restore"){
  const file=await (await root.getFileHandle(command.name)).getFile();if(file.size>16384)throw failure();
  const manifest=readMediaManifest(await file.text(),command.name);
  if(job?.status==="copying")throw failure();
  job={id:`media-${++sequence}`,mediaId:manifest.mediaId,status:"copying",bytes:0,total:manifest.file.size};cancelled=false;copyAbort=new AbortController();restored=null;
  try{
   const data=await verifyBrowserMedia(root,manifest,copyAbort.signal,bytes=>{job!.bytes=bytes;});
   if(cancelled)throw failure();const handle=data.handle;
   const key=`browser-media-${++sequence}`;restored={key,mediaId:manifest.mediaId,file:{name:data.file.name,size:data.file.size,lastModified:data.file.lastModified,sha256:data.sha256},kind:manifest.kind,handle,generation:(await library.playbackDefaults()).generation};job.status="ready";return {key,mediaId:manifest.mediaId,file:restored.file,kind:manifest.kind};
  }catch(error){job.status=cancelled?"cancelled":"failed";job.error=cancelled?undefined:failure().message;throw error;}finally{copyAbort=null;}
 }
 if(command.type!=="copy"||job?.status==="copying"||!navigator.locks)throw failure();
 const mediaId=command.mediaId,recent=(await library.recentFiles()).find(entry=>entry.id===mediaId),media=(await library.snapshot()).records.find(record=>record.id===mediaId&&record.kind==="media");
 if(!recent?.handle||media?.kind!=="media")throw failure();const source=await recent.handle.getFile();if(!source.size||source.size>maxMediaBytes)throw failure();
 job={id:`media-${++sequence}`,mediaId:media.id,status:"copying",bytes:0,total:source.size};cancelled=false;copyAbort=new AbortController();const signal=copyAbort.signal;
 void(async()=>{try{
  const sha256=await hashContent(source.stream(),signal),kind=mediaCopyKind(source.name,media.value.mediaType);if(!kind||cancelled)throw failure();if(media.value.file?.sha256&&media.value.file.sha256!==sha256)throw new DataError("changed");
  const manifest=makeMediaManifest(media.id,media.value.title,kind,{name:source.name,size:source.size,lastModified:source.lastModified,sha256});
  await copyBrowserMedia(root,source,manifest,signal,count=>{job!.bytes=count;},(name,selectedSignal,perform)=>navigator.locks.request(name,{mode:"exclusive",signal:selectedSignal},perform));
  job!.bytes=source.size;job!.status="ready";
 }catch(error){job!.status=cancelled?"cancelled":"failed";job!.error=cancelled?undefined:failure().message;}finally{copyAbort=null;}})();return {job};
}

export async function verifyBrowserMedia(root:Awaited<ReturnType<typeof browserMediaDirectory>>,manifest:MediaManifest,signal:AbortSignal,progress:(bytes:number)=>void){
 const handle=await root.getFileHandle(manifest.blob),data=await checked(handle,signal,progress);
 if(data.sha256!==manifest.file.sha256||data.file.size!==manifest.file.size)throw failure();
 return {...data,handle};
}

export async function copyBrowserMedia(root:Awaited<ReturnType<typeof browserMediaDirectory>>,source:File,manifest:MediaManifest,signal:AbortSignal,progress:(bytes:number)=>void,lock:(name:string,signal:AbortSignal,perform:()=>Promise<void>)=>Promise<void>){
 const sha256=manifest.file.sha256;let transferred=0;
 await lock(`shravanam-media-${manifest.blob}`,signal,async()=>{
   signal.throwIfAborted();let exists=false;
   try{const priorHandle=await root.getFileHandle(manifest.blob),prior=await priorHandle.getFile();if(prior.size===source.size)exists=await hashContent(prior.stream(),signal)===sha256;}catch(error){if((error as Error).name!=="NotFoundError")throw error;}
   // A named hash blob without matching bytes is an unfinished/corrupt app copy.
   // A verified source may repair that owned name under the cross-tab lock.
   if(!exists){
    const destination=await root.getFileHandle(manifest.blob,{create:true}),writer=await destination.createWritable(),reader=source.stream().getReader();
    try{while(true){signal.throwIfAborted();const chunk=await reader.read();if(chunk.done)break;await writer.write(chunk.value);transferred+=chunk.value.length;progress(transferred);}signal.throwIfAborted();await writer.close();}
    catch(error){await writer.abort().catch(()=>{});throw error;}finally{await reader.cancel().catch(()=>{});}
   }
   const result=await checked(await root.getFileHandle(manifest.blob),signal);if(result.sha256!==sha256||result.file.size!==source.size||signal.aborted)throw failure();
   const name=mediaManifestName(manifest);let present=false;
   try{const existing=await (await root.getFileHandle(name)).getFile();if(existing.size<=16384){try{readMediaManifest(await existing.text(),name);present=true;}catch{ /* An interrupted owned manifest can be repaired. */ }}}
   catch(error){if((error as Error).name!=="NotFoundError")throw error;}
   if(!present){const output=await (await root.getFileHandle(name,{create:true})).createWritable();try{signal.throwIfAborted();await output.write(JSON.stringify(manifest));signal.throwIfAborted();await output.close();}catch(error){await output.abort().catch(()=>{});throw error;}}

 });
}

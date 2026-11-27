import {validFile,type FileIdentity} from "./model";
import {mediaExtensions,mediaKind} from "../playback";
export const maxMediaBytes=20*1024*1024*1024;
export type MediaManifest={format:"shravanam-media";version:1;mediaId:string;title:string;kind:"audio"|"video";file:FileIdentity&{sha256:string};blob:string};
export type MediaJob={id:string;mediaId:string;status:"copying"|"cancelled"|"failed"|"ready";bytes:number;total:number;error?:string};
export type MediaFolderCommand={type:"state"|"list"|"cancel"}|{type:"copy";mediaId:string}|{type:"restore";name:string};
export type MediaFolderState={supported:boolean;availableIds:string[];job:MediaJob|null};
export const mediaManifestName=(manifest:MediaManifest)=>`asset-${manifest.mediaId}-${manifest.file.sha256}.json`;
export const validManifestMediaKind=(name:string,kind:unknown)=>mediaKind(name)===kind||(kind==="audio"&&/\.webm$/i.test(name));
export const mediaCopyKind=(name:string,declared:"audio"|"video")=>declared==="audio"&&/\.webm$/i.test(name)?"audio":mediaKind(name);
export function validMediaManifestName(value:unknown):value is string{return typeof value==="string"&&/^asset-[a-z][a-z0-9_-]{0,95}-[a-f0-9]{64}\.json$/.test(value);}
export function validMediaFolderCommand(value:unknown):value is MediaFolderCommand{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;const input=value as MediaFolderCommand,keys=Object.keys(input).sort().join(",");
 return input.type==="copy"?keys==="mediaId,type"&&/^[a-z][a-z0-9_-]{0,95}$/.test(input.mediaId):input.type==="restore"?keys==="name,type"&&validMediaManifestName(input.name):keys==="type"&&["state","list","cancel"].includes(input.type);
}
export function makeMediaManifest(mediaId:string,title:string,kind:"audio"|"video",file:FileIdentity&{sha256:string}):MediaManifest{
 const extension=file.name.split(".").at(-1)?.toLowerCase()??"";
 const manifest:MediaManifest={format:"shravanam-media",version:1,mediaId,title,kind,file,blob:`media-${file.sha256}.${extension}`};
 return readMediaManifest(JSON.stringify(manifest));
}
export function readMediaManifest(text:string,name?:string):MediaManifest{
 const failure=()=>new Error("Cannot read this media copy. Retry the copy from the source device. / Не удалось прочитать копию медиа. Повторите копирование на исходном устройстве.");
 if(new TextEncoder().encode(text).length>16384)throw failure();let input:MediaManifest;try{input=JSON.parse(text);}catch{throw failure();}
 if(!input||Object.keys(input).sort().join(",")!=="blob,file,format,kind,mediaId,title,version"||input.format!=="shravanam-media"||input.version!==1||!/^[a-z][a-z0-9_-]{0,95}$/.test(input.mediaId)||typeof input.title!=="string"||input.title.length>4096||!validFile(input.file)||!/^[a-f0-9]{64}$/.test(input.file.sha256??"")||input.file.size>maxMediaBytes||input.file.size<1||!validManifestMediaKind(input.file.name,input.kind))throw failure();
 const extension=input.file.name.split(".").at(-1)!.toLowerCase();if(!mediaExtensions.includes(extension)||input.blob!==`media-${input.file.sha256}.${extension}`||(name!==undefined&&name!==mediaManifestName(input)))throw failure();return input;
}

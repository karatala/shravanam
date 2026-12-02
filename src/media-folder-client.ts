import {Capacitor,registerPlugin} from "@capacitor/core";
import type {MediaFolderCommand,MediaFolderState} from "./data/media-folder";
const bridge=registerPlugin<{mediaState(options?:{refresh:boolean}):Promise<MediaFolderState>;mediaList():Promise<unknown>;mediaCopy(options:{mediaId:string}):Promise<unknown>;mediaRestore(options:{name:string}):Promise<unknown>;mediaCancel():Promise<unknown>}>("ShravanamFolder");
export async function mediaFolderRequest(command:MediaFolderCommand, refresh=false):Promise<any>{
 if(Capacitor.getPlatform()==="android"){
  if(command.type==="state")return bridge.mediaState(refresh ? {refresh:true} : undefined);if(command.type==="list")return bridge.mediaList();if(command.type==="copy")return bridge.mediaCopy(command);if(command.type==="restore")return bridge.mediaRestore(command);return bridge.mediaCancel();
 }
 if(window.shravanamDesktop?.dataFolderRequest)return window.shravanamDesktop.dataFolderRequest({type:"media",command});
 if(window.shravanamBunHost){const response=await fetch("/__player",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${window.shravanamBunHost.token}`},body:JSON.stringify({method:"folder",request:{type:"media",command}}),cache:"no-store"});const result=await response.json();if(!response.ok)throw new Error(result.error);return result;}
 return (await import("./browser-media-folder")).browserMediaFolderRequest(command);
}

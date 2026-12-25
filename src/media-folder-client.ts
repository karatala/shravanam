import type {MediaFolderCommand,MediaFolderState} from "./data/media-folder";
export async function mediaFolderRequest(command:MediaFolderCommand):Promise<any>{
 if(window.shravanamDesktop?.dataFolderRequest)return window.shravanamDesktop.dataFolderRequest({type:"media",command});
 if(window.shravanamBunHost){const response=await fetch("/__player",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${window.shravanamBunHost.token}`},body:JSON.stringify({method:"folder",request:{type:"media",command}}),cache:"no-store"});const result=await response.json();if(!response.ok)throw new Error(result.error);return result;}
 return (await import("./browser-media-folder")).browserMediaFolderRequest(command);
}

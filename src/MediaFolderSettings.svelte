<script lang="ts">
 import {onMount,onDestroy} from "svelte";
 import {registerApplicationWriter} from "./application-writes";
 import {Capacitor} from "@capacitor/core";
 import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
 import {compareContent} from "./data/content-identity";
 import UiButton from "@karatala/ui/UiButton.svelte";
 import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
 import SegmentedControl from "./SegmentedControl.svelte";
 import RecordingCover from "./RecordingCover.svelte";
 import {recordingCover} from "./recording-cover";
 import {iconPaths} from "./icon-paths";
 import ErrorNotice from "./ErrorNotice.svelte";
 import InlineSpinner from "./InlineSpinner.svelte";
 import {canonical,DataError,type Library} from "./data/model";
 import {readMediaManifest,type MediaManifest,type MediaFolderState} from "./data/media-folder";
 import {mediaFolderRequest} from "./media-folder-client";
 import {browserLibrary} from "./data/browser-store";
 import {requestLibrary,libraryFailure} from "./library-client";
 import {backgroundWork,backgroundWorkAvailable} from "./background-client";
 import {hashText} from "./data/archive";
 let {active=true,folderAvailable,russian=false,onrefresh}:{active?:boolean;folderAvailable:boolean;russian?:boolean;onrefresh?:()=>Promise<unknown>|void}=$props();
 const text=(english:string,translation:string)=>russian?translation:english;
 const native=Capacitor.isNativePlatform()||Boolean(window.shravanamDesktopHost||window.shravanamBunHost);
 let transferState=$state<MediaFolderState|null>(null),library=$state.raw<Library|null>(null),manifests=$state<{name:string;data:MediaManifest}[]>([]),mode=$state("manual"),selected=$state(""),busy=$state(false),failure=$state("");
 let restoreReview=$state.raw<{name:string;mediaId:string;expected:string;comparison:"changed"|"unverified"}|null>(null);
 let cancelling=false;
 let backgroundOwned=$state(false),ownerReady=false;
 let polling=false,lastList=0,lastFinished="",attempted=new Set<string>();
 onDestroy(registerApplicationWriter(async()=>{let current=transferState;if(folderAvailable){try{current=await mediaFolderRequest({type:"state"});}catch(error){if(current?.supported)throw error;}}if(busy||restoreReview||current?.job?.status==="copying")throw new Error(text("Wait for the media copy or cancel it before continuing.","Дождитесь копирования медиа или отмените его перед продолжением."));}));
 const available=$derived(transferState?.availableIds.filter(id=>library?.records.some(record=>record.id===id&&record.kind==="media"))??[]);
 function title(id:string){const media=library?.records.find(record=>record.id===id&&record.kind==="media");return media?.kind==="media"?media.value.title:id;}
 async function load(){library=native?(await requestLibrary({type:"state"})).library:await (await browserLibrary()).snapshot();}
 async function listed(){const result=await mediaFolderRequest({type:"list"});manifests=result.manifests.map((item:{name:string;text:string})=>({name:item.name,data:readMediaManifest(item.text,item.name)}));lastList=Date.now();}
 async function action(operation:()=>Promise<void>){if(busy)return;busy=true;failure="";try{await operation();}catch(error){if(!cancelling){const labels=libraryFailure(error).split(" / ");failure=russian?labels.at(-1)!:labels[0];}}finally{busy=false;cancelling=false;}}
 function attemptKey(id:string){const media=library?.records.find(record=>record.id===id&&record.kind==="media");return id+":"+(media?.kind==="media"?media.value.file?.sha256??JSON.stringify(media.value.file):"");}
 async function copy(id:string){if(!id)return;attempted.add(attemptKey(id));if(backgroundOwned){await load();const media=library?.records.find(record=>record.id===id&&record.kind==="media"),file=media?.kind==="media"?media.value.file:null;await backgroundWork.command({type:"queue",command:{type:"enqueue",request:{type:"media",mediaId:id,direction:"copy",...(file?{sourceRevision:await hashText(canonical(file))}:{})},origin:"manual",...(file?.size?{total:file.size}:{})}});}else await mediaFolderRequest({type:"copy",mediaId:id});transferState=await mediaFolderRequest({type:"state"});}
 async function changeMode(value:string){await action(async()=>{if(backgroundOwned)await backgroundWork.command({type:"configure",autoMedia:value==="auto"});else{try{localStorage.setItem("shravanam.media-folder.mode",value);}catch{}}mode=value;attempted.clear();});}
 async function restore(name:string){
  const chosen=manifests.find(item=>item.name===name);if(!chosen)return;await load();
  const media=library!.records.find(record=>record.id===chosen.data.mediaId&&record.kind==="media");
  if(media?.kind!=="media")throw new Error("Load the library from this folder before restoring media. / Сначала загрузите библиотеку из этой папки, затем восстановите медиа.");
  const expected=canonical(media), comparison=media.value.file?compareContent(media.value.file,chosen.data.file):"same";
  if(media.value.file&&transferState?.availableIds.includes(media.id)&&comparison!=="same"){restoreReview={name,mediaId:media.id,expected,comparison};return;}
  await performRestore(name,media.id,expected);
 }
 async function performRestore(name:string,mediaId:string,expected:string){
  await load();if(canonical(library!.records.find(record=>record.id===mediaId&&record.kind==="media"))!==expected)throw new DataError("changed");
  if(backgroundOwned){const item=manifests.find(value=>value.name===name);await backgroundWork.command({type:"queue",command:{type:"enqueue",request:{type:"media",mediaId,direction:"restore",manifest:name,expected},origin:"manual",...(item?{total:item.data.file.size}:{})}});return;}
  const result=await mediaFolderRequest({type:"restore",name});
  if(native)await requestLibrary({type:"media-bind",...result,expected});else await (await import("./browser-media-folder")).bindRestoredBrowserMedia(result.mediaId,result.key,expected);
  await load();await onrefresh?.();
 }
 async function confirmRestore(){const chosen=restoreReview;if(!chosen)return;restoreReview=null;await action(()=>performRestore(chosen.name,chosen.mediaId,chosen.expected));}
 async function poll(){if(!ownerReady||polling||!folderAvailable||!active&&(backgroundOwned||mode!=="auto"&&transferState?.job?.status!=="copying"))return;polling=true;try{
  transferState=await mediaFolderRequest({type:"state"});if(!transferState?.supported)return;if(!library||!lastList||Date.now()-lastList>15000){await load();await listed();}
  if(transferState.job&&transferState.job.status!=="copying"&&transferState.job.id!==lastFinished){lastFinished=transferState.job.id;if(transferState.job.status==="failed"||transferState.job.status==="cancelled")attempted.add(attemptKey(transferState.job.mediaId));if(transferState.job.status==="failed")failure=transferState.job.error?.split(" / ")[russian?1:0]??text("Media copy failed. Retry.","Копирование не удалось. Повторите.");await listed();}
  if(!backgroundOwned&&mode==="auto"&&!document.hidden&&!busy&&!restoreReview&&transferState.job?.status!=="copying"){
   const next=available.find(id=>!attempted.has(attemptKey(id))&&!manifests.some(item=>{if(item.data.mediaId!==id)return false;const media=library?.records.find(record=>record.id===id&&record.kind==="media");return media?.kind!=="media"||!media.value.file?.sha256||media.value.file.sha256===item.data.file.sha256;}));if(next)await copy(next);
  }
 }catch(error){if(!transferState)transferState={supported:false,availableIds:[],job:null};else{const labels=libraryFailure(error).split(" / ");failure=russian?labels.at(-1)!:labels[0];}}finally{polling=false;}}
 onMount(()=>{let disposed=false;void(async()=>{backgroundOwned=await backgroundWorkAvailable();if(disposed)return;if(backgroundOwned)mode=(await backgroundWork.state()).autoMedia?"auto":"manual";else{try{mode=localStorage.getItem("shravanam.media-folder.mode")==="auto"?"auto":"manual";}catch{}}ownerReady=true;await poll();})().catch(error=>{failure=libraryFailure(error);});const timer=setInterval(()=>void poll(),1000);return()=>{disposed=true;clearInterval(timer);};});
</script>
{#if folderAvailable && transferState?.supported}
<section class="media-folder" aria-label={text("Media in data folder","Медиа в папке данных")}>
 <div class="toolbar"><strong>{text("Media files","Медиафайлы")}</strong><span class="spacer"></span><SegmentedControl label={text("Media copy mode","Копирование медиа")} value={mode} options={[{value:"manual",label:text("Manual","Вручную")},{value:"auto",label:text("Auto","Авто")}]} onchange={changeMode} /></div>
 <div class="copy-choice"><div class="choice"><UiSelect label={text("Recording to copy","Запись для копирования")} value={selected} onchange={event=>{selected=event.currentTarget.value;}}><option value="">{text("Choose a local copy","Выберите локальную копию")}</option>{#each available as id}<option value={id}>{title(id)}</option>{/each}</UiSelect></div><UiButton variant="icon" path={iconPaths.download} label={text("Copy media to folder","Скопировать медиа в папку")} disabled={busy||!selected||!backgroundOwned&&transferState.job?.status==="copying"} onclick={()=>action(()=>copy(selected))}/><UiButton variant="icon" path={iconPaths.refresh} label={text("Refresh media copies","Обновить список копий")} disabled={busy} onclick={()=>action(async()=>{await load();await listed();})}/></div>
 {#if !backgroundOwned&&transferState.job?.status==="copying"}<div class="toolbar" role="status"><span><InlineSpinner label={text("Copying media","Копирование медиа")} /> {title(transferState.job.mediaId)} · {Math.floor(transferState.job.total?transferState.job.bytes/transferState.job.total*100:0)}% · {(transferState.job.bytes/1000000).toFixed(1)} MB</span><UiButton variant="icon" path={iconPaths.close} label={text("Cancel media copy","Отменить копирование медиа")} onclick={()=>{cancelling=true;void mediaFolderRequest({type:"cancel"}).catch(error=>{failure=libraryFailure(error).split(" / ")[russian?1:0]??libraryFailure(error);});}}/></div>{/if}
 {#each manifests as item(item.name)}<article><RecordingCover src={library?recordingCover(library,{mediaId:item.data.mediaId,title:item.data.title}):undefined} video={item.data.kind==="video"}/><div class="copy"><span>{title(item.data.mediaId)===item.data.mediaId?item.data.title:title(item.data.mediaId)}</span><small>{(item.data.file.size/1000000).toFixed(1)} MB</small></div><UiButton variant="icon" path={iconPaths.upload} label={text("Use media copy on this device","Использовать копию на этом устройстве")} disabled={busy||transferState.job?.status==="copying"} onclick={()=>action(()=>restore(item.name))}/></article>{/each}
 <ErrorNotice message={failure}/>
</section>
{/if}
{#if restoreReview}
<UiModalDialog title={text("Use another media copy?","Использовать другую копию?")} layoutKey="media-folder-replace" onclose={()=>{restoreReview=null;}}>
 <p>{title(restoreReview.mediaId)}</p>
 <p>{restoreReview.comparison==="changed"?text("The saved copy contains different media.","Сохранённая копия отличается по содержимому."):text("The current file has not been checked against this copy.","Текущий файл ещё не сравнивался с этой копией.")} {text("Positions and notes will remain attached to this recording.","Позиции и заметки останутся у этой записи.")}</p>
 <ErrorNotice message={failure}/>
 {#snippet actions()}<UiButton label={text("Cancel","Отмена")} text={text("Cancel","Отмена")} onclick={()=>{restoreReview=null;}}/><UiButton label={text("Use copy","Использовать копию")} text={text("Use copy","Использовать копию")} onclick={confirmRestore}/>{/snippet}
</UiModalDialog>
{/if}
<style>
section{min-width:0;margin-top:10px;}.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:5px 0;}.spacer{flex:1;}.copy-choice{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:6px;margin:5px 0;}.choice{min-width:0;}strong{font-size:var(--ui-font-normal);}article{display:flex;align-items:start;gap:6px;padding:6px;margin:5px 0;background:var(--karatala-color-surface);border-radius:4px;}.copy{flex:1;min-width:0;overflow-wrap:anywhere;font-size:var(--ui-font-normal);}.copy small{display:block;color:var(--karatala-color-muted);text-align:right;font-size:var(--ui-font-small);}
</style>

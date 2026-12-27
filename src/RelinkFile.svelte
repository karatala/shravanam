<script lang="ts">
  import {onDestroy} from "svelte";
  import {registerApplicationWriter} from "./application-writes";
  import {Capacitor} from "@capacitor/core";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import {iconPaths} from "./icon-paths";
  import {requestLibrary,libraryFailure} from "./library-client";
  import {browserLibrary} from "./data/browser-store";
  import {pickBrowserFiles, type BrowserMediaFile} from "./browser-files";
  import {canonical,type LibraryRecord} from "./data/model";
  import {compareContent,hashContent,type RelinkPreview} from "./data/content-identity";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  let {media,russian=false,onrefresh}: {media:Extract<LibraryRecord,{kind:"media"}>;russian?:boolean;onrefresh?:()=>Promise<unknown>|void} = $props();
  const text=(english:string,translation:string)=>russian?translation:english;
  const native=Capacitor.isNativePlatform()||Boolean(window.shravanamDesktopHost||window.shravanamBunHost);
  let preview=$state.raw<RelinkPreview|null>(null), browserPicked:BrowserMediaFile|undefined, generation=0, expected="";
  let target=$state("");
  let busy=$state(false), failure=$state(""), confirmed=$state(false), message=$state("");
  onDestroy(registerApplicationWriter(async()=>{if(busy||preview)throw new Error(text("Finish choosing the replacement file before continuing.","Завершите выбор файла для замены перед продолжением."));}));
  $effect(()=>{if(target&&media.id!==target){preview=null;browserPicked=undefined;target="";}});
  async function choose(){
    const mediaId=media.id, before=canonical(media);busy=true;failure="";preview=null;confirmed=false;message="";
    try{
      if(native) preview=await requestLibrary({type:"relink",command:{type:"choose",mediaId}}) as RelinkPreview|null;
      else{
        const picking=pickBrowserFiles(false), library=await browserLibrary();generation=(await library.playbackDefaults()).generation;
        const picked=(await picking)?.[0];if(!picked)return;
        const file={name:picked.file.name,size:picked.file.size,lastModified:picked.file.lastModified,sha256:await hashContent(picked.file.stream())};
        const kind=/\.(mp4|m4v|webm|mkv|mov)$/i.test(file.name)?"video":"audio";
        if(kind!==media.value.mediaType)throw new Error("Choose the same media type. / Выберите тот же тип медиа.");
        browserPicked=picked;expected=before;preview={token:"relink-0",file,kind,comparison:compareContent(media.value.file,file)};
      }
      if(media.id!==mediaId){preview=null;return;}target=mediaId;
    }catch(error){failure=libraryFailure(error).split(" / ")[russian?1:0] ?? libraryFailure(error);}
    finally{busy=false;}
  }
  async function apply(){
    if(!preview||media.id!==target)return;busy=true;failure="";
    try{
      if(native)await requestLibrary({type:"relink",command:{type:"apply",token:preview.token}});
      else{const library=await browserLibrary();await library.relinkFile(target,preview.file,preview.kind,generation,expected,browserPicked?.handle);}
      preview=null;message=text("File linked. Saved positions and notes are kept.","Файл привязан. Позиции и заметки сохранены.");await onrefresh?.();
    }catch(error){failure=libraryFailure(error).split(" / ")[russian?1:0] ?? libraryFailure(error);}
    finally{busy=false;}
  }
</script>
{#if !media.value.sourceId}
<section class="relink" aria-label={text("File access","Доступ к файлу")}>
  <BusyButton busy={busy&&!preview} label={text("Checking file…","Проверка файла…")}><UiButton size="medium" label={text("Choose or verify local file","Выбрать или проверить локальный файл")} text={busy?text("Checking file…","Проверка файла…"):text("Link file","Привязать файл")} path={iconPaths.folderOpen} disabled={busy} onclick={choose} /></BusyButton>
  {#if preview && target===media.id}<div class="preview"><p>{preview.file.name} · {(preview.file.size/1000000).toFixed(1)} MB</p><p>{preview.comparison==="same"?text("Same content","Содержимое совпадает"):preview.comparison==="changed"?text("File content differs","Содержимое файла отличается"):text("No previous content hash","Нет прежней проверки содержимого")}</p>
    {#if preview.comparison!=="same"}<UiCheckboxButton compact label={text("Keep positions and notes for this file","Сохранить позиции и заметки для этого файла")} checked={confirmed} onchange={checked=>{confirmed=checked;}} />{/if}
    <BusyButton busy={busy} label={text("Linking file…","Привязка файла…")}><UiButton size="medium" label={text("Use this file","Использовать этот файл")} text={text("Link","Привязать")} path={iconPaths.check} disabled={busy||preview.comparison!=="same"&&!confirmed} onclick={apply} /></BusyButton>
  </div>{/if}
  {#if message}<p role="status">{message}</p>{/if}<ErrorNotice message={failure}/>
</section>
{/if}
<style>
section{min-width:0;margin-top:var(--app-space-2);}p{margin:var(--app-space-1) 0;font-size:var(--ui-font-normal);overflow-wrap:anywhere;}.preview{display:flex;flex-wrap:wrap;gap:var(--app-space-1);align-items:center;}.preview p{flex-basis:100%;}
</style>

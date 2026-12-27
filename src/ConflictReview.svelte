<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import {canonical, type Library, type LibraryRecord, type Tombstone} from "./data/model";
  import {conflictGroups} from "./data/causal";
  import ErrorNotice from "./ErrorNotice.svelte";
  import ConfirmButton from "./ConfirmButton.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import {libraryFailure} from "./library-client";
  import {iconPaths} from "./icon-paths";
  let {library, onresolve, russian = false}: {library:Library; onresolve:(id:string,index:number,expected:string)=>Promise<void>; russian?:boolean} = $props();
  const text = (english:string, translation:string) => russian ? translation : english;
  let selected = $state<Record<string,string>>({});
  let busy = $state<string | null>(null), failure = $state("");
  const conflicts = $derived(conflictGroups(library));
  const kindNames:Record<string,string> = $derived({media:text("Recording","Запись"),source:text("Source","Источник"),note:text("Note","Заметка"),bookmark:text("Bookmark","Закладка"),chapter:text("Chapter","Глава"),text:text("Text","Текст"),image:text("Cover","Обложка"),playlist:text("Playlist","Плейлист"),progress:text("Position","Позиция"),history:text("History","История"),settings:text("Settings","Настройки"),"recording-state":text("Trash state","Корзина"),"audio-effects":text("Effects","Эффекты"),"youtube-materials":text("Materials","Материалы")});
  function preview(value: LibraryRecord | Tombstone) {
    if (!("value" in value)) return text("Delete this item", "Удалить эту запись");
    if (value.kind === "recording-state") return value.value.trashed ? text("In Trash", "В корзине") : text("In Library", "В библиотеке");
    const fields = value.value as Record<string,unknown>;
    if (typeof fields.dataUrl === "string") return text("Cover image", "Изображение обложки");
    return String(fields.edited ?? fields.original ?? fields.text ?? fields.label ?? fields.title ?? (value.kind === "progress" ? fields.position : JSON.stringify(fields))).slice(0,1000);
  }
  function title(value:LibraryRecord | Tombstone) {
    if (!("value" in value)) return kindNames[value.kind] ?? value.kind;
    const fields = value.value as Record<string,unknown>, target = fields.mediaId ?? fields.targetId;
    const record = library.records.find(record=>record.id===target);
    return `${kindNames[value.kind] ?? value.kind}${record?.kind === "media" || record?.kind === "source" ? " · " + record.value.title : ""}`;
  }
  async function apply(id:string, choices:(LibraryRecord | Tombstone)[]) {
    busy=id; failure="";
    try { await onresolve(id,Number(selected[id] ?? "0"),canonical(choices)); }
    catch(error) {failure=libraryFailure(error).split(" / ")[russian?1:0] ?? libraryFailure(error);}
    finally {busy=null;}
  }
</script>
{#if conflicts.length}
<SettingsGroup title={`${text("Choose a version","Выберите версию")} · ${conflicts.length}`}>
  {#each conflicts as item (item.id)}
    <article>
      <div class="row"><span class="title">{title(item.choices[0])}</span>{#if "value" in (item.choices[Number(selected[item.id] ?? "0")] ?? item.choices[0])}<UiButton size="medium" variant="icon" path={iconPaths.check} label={text("Use selected version","Использовать выбранную версию")} disabled={busy !== null} onclick={()=>apply(item.id,item.choices)} />{:else}<ConfirmButton variant="icon" path={iconPaths.delete} label={text("Delete this item on all devices","Удалить эту запись на всех устройствах")} disabled={busy !== null} message={text(`Delete “${title(item.choices[0])}” on all your devices? The other versions are not kept.`,`Удалить «${title(item.choices[0])}» на всех ваших устройствах? Другие версии не сохранятся.`)} confirm={text("Delete","Удалить")} run={()=>apply(item.id,item.choices)} />{/if}</div>
      <UiSelect label={text("Version","Версия")} value={selected[item.id] ?? "0"} onchange={event=>{selected[item.id]=event.currentTarget.value;}}>
        {#each item.choices as choice, idx}<option value={String(idx)}>{"value" in choice ? `${idx+1} · ${preview(choice).slice(0,80)}` : text("Delete","Удалить")}</option>{/each}
      </UiSelect>
      <p>{preview(item.choices[Number(selected[item.id] ?? "0")] ?? item.choices[0])}</p>
    </article>
  {/each}
</SettingsGroup>
<ErrorNotice message={failure} />
{/if}
<style>
  article {padding:var(--app-space-2) 0;min-width:0;}
  .row {display:flex;align-items:center;gap:var(--app-space-2);}
  .title {flex:1;min-width:0;overflow-wrap:anywhere;font-size:var(--ui-font-normal);}
  p {font-size:var(--ui-font-normal);white-space:pre-wrap;overflow-wrap:anywhere;max-height:140px;overflow:auto;margin:var(--app-space-2) 0 0;}
</style>

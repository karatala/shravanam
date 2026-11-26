<script lang="ts">
  import Icon from "./Icon.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { releasePointerFocus } from "@karatala/dom-input";
  import type { Library, LibraryRecord } from "./data/model";
  import { primaryRecords } from "./library";
  import { formatTime } from "./playback";

  let { library, currentMediaId, focusedRecordId = null, russian, onseek }: { library: Library; currentMediaId: string | null; focusedRecordId?: string | null; russian: boolean; onseek: (time: number) => void | Promise<void> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let selectedId = $state<string | null>(null);
  let variant = $state("edited");
  let cueLimit = $state(100);
  let failure = $state("");
  let previousTarget = "";
  const records = $derived(primaryRecords(library));
  const media = $derived(records.find(record => record.kind === "media" && record.id === currentMediaId));
  const sourceId = $derived(media?.kind === "media" ? media.value.sourceId : null);
  const materials = $derived(records.filter(record => record.kind === "bookmark" || record.kind === "chapter" ? record.value.mediaId === currentMediaId : record.kind === "note" || record.kind === "text" ? record.value.targetId === currentMediaId || record.value.targetId === sourceId : false));
  const selected = $derived(materials.find(record => record.id === selectedId));
  $effect(() => {
    const key = `${currentMediaId ?? ""}:${focusedRecordId ?? ""}`;
    if (key === previousTarget) return;
    previousTarget = key;
    selectedId = focusedRecordId;
    variant = "edited"; cueLimit = 100; failure = "";
  });
  function title(record: LibraryRecord) {
    if (record.kind === "bookmark") return record.value.label || text("Bookmark", "Закладка");
    if (record.kind === "chapter") return record.value.title || text("Chapter", "Глава");
    if (record.kind === "note") return text("Note", "Заметка");
    if (record.kind === "text") return ({ description: text("Description", "Описание"), comment: text("Comment", "Комментарий"), subtitle: text("Subtitles", "Субтитры"), transcript: text("Transcript", "Расшифровка") })[record.value.role] + (record.value.language ? ` · ${record.value.language}` : "");
    return "";
  }
  function preview(record: LibraryRecord) {
    if (record.kind === "note") return record.value.text.slice(0, 180);
    if (record.kind === "text") return (record.value.edited ?? record.value.original).slice(0, 180);
    return "";
  }
  function select(id: string | null) { selectedId = id; variant = "edited"; cueLimit = 100; failure = ""; }
  async function seek(time: number) {
    failure = "";
    try { await onseek(time); }
    catch { failure = text("Cannot open this position. Open the recording file in the player and try again.", "Не удалось открыть позицию. Откройте файл записи в плеере и повторите попытку."); }
  }
</script>

<section class="saved-reader" aria-label={text("Recording materials", "Материалы записи")}>
  {#if selected}
    <div class="reader-toolbar"><button type="button" onclick={() => select(null)} onpointerup={releasePointerFocus}><Icon name="back" size={18} />{text("Materials", "Материалы")}</button><strong>{title(selected)}</strong></div>
    {#if selected.kind === "text"}
      {#if selected.value.edited !== null}<SegmentedControl label={text("Text version", "Версия текста")} value={variant} options={[{ value: "edited", label: text("Edited", "Изменённое") }, { value: "original", label: text("Original", "Исходное") }]} onchange={value => { variant = value; cueLimit = 100; }} />{/if}
      {#if selected.value.cues.length && (selected.value.edited === null || variant === "original")}
        <div class="cues">{#each selected.value.cues.slice(0, cueLimit) as cue, idx (`${selected.id}-${idx}`)}<div class="cue"><button type="button" class="position" onclick={() => seek(cue.start)} onpointerup={releasePointerFocus}>{formatTime(cue.start)}</button><p>{cue.text}</p></div>{/each}</div>
        {#if selected.value.cues.length > cueLimit}<button type="button" onclick={() => { cueLimit += 100; }} onpointerup={releasePointerFocus}>{text("Show more", "Показать ещё")}</button>{/if}
      {:else}<div class="text-content">{variant === "edited" ? selected.value.edited ?? selected.value.original : selected.value.original}</div>{/if}
    {:else if selected.kind === "note"}
      {#if selected.value.time !== null}<button type="button" class="position" onclick={() => seek(selected.value.time!)} onpointerup={releasePointerFocus}>{formatTime(selected.value.time)}</button>{/if}
      {#if selected.value.fragment}<blockquote>{selected.value.fragment.quote}</blockquote>{/if}
      <div class="text-content">{selected.value.text}</div>
    {:else if selected.kind === "bookmark" || selected.kind === "chapter"}
      <button type="button" class="position" onclick={() => seek(selected.kind === "bookmark" ? selected.value.time : selected.kind === "chapter" ? selected.value.start : 0)} onpointerup={releasePointerFocus}><Icon name="play" size={18} />{formatTime(selected.kind === "bookmark" ? selected.value.time : selected.value.start)}</button>
    {/if}
  {:else if !materials.length}<p class="hint">{text("No saved materials for this recording", "У этой записи пока нет сохранённых материалов")}</p>
  {:else}
    <div class="material-list">{#each materials as record (record.id)}<button type="button" class="material" onclick={() => select(record.id)} onpointerup={releasePointerFocus}><strong>{title(record)}</strong>{#if preview(record)}<span>{preview(record)}</span>{/if}</button>{/each}</div>
  {/if}
  {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
</section>

<style>
  .saved-reader { display: grid; gap: 8px; min-width: 0; }
  button { min-height: 28px; padding: 4px 7px; border: none; border-radius: 4px; color: var(--ui-text); background: var(--ui-control-surface); }
  button:hover:not(:disabled) { background: var(--ui-control-hover); }
  .reader-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .reader-toolbar strong { font-size: 12px; font-weight: 500; }
  .position { color: var(--ui-accent); font-variant-numeric: tabular-nums; }
  .cues { display: grid; gap: 4px; }
  .cue { display: flex; align-items: start; gap: 8px; }
  .cue p { flex: 1; min-width: 0; margin: 4px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .text-content { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; user-select: text; }
  blockquote { margin: 0; padding: 8px; background: var(--ui-subtle-surface); color: var(--ui-text-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
  .material-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 5px; }
  .material { display: grid; gap: 4px; min-width: 0; text-align: left; justify-content: stretch; padding: 8px; }
  .material strong { font-size: 12px; font-weight: 500; }
  .material span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--ui-text-muted); }
  .hint { margin: 0; padding: 12px 0; color: var(--ui-text-muted); }
  .failure { color: #efbd86; margin: 0; }
</style>

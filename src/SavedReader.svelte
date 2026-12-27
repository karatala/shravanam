<script lang="ts">
  import ErrorNotice from "./ErrorNotice.svelte";
  import RelinkFile from "./RelinkFile.svelte";
  import { iconPaths } from "./icon-paths";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import TextEditor from "./TextEditor.svelte";
  import type { Library, LibraryRecord } from "./data/model";
  import { primaryRecords } from "./library";
  import { formatTime } from "./playback";
  import { preferredSubtitleTracks, subtitlePreferences } from "./subtitle-preferences";

  let { library, currentMediaId, focusedRecordId = null, russian, onseek, onrefresh }: { library: Library; currentMediaId: string | null; focusedRecordId?: string | null; russian: boolean; onrefresh?: () => Promise<unknown> | void; onseek: (time: number) => void | Promise<void> } = $props();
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
  const firstSubtitle = $derived(preferredSubtitleTracks(materials.filter((record): record is Extract<LibraryRecord, { kind: "text" }> => record.kind === "text" && ["subtitle", "transcript"].includes(record.value.role)), $subtitlePreferences.preferred)[0]);
  const selected = $derived(materials.find(record => record.id === selectedId) ?? materials.find(record => record.kind === "text" && record.value.role === "description") ?? firstSubtitle ?? materials[0]);
  $effect(() => {
    const key = `${currentMediaId ?? ""}:${focusedRecordId ?? ""}`;
    if (key === previousTarget) return;
    previousTarget = key;
    selectedId = focusedRecordId;
    variant = "edited"; cueLimit = 100; failure = "";
  });
  function title(record: LibraryRecord) {
    if (record.kind === "bookmark") return formatTime(record.value.time) + " · " + (record.value.label || text("Bookmark", "Закладка"));
    if (record.kind === "chapter") return formatTime(record.value.start) + " · " + (record.value.title || text("Chapter", "Глава"));
    if (record.kind === "note") {
      const preview = record.value.text.trim().split(/\r?\n/, 1)[0].slice(0, 64);
      return [text("Note", "Заметка"), record.value.time === null ? "" : formatTime(record.value.time), preview].filter(Boolean).join(" · ");
    }
    if (record.kind === "text") return ({ description: text("Description", "Описание"), comment: text("Comment", "Комментарий"), subtitle: text("Subtitles", "Субтитры"), transcript: text("Transcript", "Расшифровка") })[record.value.role] + (record.value.language ? ` · ${record.value.language}` : "");
    return "";
  }
  function select(id: string | null) { selectedId = id; variant = "edited"; cueLimit = 100; failure = ""; }
  async function seek(time: number) {
    failure = "";
    try { await onseek(time); }
    catch { failure = text("Cannot open this position. Open the recording file in the player and try again.", "Не удалось открыть позицию. Откройте файл записи в плеере и повторите попытку."); }
  }
</script>

<section data-ui-owner="SavedReader" class="saved-reader" aria-label={text("Recording materials", "Материалы записи")}>
  {#if media?.kind === "media"}<RelinkFile {media} {russian} {onrefresh} />{/if}
  {#if selected}
    <div class="reader-toolbar"><div class="material-choice"><UiSelect label={text("Recording material", "Материал записи")} value={selected.id} onchange={event => select(event.currentTarget.value)}>{#each materials as record (record.id)}<option value={record.id}>{title(record)}</option>{/each}</UiSelect></div></div>
    {#if selected.kind === "text"}
      {#if selected.value.edited !== null}<SegmentedControl label={text("Text version", "Версия текста")} value={variant} options={[{ value: "edited", label: text("Edited", "Изменённое") }, { value: "original", label: text("Original", "Исходное") }]} onchange={value => { variant = value; cueLimit = 100; }} />{/if}
      {#if selected.value.cues.length && (selected.value.edited === null || variant === "edited")}
        <div class="cues">{#each selected.value.cues.slice(0, cueLimit) as cue, idx (`${selected.id}-${idx}`)}<div class="cue"><UiButton size="medium" label={String(formatTime(cue.start))} type="button" class="position" onclick={() => seek(cue.start)} text={String(formatTime(cue.start))} /><p>{cue.text}</p></div>{/each}</div>
        {#if selected.value.cues.length > cueLimit}<UiButton size="medium" label={String(text("Show more", "Показать ещё"))} type="button" onclick={() => { cueLimit += 100; }} text={String(text("Show more", "Показать ещё"))} />{/if}
      {:else}<TextEditor class="text-content" fill readOnly language={["description", "comment"].includes(selected.value.role) ? "markdown" : "plaintext"} label={title(selected)} value={variant === "edited" ? selected.value.edited ?? selected.value.original : selected.value.original} />{/if}
    {:else if selected.kind === "note"}
      {#if selected.value.time !== null}<UiButton size="medium" label={String(formatTime(selected.value.time))} type="button" class="position" onclick={() => seek(selected.value.time!)} text={String(formatTime(selected.value.time))} />{/if}
      {#if selected.value.fragment}<blockquote>{selected.value.fragment.quote}</blockquote>{/if}
      <TextEditor class="text-content" fill readOnly language="markdown" label={text("Note", "Заметка")} value={selected.value.text} />
    {:else if selected.kind === "bookmark" || selected.kind === "chapter"}
      <UiButton size="medium" label={String(formatTime(selected.kind === "bookmark" ? selected.value.time : selected.value.start))} type="button" class="position" onclick={() => seek(selected.kind === "bookmark" ? selected.value.time : selected.kind === "chapter" ? selected.value.start : 0)} path={iconPaths["play"]} text={String(formatTime(selected.kind === "bookmark" ? selected.value.time : selected.value.start))} />
    {/if}
  {:else}<p class="hint">{text("No saved materials for this recording", "У этой записи пока нет сохранённых материалов")}</p>{/if}
  {#if failure}<ErrorNotice message={failure} />{/if}
</section>

<style>
  .saved-reader { display: grid; gap: var(--app-space-2); min-width: 0; }

  .reader-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-2); }
  .material-choice { flex: 1; min-width: 140px; max-width: 440px; }
  .cues { display: grid; gap: var(--app-space-1); max-height: calc(var(--app-viewport-height, 100dvh) - 250px); min-height: 160px; overflow: auto; }
  .cue { display: flex; align-items: start; gap: var(--app-space-2); }
  .cue p { flex: 1; min-width: 0; margin: var(--app-space-1) 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  :global([data-ui-owner="SavedReader"]) :global(.text-content) { --ui-text-editor-height: max(160px, calc(var(--app-viewport-height, 100dvh) - 250px)); }
  blockquote { margin: 0; padding: var(--app-space-2); background: var(--karatala-color-surface); color: var(--karatala-color-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
  .hint { margin: 0; padding: var(--app-space-3) 0; color: var(--karatala-color-muted); }
</style>

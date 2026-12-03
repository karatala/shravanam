<script lang="ts">
  import type { LibraryView } from "./recording-card";
  import { sortLibraryItems, type LibrarySort } from "./library-sort";
  import RecordingCard from "./RecordingCard.svelte";
  import { recordingCards, recordingCardData } from "./recording-card";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import { primaryRecords } from "./library";
  import { trashedRecordings } from "./recording-trash";
  import type { Library } from "./data/model";
  let { sort = "default", library, query = "", russian, onrestore, cardView = "compact", onread, onedit, onshare }: { library: Library; sort?: LibrarySort; query?: string; russian: boolean; onrestore: (mediaId: string) => void | Promise<void>; cardView?: LibraryView; onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown } = $props();
  let busy = $state(""), failure = $state(""), failedId = $state("");
  const text = (english: string, translation: string) => russian ? translation : english;
  const trashDates = $derived(new Map(primaryRecords(library).flatMap(record => record.kind === "recording-state" && record.value.trashed ? [[record.value.mediaId, record.updatedAt] as const] : [])));
  const records = $derived(sortLibraryItems(trashedRecordings(library).filter(record => query.trim().toLocaleLowerCase().split(/\s+/).every(word => record.value.title.toLocaleLowerCase().includes(word))), sort, record => record.value.title, russian, record => ({trashed:trashDates.get(record.id)})));
  const cards = $derived(recordingCards(library));
  const recovery = $derived.by(() => { const target = failedId; return target ? { label: text("Retry", "Повторить"), run: () => restore(target, true) } : undefined; });
  async function restore(mediaId: string, retry = false) {
    if (busy) return;
    busy = mediaId; failure = "";
    try { await onrestore(mediaId); failedId = ""; }
    catch (error) { failedId = mediaId; failure = text("Cannot restore this recording.", "Не удалось восстановить запись."); if (retry) throw error; }
    finally { busy = ""; }
  }
</script>

<section class="trash-panel" aria-label={text("Trash", "Корзина")}>
  <ErrorNotice message={failure} action={recovery} />
  {#if !records.length}<p class="empty">{query.trim() ? text("No matching recordings", "Подходящих записей нет") : text("Trash is empty", "Корзина пуста")}</p>{/if}
  <div class="trash-recordings">
    {#each records as record (record.id)}
      <RecordingCard data={recordingCardData(cards, library, { mediaId: record.id, title: record.value.title })} view={cardView} {russian} {query} {onread}
        primary={{ label: text("Restore recording", "Восстановить запись"), path: iconPaths.undo, disabled: !!busy, run: () => restore(record.id) }}
        edit={onedit ? { label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, disabled: !!busy, run: () => onedit?.(record.id) } : undefined}
        share={onshare ? { label: text("Share texts and links", "Поделиться текстами и ссылками"), path: iconPaths.share, disabled: !!busy, run: () => onshare?.(record.id) } : undefined} />
    {/each}
  </div>
</section>

<style>
  .trash-recordings { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 8px; align-items: start; }
  .empty { color: var(--ui-text-muted); }
</style>

<script lang="ts">
  import type { LibraryView } from "./recording-card";
  import { sortLibraryItems, type LibrarySort } from "./library-sort";
  import RecordingCard from "./RecordingCard.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import { recordingCards, recordingCardData } from "./recording-card";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import { primaryRecords } from "./library";
  import { trashTargets, trashedRecordings, type TrashTarget } from "./recording-trash";
  import { libraryFailure } from "./library-client";
  import type { Library } from "./data/model";
  let { sort = "default", library, query = "", russian, onrestore, onpurge, currentMediaId, cardView = "compact", onread, onedit, onshare }: { library: Library; sort?: LibrarySort; query?: string; russian: boolean; onrestore: (mediaId: string) => void | Promise<void>; onpurge: (targets: TrashTarget[]) => Promise<void>; currentMediaId?: string | null; cardView?: LibraryView; onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown } = $props();
  let busy = $state(""), failure = $state(""), failedId = $state("");
  const text = (english: string, translation: string) => russian ? translation : english;
  const trashDates = $derived(new Map(primaryRecords(library).flatMap(record => record.kind === "recording-state" && record.value.trashed ? [[record.value.mediaId, record.updatedAt] as const] : [])));
  const records = $derived(sortLibraryItems(trashedRecordings(library).filter(record => query.trim().toLocaleLowerCase().split(/\s+/).every(word => record.value.title.toLocaleLowerCase().includes(word))), sort, record => record.value.title, russian, record => ({trashed:trashDates.get(record.id)})));
  const cards = $derived(recordingCards(library));
  const targets = $derived(trashTargets(library));
  const byId = $derived(new Map(targets.map(target => [target.mediaId, target])));
  const emptyLabel = $derived(text("Empty Trash", "Очистить корзину"));
  const deleteLabel = $derived(text("Delete permanently", "Удалить навсегда"));
  const activeWarning = $derived(text("Open another recording before deleting the current one.", "Чтобы удалить текущую запись, откройте другую."));
  let deletion = $state.raw<{ targets: TrashTarget[]; title: string; recording?: string } | null>(null);
  let deleting = $state(false), deleteFailure = $state("");
  export function emptyAction() {
    if (!targets.length) return undefined;
    const active = !!currentMediaId && byId.has(currentMediaId);
    return { label: emptyLabel, title: active ? activeWarning : emptyLabel, path: iconPaths.delete,
      disabled: !!busy || deleting || active, run: () => review(targets, emptyLabel) };
  }
  function review(targets: TrashTarget[], title: string, recording?: string) {
    if (!targets.length || busy || deleting) return;
    deleteFailure = "";
    deletion = { targets, title, recording };
  }
  async function purge(retry = false) {
    const pending = deletion;
    if (!pending || deleting || busy) return;
    deleting = true; deleteFailure = "";
    try { await onpurge(pending.targets); deletion = null; }
    catch (error) { const message = libraryFailure(error); deleteFailure = message.split(" / ")[russian ? 1 : 0] ?? message; if (retry) throw error; }
    finally { deleting = false; }
  }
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
      {@const target = byId.get(record.id)}
      <RecordingCard data={recordingCardData(cards, library, { mediaId: record.id, title: record.value.title })} view={cardView} {russian} {query} {onread} trashable={false}
        swipeRight={[{ label: text("Restore recording", "Восстановить запись"), path: iconPaths.restore, tone: "primary", fullSwipe: true, disabled: !!busy, run: () => restore(record.id) }]}
        swipeLeft={target ? [{ label: deleteLabel, path: iconPaths.deleteForever, tone: "danger", fullSwipe: true, disabled: !!busy || deleting || record.id === currentMediaId, run: () => review([target], deleteLabel, record.value.title) }] : []}
        primary={{ label: text("Restore recording", "Восстановить запись"), path: iconPaths.undo, disabled: !!busy, run: () => restore(record.id) }}
        menuActions={target ? [{ label: record.id === currentMediaId ? activeWarning : deleteLabel, path: iconPaths.delete, disabled: !!busy || deleting || record.id === currentMediaId, run: () => review([target], deleteLabel, record.value.title) }] : []}
        edit={onedit ? { label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, disabled: !!busy, run: () => onedit?.(record.id) } : undefined}
        share={onshare ? { label: text("Share texts and links", "Поделиться текстами и ссылками"), path: iconPaths.share, disabled: !!busy, run: () => onshare?.(record.id) } : undefined} />
    {/each}
  </div>
</section>

{#if deletion}
  <UiModalDialog title={deletion.title} layoutKey="purge-recordings" onclose={() => { if (!deleting) deletion = null; }}>
    <ErrorNotice message={deleteFailure} action={{ label: text("Retry", "Повторить"), run: () => purge(true) }} />
    <p>{deletion.recording ? text(`Permanently remove “${deletion.recording}” and its saved materials from the library?`, `Навсегда удалить «${deletion.recording}» и её сохранённые материалы из библиотеки?`) : text(`Permanently remove all ${deletion.targets.length} recordings in Trash and their saved materials from the library?`, `Навсегда удалить все записи из корзины и их сохранённые материалы? Записей: ${deletion.targets.length}.`)}</p>
    <p>{text("Audio and video files stay on the device.", "Аудио- и видеофайлы остаются на устройстве.")}</p>
    {#snippet actions()}
      <UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={deleting} onclick={() => deletion = null} />
      <UiButton label={deleteLabel} text={deleteLabel} path={iconPaths.delete} tone="danger" disabled={deleting} onclick={() => purge()} />
    {/snippet}
  </UiModalDialog>
{/if}

<style>
  .trash-recordings { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 8px; align-items: start; }
  .empty { color: var(--karatala-color-muted); }
</style>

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
  import { downloadFactsLabel } from "./download-facts";
  import type { FileAction, TrashedFile } from "./storage-policy";
  let { sort = "default", library, query = "", russian, files = [], onfiles, onrestore, onpurge, currentMediaId, cardView = "compact", onread, onedit, onshare }: { library: Library; sort?: LibrarySort; query?: string; russian: boolean; /** Downloaded files in Trash. */ files?: TrashedFile[]; onfiles?: (action: FileAction, ids: string[]) => Promise<unknown>; onrestore: (mediaId: string) => void | Promise<void>; onpurge: (targets: TrashTarget[]) => Promise<void>; currentMediaId?: string | null; cardView?: LibraryView; onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown } = $props();
  let busy = $state(""), failure = $state(""), failedId = $state("");
  const text = (english: string, translation: string) => russian ? translation : english;
  const trashDates = $derived(new Map(primaryRecords(library).flatMap(record => record.kind === "recording-state" && record.value.trashed ? [[record.value.mediaId, record.updatedAt] as const] : [])));
  const records = $derived(sortLibraryItems(trashedRecordings(library).filter(record => matches(record.value.title)), sort, record => record.value.title, russian, record => ({trashed:trashDates.get(record.id)})));
  const cards = $derived(recordingCards(library));
  const matches = (title: string) => query.trim().toLocaleLowerCase().split(/\s+/).every(word => title.toLocaleLowerCase().includes(word));
  const shownFiles = $derived(sortLibraryItems(files.map(file => ({ ...file, data: { ...recordingCardData(cards, library, { url: file.url, title: file.name }), video: !file.audioOnly } })).filter(file => matches(file.data.title)), sort, file => file.data.title, russian, file => ({ trashed: file.trashedAt, bytes: file.bytes })));
  const targets = $derived(trashTargets(library));
  const byId = $derived(new Map(targets.map(target => [target.mediaId, target])));
  const emptyLabel = $derived(text("Empty Trash", "Очистить корзину"));
  const deleteLabel = $derived(text("Delete permanently", "Удалить навсегда"));
  const activeWarning = $derived(text("Open another recording before deleting the current one.", "Чтобы удалить текущую запись, откройте другую."));
  let deletion = $state.raw<{ targets: TrashTarget[]; files: string[]; title: string; recording?: string } | null>(null);
  let deleting = $state(false), deleteFailure = $state("");
  export function emptyAction() {
    if (!targets.length && !files.length) return undefined;
    const active = !!currentMediaId && byId.has(currentMediaId);
    return { label: emptyLabel, title: active ? activeWarning : emptyLabel, path: iconPaths.delete,
      disabled: !!busy || deleting || active, run: () => review(targets, files.map(file => file.id), emptyLabel) };
  }
  function review(targets: TrashTarget[], files: string[], title: string, recording?: string) {
    if (busy || deleting) return;
    deleteFailure = "";
    deletion = { targets, files, title, recording };
  }
  async function purge(retry = false) {
    const pending = deletion;
    if (!pending || deleting || busy) return;
    deleting = true; deleteFailure = "";
    try {
      if (pending.targets.length) await onpurge(pending.targets);
      if (pending.files.length) await onfiles?.("purge", pending.files);
      deletion = null;
    } catch (error) {
      const message = libraryFailure(error); deleteFailure = message.split(" / ")[russian ? 1 : 0] ?? message;
      // The recordings can be deleted already when a file is not.
      const left = { ...pending, targets: pending.targets.filter(target => byId.has(target.mediaId)), files: pending.files.filter(id => files.some(file => file.id === id)) };
      if (left.targets.length || left.files.length) deletion = left; else { deletion = null; failure = deleteFailure; failedId = ""; }
      if (retry) throw error;
    }
    finally { deleting = false; }
  }
  const recovery = $derived.by(() => { const target = failedId; return target ? { label: text("Retry", "Повторить"), run: () => restore(target, true) } : undefined; });
  async function restoreFile(id: string) {
    if (busy) return;
    busy = id; failure = ""; failedId = "";
    try { await onfiles?.("restore", [id]); }
    catch (error) { const message = libraryFailure(error); failure = message.split(" / ")[russian ? 1 : 0] ?? message; }
    finally { busy = ""; }
  }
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
  {#if !records.length && !shownFiles.length}<p class="empty">{query.trim() ? text("Nothing found", "Ничего не найдено") : text("Trash is empty", "Корзина пуста")}</p>{/if}
  <div class="trash-recordings">
    {#each records as record (record.id)}
      {@const target = byId.get(record.id)}
      <RecordingCard data={recordingCardData(cards, library, { mediaId: record.id, title: record.value.title })} view={cardView} {russian} {query} {onread} trashable={false}
        swipeRight={[{ label: text("Restore recording", "Восстановить запись"), path: iconPaths.restore, tone: "primary", fullSwipe: true, disabled: !!busy, run: () => restore(record.id) }]}
        swipeLeft={target ? [{ label: deleteLabel, path: iconPaths.deleteForever, tone: "danger", fullSwipe: true, disabled: !!busy || deleting || record.id === currentMediaId, run: () => review([target], [], deleteLabel, record.value.title) }] : []}
        primary={{ label: text("Restore recording", "Восстановить запись"), path: iconPaths.undo, disabled: !!busy, run: () => restore(record.id) }}
        menuActions={target ? [{ label: record.id === currentMediaId ? activeWarning : deleteLabel, path: iconPaths.delete, disabled: !!busy || deleting || record.id === currentMediaId, run: () => review([target], [], deleteLabel, record.value.title) }] : []}
        edit={onedit ? { label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, disabled: !!busy, run: () => onedit?.(record.id) } : undefined}
        share={onshare ? { label: text("Share texts and links", "Поделиться текстами и ссылками"), path: iconPaths.share, disabled: !!busy, run: () => onshare?.(record.id) } : undefined} />
    {/each}
    {#each shownFiles as file (file.id)}
      {@const again = { label: text("Restore file", "Восстановить файл"), path: iconPaths.restore, disabled: !!busy, run: () => restoreFile(file.id) }}
      {@const remove = { label: deleteLabel, path: iconPaths.deleteForever, disabled: !!busy || deleting, run: () => review([], [file.id], deleteLabel, file.data.title) }}
      <RecordingCard data={file.data} fileFacts={downloadFactsLabel(file, russian)} view={cardView} {russian} {query} trashable={false}
        swipeRight={[{ ...again, tone: "primary", fullSwipe: true }]} swipeLeft={[{ ...remove, tone: "danger", fullSwipe: true }]} primary={{ ...again, path: iconPaths.undo }} menuActions={[{ ...remove, path: iconPaths.delete }]}>
        {#snippet footer()}<span>{file.audioOnly ? text("Downloaded audio", "Скачанное аудио") : text("Downloaded video", "Скачанное видео")}</span>{/snippet}
      </RecordingCard>
    {/each}
  </div>
</section>

{#if deletion}
  <UiModalDialog title={deletion.title} layoutKey="purge-recordings" onclose={() => { if (!deleting) deletion = null; }}>
    <ErrorNotice message={deleteFailure} action={{ label: text("Retry", "Повторить"), run: () => purge(true) }} />
    <p>{deletion.recording && !deletion.targets.length ? text(`Permanently delete the downloaded file of “${deletion.recording}”? The recording stays in the library.`, `Навсегда удалить скачанный файл «${deletion.recording}»? Сама запись останется в библиотеке.`) : deletion.recording ? text(`Permanently remove “${deletion.recording}” and its saved materials from the library?`, `Навсегда удалить «${deletion.recording}» и её сохранённые материалы из библиотеки?`) : text(`Permanently delete everything in Trash? Recordings with their saved materials: ${deletion.targets.length}. Downloaded files: ${deletion.files.length}.`, `Навсегда удалить всё из корзины? Записей с их сохранёнными материалами: ${deletion.targets.length}. Скачанных файлов: ${deletion.files.length}.`)}</p>
    {#if deletion.targets.length}<p>{text("Downloaded files of these recordings and their copies in the library folder are deleted too. Your own files, which you opened from a folder, stay.", "Скачанные файлы этих записей и их копии в папке библиотеки тоже удалятся. Ваши собственные файлы, открытые из папки, останутся.")}</p>{/if}
    {#snippet actions()}
      <UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={deleting} onclick={() => deletion = null} />
      <UiButton size="medium" label={deleteLabel} text={deleteLabel} path={iconPaths.delete} tone="danger" disabled={deleting} onclick={() => purge()} />
    {/snippet}
  </UiModalDialog>
{/if}

<style>
  .trash-recordings { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: var(--app-space-2); align-items: start; }
  .empty { color: var(--karatala-color-muted); }
</style>

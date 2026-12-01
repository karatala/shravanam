<script lang="ts">
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import { trashedRecordings } from "./recording-trash";
  import { youtubeCover } from "./youtube-library";
  import type { Library } from "./data/model";
  let { library, query = "", russian, onrestore }: { library: Library; query?: string; russian: boolean; onrestore: (mediaId: string) => void | Promise<void> } = $props();
  let busy = $state(""), failure = $state(""), failedId = $state("");
  const text = (english: string, translation: string) => russian ? translation : english;
  const records = $derived(trashedRecordings(library).filter(record => query.trim().toLocaleLowerCase().split(/\s+/).every(word => record.value.title.toLocaleLowerCase().includes(word))));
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
      <article>
        <RecordingCover src={youtubeCover(library, record.id)} video={record.value.mediaType === "video"} />
        <UiButton label={text("Restore recording", "Восстановить запись")} path={iconPaths.undo} text={text("Restore", "Вернуть")} disabled={!!busy} onclick={() => restore(record.id)} />
        <h3>{record.value.title || text("Untitled recording", "Запись без названия")}</h3>
      </article>
    {/each}
  </div>
</section>

<style>
  .trash-recordings { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 8px; align-items: start; }
  article { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 8px; min-width: 0; padding: 8px; border-radius: 6px; background: var(--ui-subtle-surface); }
  article :global(.recording-cover) { width: 96px; }
  h3 { grid-column: 1 / -1; min-width: 0; margin: 0; font-size: 13px; overflow-wrap: anywhere; }
  .empty { color: var(--ui-text-muted); }
</style>

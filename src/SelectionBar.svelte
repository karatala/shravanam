<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import { cleanAuthor, commonAuthorSuggestions, maxAuthorLength } from "./authors";
  import { clearRecordingSelection, recordingSelection, recordingsAuthorRequest } from "./recording-selection";
  import type { Library } from "./data/model";

  let { russian, library, trash = false, bottomOffset = 0, onqueue, ontrash, onauthor, onrestore, onpurge }: {
    russian: boolean; library: Library | null | undefined; trash?: boolean; bottomOffset?: number;
    onqueue?: (mediaIds: string[]) => unknown; ontrash: (mediaIds: string[]) => Promise<unknown>; onauthor: (mediaIds: string[], author: string) => Promise<unknown>;
    onrestore: (mediaIds: string[]) => Promise<unknown>; onpurge: (mediaIds: string[]) => Promise<unknown>;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const ids = $derived($recordingSelection.ids);
  let confirm = $state<"trash" | "purge" | null>(null);
  let authorOpen = $state(false), authorDraft = $state("");
  let busy = $state(false), failure = $state("");
  const suggestions = $derived(authorOpen ? commonAuthorSuggestions(library, ids) : []);
  async function run(action: () => Promise<unknown>) {
    busy = true; failure = "";
    try { await action(); confirm = null; authorOpen = false; authorRequested = false; clearRecordingSelection(); }
    catch (error) { const message = error instanceof Error ? error.message : String(error); failure = message.includes(" / ") ? message.split(" / ")[russian ? 1 : 0] : text("Cannot change the selected recordings. Try again.", "Не удалось изменить выбранные записи. Повторите попытку."); }
    finally { busy = false; }
  }
  let handledAuthorRequest = 0, authorRequested = false;
  $effect(() => {
    const request = $recordingsAuthorRequest;
    if (!request || request.serial === handledAuthorRequest) return;
    handledAuthorRequest = request.serial;
    openAuthor();
    authorRequested = true;
  });
  /** Cancel of a dialog that a group action opened also ends the selection that the action made. */
  function closeAuthor() {
    authorOpen = false;
    if (authorRequested) clearRecordingSelection();
    authorRequested = false;
  }
  function openAuthor() {
    const authors = new Set(ids.map(id => library?.records.find(record => record.kind === "media" && record.id === id)).flatMap(record => record?.kind === "media" ? [record.value.author ?? ""] : []));
    authorDraft = authors.size === 1 ? [...authors][0] : "";
    failure = ""; authorOpen = true;
  }
</script>

{#if $recordingSelection.active}
  <div class="selection-bar" data-bottom-stack role="toolbar" aria-label={text("Selected recordings", "Выбранные записи")} style:--selection-offset={`${bottomOffset}px`}>
    <UiButton size="medium" label={text("Cancel selection", "Отменить выбор")} variant="icon" path={iconPaths.close} onclick={clearRecordingSelection} />
    <span class="count">{text(`Selected: ${ids.length}`, `Выбрано: ${ids.length}`)}</span>
    {#if trash}
      <UiButton size="medium" label={text("Restore selected", "Восстановить выбранные")} variant="icon" path={iconPaths.restore} disabled={busy} onclick={() => run(() => onrestore(ids))} />
      <UiButton size="medium" label={text("Delete selected permanently", "Удалить выбранные навсегда")} variant="icon" tone="danger" path={iconPaths.deleteForever} disabled={busy} onclick={() => confirm = "purge"} />
    {:else}
      {#if onqueue}<UiButton size="medium" label={text("Add selected to queue", "Выбранные в очередь")} variant="icon" path={iconPaths.playlist} disabled={busy} onclick={() => run(async () => { await onqueue?.(ids); })} />{/if}
      <UiButton size="medium" label={text("Set author", "Указать автора")} variant="icon" path={iconPaths.account} disabled={busy} onclick={openAuthor} />
      <UiButton size="medium" label={text("Move selected to Trash", "Выбранные в корзину")} variant="icon" tone="danger" path={iconPaths.delete} disabled={busy} onclick={() => confirm = "trash"} />
    {/if}
  </div>
{/if}

{#if confirm}
  <UiModalDialog title={confirm === "trash" ? text("Move to Trash", "В корзину") : text("Delete permanently", "Удалить навсегда")} layoutKey="selection-confirm" onclose={() => { if (!busy) confirm = null; }}>
    <ErrorNotice message={failure} />
    <p>{confirm === "trash" ? text(`Move ${ids.length} recordings to Trash? You can restore them from Trash.`, `Переместить записи в корзину (${ids.length})? Их можно восстановить из корзины.`) : text(`Permanently remove ${ids.length} recordings and their saved materials from the library? Audio and video files stay on the device.`, `Навсегда удалить записи (${ids.length}) и их материалы из библиотеки? Аудио- и видеофайлы остаются на устройстве.`)}</p>
    {#snippet actions()}
      <UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={() => confirm = null} />
      <UiButton size="medium" label={text("Confirm", "Подтвердить")} text={confirm === "trash" ? text("Move to Trash", "В корзину") : text("Delete", "Удалить")} tone="danger" path={iconPaths.delete} disabled={busy} onclick={() => run(() => confirm === "trash" ? ontrash(ids) : onpurge(ids))} />
    {/snippet}
  </UiModalDialog>
{/if}

{#if authorOpen}
  <UiModalDialog title={text("Set author", "Указать автора")} layoutKey="selection-author" onclose={() => { if (!busy) closeAuthor(); }}>
    <ErrorNotice message={failure} />
    <form class="author-form" onsubmit={event => { event.preventDefault(); void run(() => onauthor(ids, cleanAuthor(authorDraft))); }}>
      <UiTextInput type="text" bind:value={authorDraft} maxlength={maxAuthorLength} aria-label={text("Author", "Автор")} placeholder={text("Author name · empty to clear", "Имя автора · пусто, чтобы убрать")} />
      {#if suggestions.length}<div class="suggestions" role="group" aria-label={text("Suggested authors", "Предложенные авторы")}>{#each suggestions as name}<UiButton size="medium" label={text("Use", "Выбрать") + " · " + name} text={name} filled={false} onclick={() => authorDraft = name} />{/each}</div>{/if}
      <p class="hint">{text(`Applies to ${ids.length} recordings.`, `Для выбранных записей: ${ids.length}.`)}</p>
    </form>
    {#snippet actions()}
      <UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={closeAuthor} />
      <UiButton size="medium" label={text("Save author", "Сохранить автора")} text={text("Save", "Сохранить")} tone="primary" path={iconPaths.save} disabled={busy} onclick={() => run(() => onauthor(ids, cleanAuthor(authorDraft)))} />
    {/snippet}
  </UiModalDialog>
{/if}

<style>
  .selection-bar { position: fixed; z-index: 26; left: 50%; transform: translateX(-50%); bottom: calc(var(--selection-offset) + max(8px, var(--app-safe-bottom)) + 6px); display: flex; align-items: center; gap: var(--app-space-1); max-width: calc(100% - 16px); padding: var(--app-space-1) var(--app-space-2); border-radius: 999px; background: var(--karatala-color-background); box-shadow: 0 2px 12px var(--app-shadow-strong); outline: 1px solid color-mix(in srgb, var(--karatala-color-focus) 40%, transparent); }
  .count { padding-inline: var(--app-space-1) var(--app-space-2); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .author-form { display: grid; gap: var(--app-space-2); }
  .suggestions { display: flex; flex-wrap: wrap; gap: var(--app-space-1); }
  .suggestions :global(.ui-button) { max-width: 100%; height: auto; min-height: 26px; white-space: normal; text-align: start; }
  .hint { margin: 0; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
</style>

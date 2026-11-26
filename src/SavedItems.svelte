<script lang="ts">
  import RecordingCover from "./RecordingCover.svelte";
  import { iconPaths } from "./icon-paths";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import UiTextArea from "@karatala/ui-rachana/UiTextArea.svelte";
  import { recordingShare } from "./recording-share";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import Icon from "./Icon.svelte";
  import SegmentedFilter from "./SegmentedFilter.svelte";
  import type { Library } from "./data/model";
  import { formatTime } from "./playback";
  import { savedItemGroups, savedKinds, type SavedKind } from "./saved-items";

  let { library, currentMediaId, onopen, onread, russian }: { library: Library; currentMediaId: string | null; onopen: (mediaId: string, time?: number) => void | Promise<void>; onread?: (mediaId: string, recordId?: string) => void | Promise<void>; russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let shareDraft = $state<{ title: string; text: string } | null>(null);
  let query = $state("");
  let selected = $state<SavedKind[]>([...savedKinds]);
  let expanded = $state<string[]>([]);
  let busy = $state("");
  let failure = $state("");
  const labels = $derived({ bookmark: text("Bookmarks", "Закладки"), note: text("Notes", "Заметки"), description: text("Descriptions", "Описания"), subtitle: text("Subtitles", "Субтитры"), comment: text("Comments", "Комментарии"), chapter: text("Chapters", "Главы") });
  const icons = { bookmark: "bookmark", note: "note", description: "description", subtitle: "subtitles", comment: "comment", chapter: "chapter" } as const;
  const groups = $derived(savedItemGroups(library, selected, query));
  const itemCount = $derived(groups.reduce((total, group) => total + group.items.length, 0));

  async function action(id: string, operation: () => void | Promise<void>) {
    if (busy) return;
    busy = id; failure = "";
    try { await operation(); }
    catch (error) { failure = error instanceof Error && error.message.includes(" / ") ? error.message.split(" / ")[russian ? 1 : 0] : text("Cannot open this recording. Open its file or link in the player, then try again.", "Не удалось открыть запись. Откройте её файл или ссылку в плеере и повторите попытку."); }
    finally { busy = ""; }
  }
  async function share(mediaId: string) {
    const data = recordingShare(library, mediaId);
    if (navigator.share) {
      try { await navigator.share(data); return; }
      catch (error) { if (error instanceof Error && error.name === "AbortError") return; }
    }
    shareDraft = data;
  }
  async function copyShare() {
    try { await navigator.clipboard.writeText(shareDraft!.text); shareDraft = null; }
    catch { failure = text("Cannot copy. Select the text and copy it manually.", "Не удалось скопировать. Выделите текст и скопируйте вручную."); }
  }
  const read = (mediaId: string, recordId?: string) => onread ? onread(mediaId, recordId) : onopen(mediaId);
</script>

<section data-ui-owner="SavedItems" class="saved-items" aria-label={text("Saved materials", "Сохранённые материалы")}>
  <div class="saved-toolbar">
    <label class="search"><Icon name="search" size={18} /><UiTextInput type="search" bind:value={query} placeholder={text("Find saved materials", "Найти в сохранённом")} aria-label={text("Find saved materials", "Найти в сохранённом")} /></label>
    <SegmentedFilter label={text("Material types", "Виды материалов")} value={selected} options={savedKinds.map(kind => ({ value: kind, label: labels[kind], icon: icons[kind] }))} allLabel={text("All", "Все")} iconOnly onchange={value => { selected = value; }} />
    <span class="count">{groups.length} {text("recordings", "записей")} · {itemCount}</span>
  </div>
  {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
  {#if !groups.length}
    <p class="empty">{query || selected.length !== savedKinds.length ? text("No matching materials", "Подходящих материалов нет") : text("Saved bookmarks, notes and texts will appear here", "Здесь будут сохранённые закладки, заметки и тексты")}</p>
  {:else}
    <div class="saved-groups">
      {#each groups as group (group.mediaId)}
        <article class:current={group.mediaId === currentMediaId}>
          <div class="group-heading">
            <div class="card-cover"><RecordingCover src={group.cover} video={group.video} /></div>
            <h3 class="recording-name">{group.title || text("Untitled recording", "Запись без названия")}</h3>
            <div class="card-actions"><UiButton label={(text("Play recording", "Слушать запись"))} type="button" class="icon-button" title={text("Play recording", "Слушать запись")} disabled={!!busy} onclick={() => action(group.mediaId, () => onopen(group.mediaId))} variant="icon" path={iconPaths["play"]} />
            <UiButton label={text("Edit recording", "Редактировать запись")} variant="icon" path={iconPaths.edit} disabled={!!busy} onclick={() => action(group.mediaId, () => read(group.mediaId))} />
            <UiButton label={text("Share texts and links", "Поделиться текстами и ссылками")} variant="icon" path={iconPaths.share} disabled={!!busy} onclick={() => action(group.mediaId, () => share(group.mediaId))} /></div>
          </div>
          {#if group.listenedSeconds >= 60}<div class="listened">{text("Listened about", "Прослушано около")} {Math.max(1, Math.round(group.listenedSeconds / 60))} {text("min", "мин")}</div>{/if}
          <div class="material-list">
            {#each expanded.includes(group.mediaId) ? group.items : group.items.slice(0, 2) as item (item.id)}
              <div class="material-row">
                <Icon name={icons[item.kind]} size={17} />
                {#if item.time !== undefined}<span class="position">{formatTime(item.time)}</span>{/if}
                <div class="material-copy">{#if item.language}<span class="kind">{item.language}</span>{/if}<span class="preview">{item.preview || text("Untitled", "Без названия")}</span></div>
              </div>
            {/each}
          </div>
          {#if group.items.length > 2}<UiButton label={String(expanded.includes(group.mediaId) ? text("Show less", "Свернуть") : text(`Show all · ${group.items.length}`, `Показать все · ${group.items.length}`))} type="button" class="more" onclick={() => { expanded = expanded.includes(group.mediaId) ? expanded.filter(id => id !== group.mediaId) : [...expanded, group.mediaId]; }} text={String(expanded.includes(group.mediaId) ? text("Show less", "Свернуть") : text(`Show all · ${group.items.length}`, `Показать все · ${group.items.length}`))} />{/if}
        </article>
      {/each}
    </div>
  {/if}
</section>
{#if shareDraft}<ModalDialog title={text("Share texts and links", "Поделиться текстами и ссылками")} layoutKey="share-recording" onclose={() => shareDraft = null}><UiTextArea aria-label={text("Texts and links", "Тексты и ссылки")} value={shareDraft.text} readonly rows={16} />{#snippet actions()}<UiButton label={text("Copy", "Копировать")} text={text("Copy", "Копировать")} path={iconPaths.copy} onclick={copyShare} />{/snippet}</ModalDialog>{/if}

<style>
  .saved-items { display: grid; gap: 8px; }
  .saved-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .search { display: flex; align-items: center; gap: 5px; flex: 1; min-width: 160px; max-width: 360px; color: var(--ui-text-muted); }
  .count, .listened { font-size: 10px; color: var(--ui-text-muted); }
  .saved-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr)); gap: 8px; align-items: start; }
  article { min-width: 0; padding: 8px; border-radius: 6px; background: var(--ui-subtle-surface); }
  article.current { background: var(--ui-subtle-surface); }

  .group-heading { display: grid; grid-template-columns: 72px minmax(0, 1fr); align-items: start; gap: 4px 8px; }
  .card-cover { grid-row: 1 / 3; }
  .card-actions { display: flex; gap: 4px; grid-column: 2; }
  .recording-name { flex: 1; min-width: 0; margin: 0; overflow-wrap: anywhere; font-size: 13px; font-weight: 600; text-align: left; }
  .listened { margin-top: 5px; }
  .material-list { display: grid; gap: 6px; margin-top: 8px; }
  .material-row { display: flex; align-items: start; gap: 5px; min-width: 0; color: var(--ui-text-muted); }
  .material-copy { display: flex; flex: 1; align-items: start; gap: 5px; min-width: 0; text-align: left; }
  .kind { color: var(--ui-text-muted); font-size: 10px; }
  .preview { overflow-wrap: anywhere; font-size: 11px; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  :global([data-ui-owner="SavedItems"]) :global(.more) { margin-top: 4px; }
  .empty { padding: 16px 4px; color: var(--ui-text-muted); }
  .failure { color: #efbd86; margin: 0; }
  @media (max-width: 540px) {
    .saved-items { gap: 5px; }
    .saved-toolbar { gap: 4px; }
    .search { flex: 1 1 90px; min-width: 70px; max-width: none; }
    .count { flex-basis: 100%; text-align: right; }
    article { padding: 6px; }
    .group-heading { gap: 3px 6px; }
    .material-list { gap: 4px; margin-top: 5px; }
    .preview { -webkit-line-clamp: 1; line-clamp: 1; }
  }
</style>

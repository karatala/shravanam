<script lang="ts">
  import { iconPaths } from "./icon-paths";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import Icon from "./Icon.svelte";
  import SegmentedFilter from "./SegmentedFilter.svelte";
  import type { Library } from "./data/model";
  import { formatTime } from "./playback";
  import { savedItemGroups, savedKinds, type SavedKind } from "./saved-items";

  let { library, currentMediaId, onopen, onread, russian }: { library: Library; currentMediaId: string | null; onopen: (mediaId: string, time?: number) => void | Promise<void>; onread?: (mediaId: string, recordId?: string) => void | Promise<void>; russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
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
            {#if group.cover}<img class="cover" src={group.cover} alt="" loading="lazy" />{/if}
            <UiButton label={group.title || text("Untitled recording", "Запись без названия")} type="button" class="recording-title" disabled={!!busy} onclick={() => action(group.mediaId, () => read(group.mediaId))}><span class="recording-name">{group.title || text("Untitled recording", "Запись без названия")}</span></UiButton>
            <UiButton label={(text("Play recording", "Слушать запись"))} type="button" class="icon-button" title={text("Play recording", "Слушать запись")} disabled={!!busy} onclick={() => action(group.mediaId, () => onopen(group.mediaId))} variant="icon" path={iconPaths["play"]} />
          </div>
          {#if group.listenedSeconds >= 60}<div class="listened">{text("Listened about", "Прослушано около")} {Math.max(1, Math.round(group.listenedSeconds / 60))} {text("min", "мин")}</div>{/if}
          <div class="material-list">
            {#each expanded.includes(group.mediaId) ? group.items : group.items.slice(0, 5) as item (item.id)}
              <div class="material-row">
                <Icon name={icons[item.kind]} size={17} />
                {#if item.time !== undefined}<UiButton label={(text("Play from this position", "Слушать с этого места"))} type="button" class="position" disabled={!!busy} title={text("Play from this position", "Слушать с этого места")} onclick={() => action(item.id, () => onopen(group.mediaId, item.time))} text={String(formatTime(item.time))} />{/if}
                <UiButton label={`${labels[item.kind]}${item.language ? ` · ${item.language}` : ""}: ${item.preview || text("Untitled", "Без названия")}`} type="button" class="material-text" disabled={!!busy} onclick={() => action(item.id, () => read(group.mediaId, item.id))}><span class="material-copy">{#if item.language}<span class="kind">{item.language}</span>{/if}<span class="preview">{item.preview || text("Untitled", "Без названия")}</span></span></UiButton>
              </div>
            {/each}
          </div>
          {#if group.items.length > 5}<UiButton label={String(expanded.includes(group.mediaId) ? text("Show less", "Свернуть") : text(`Show all · ${group.items.length}`, `Показать все · ${group.items.length}`))} type="button" class="more" onclick={() => { expanded = expanded.includes(group.mediaId) ? expanded.filter(id => id !== group.mediaId) : [...expanded, group.mediaId]; }} text={String(expanded.includes(group.mediaId) ? text("Show less", "Свернуть") : text(`Show all · ${group.items.length}`, `Показать все · ${group.items.length}`))} />{/if}
        </article>
      {/each}
    </div>
  {/if}
</section>

<style>
  .saved-items { display: grid; gap: 8px; }
  .saved-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .search { display: flex; align-items: center; gap: 5px; flex: 1; min-width: 160px; max-width: 360px; color: var(--ui-text-muted); }
  .count, .listened { font-size: 10px; color: var(--ui-text-muted); }
  .saved-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: 8px; align-items: start; }
  article { min-width: 0; padding: 8px; border-radius: 6px; background: var(--ui-subtle-surface); }
  article.current { background: var(--ui-selected-surface); }

  .group-heading { display: flex; align-items: start; gap: 4px; }
  .cover { width: 56px; height: 36px; object-fit: cover; border-radius: 3px; flex: 0 0 auto; }
  :global([data-ui-owner="SavedItems"]) :global(.recording-title) { flex: 1; min-width: 0; }
  .recording-name { min-width: 0; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; text-align: left; }
  .listened { padding: 0 4px 4px; }
  .material-list { display: grid; gap: 2px; margin-top: 3px; }
  .material-row { display: flex; align-items: center; gap: 5px; min-width: 0; color: var(--ui-secondary); }
  :global([data-ui-owner="SavedItems"]) :global(.position) { flex: 0 0 auto; }
  :global([data-ui-owner="SavedItems"]) :global(.material-text) { min-width: 0; flex: 1; }
  .material-copy { display: flex; align-items: center; gap: 5px; width: 100%; min-width: 0; text-align: left; }
  .kind { color: var(--ui-text-muted); font-size: 10px; }
  .preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
  :global([data-ui-owner="SavedItems"]) :global(.more) { margin-top: 4px; }
  .empty { padding: 16px 4px; color: var(--ui-text-muted); }
  .failure { color: #efbd86; margin: 0; }
</style>

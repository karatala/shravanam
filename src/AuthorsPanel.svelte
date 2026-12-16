<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import Icon from "./Icon.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import { iconPaths } from "./icon-paths";
  import { authorGroups } from "./authors";
  import { formatTime, type PlaybackState } from "./playback";
  import { playbackCardAction } from "./playback-target";
  import { recordingCardData, recordingCards, type LibraryView } from "./recording-card";
  import { sortLibraryItems, type LibrarySort } from "./library-sort";
  import { selectRecordings } from "./recording-selection";
  import type { Library } from "./data/model";

  let { library, russian, query = "", sort = "default", cardView = "compact", playback, onopen, onqueue, onread, onedit, onshare }: {
    library: Library | null | undefined; russian: boolean; query?: string; sort?: LibrarySort; cardView?: LibraryView; playback?: PlaybackState;
    onopen: (mediaId: string) => unknown; onqueue?: (mediaIds: string[], afterCurrent: boolean) => unknown;
    onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let openAuthor = $state<string | null>(null);
  const cards = $derived(recordingCards(library));
  const words = $derived(query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean));
  const matches = (value: string) => words.every(word => value.toLocaleLowerCase().includes(word));
  const groups = $derived(sortLibraryItems(authorGroups(library).filter(group => !words.length || matches(group.author) || group.mediaIds.some(id => matches(cards.get(id)?.title ?? ""))), sort, group => group.author || "￿", russian,
    group => ({ tracks: group.mediaIds.length, listened: group.mediaIds.reduce((total, id) => total + (cards.get(id)?.listenedSeconds ?? 0), 0) })));
  const shown = $derived(openAuthor === null ? undefined : authorGroups(library).find(group => group.author.toLocaleLowerCase() === openAuthor));
  const recordings = $derived(shown ? sortLibraryItems(shown.mediaIds.map(id => recordingCardData(cards, library, { mediaId: id })).filter(card => !words.length || matches(card.title)), sort === "tracks" ? "default" : sort, card => card.title, russian, card => ({ listened: card.listenedSeconds })) : []);
  const authorName = (author: string) => author || text("Without author", "Без автора");
  const summary = (count: number, duration: number) => `${count} ${text(count === 1 ? "recording" : "recordings", russianCount(count))}${duration > 0 ? " · " + formatTime(duration) : ""}`;
  function russianCount(count: number) { const tail = count % 100, last = count % 10; return tail >= 11 && tail <= 14 ? "записей" : last === 1 ? "запись" : last >= 2 && last <= 4 ? "записи" : "записей"; }
</script>

<section class="authors" aria-label={text("Authors", "Авторы")}>
  {#if shown}
    <header class="author-heading">
      <UiButton label={text("All authors", "Все авторы")} variant="icon" path={iconPaths.back} onclick={() => openAuthor = null} />
      <div class="author-title"><h2>{authorName(shown.author)}</h2><small>{summary(shown.mediaIds.length, shown.duration)}</small></div>
      {#if onqueue}<UiButton label={text("Add all to queue", "Все в очередь")} variant="icon" path={iconPaths.playlist} onclick={() => onqueue?.(shown.mediaIds, false)} />{/if}
      <UiButton label={text("Select all", "Выбрать все")} variant="icon" path={iconPaths.select} onclick={() => selectRecordings(shown.mediaIds)} />
    </header>
    <div class="recordings">
      {#each recordings as data (data.mediaId)}
        {@const operation = playbackCardAction(playback, { mediaId: data.mediaId }, library)}
        <RecordingCard {data} view={cardView} {russian} {query} {onread}
          primary={{ label: operation === "pause" ? text("Pause recording", "Приостановить запись") : text("Play recording", "Слушать запись"), path: operation === "pause" ? iconPaths.pause : iconPaths.play, run: () => onopen(data.mediaId!) }}
          edit={onedit ? { label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, run: () => onedit?.(data.mediaId!) } : undefined}
          share={onshare ? { label: text("Share texts and links", "Поделиться текстами и ссылками"), path: iconPaths.share, run: () => onshare?.(data.mediaId!) } : undefined}
          onqueue={onqueue ? afterCurrent => onqueue?.([data.mediaId!], afterCurrent) : undefined} />
      {/each}
    </div>
  {:else}
    {#if !groups.length}<p class="empty">{words.length ? text("No matching authors", "Подходящих авторов нет") : text("The library is empty", "Библиотека пуста")}</p>{/if}
    {#if groups.length === 1 && !groups[0].author}<p class="hint">{text("Set authors in the Editor, or hold a card to select several recordings and set one author for all.", "Укажите авторов в редакторе или удерживайте карточку, чтобы выбрать несколько записей и задать им автора сразу.")}</p>{/if}
    <ul class="author-list">
      {#each groups as group (group.author.toLocaleLowerCase())}
        <li><button type="button" class="author-row" class:unknown={!group.author} onclick={() => openAuthor = group.author.toLocaleLowerCase()}>
          <span class="avatar"><Icon name="account" size={20} /></span>
          <span class="author-copy"><span class="name">{authorName(group.author)}</span><small>{summary(group.mediaIds.length, group.duration)}</small></span>
        </button></li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .authors { display: grid; gap: 6px; min-width: 0; }
  .author-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
  .author-row { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 44px; padding: 6px 8px; border: 0; border-radius: 6px; background: var(--ui-subtle-surface); color: inherit; font: inherit; text-align: start; cursor: pointer; }
  .author-row:hover { background: color-mix(in srgb, var(--ui-accent) 10%, var(--ui-subtle-surface)); }
  .author-row.unknown .name { color: var(--ui-text-muted); font-style: italic; }
  .avatar { display: grid; place-items: center; flex: 0 0 32px; height: 32px; border-radius: 50%; color: var(--ui-accent); background: color-mix(in srgb, var(--ui-accent) 14%, transparent); }
  .author-copy { display: grid; gap: 2px; min-width: 0; }
  .name { font-weight: 600; overflow-wrap: anywhere; }
  small { font-size: 11px; color: var(--ui-text-muted); font-variant-numeric: tabular-nums; }
  .author-heading { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .author-title { flex: 1; display: grid; gap: 2px; min-width: 0; }
  h2 { margin: 0; font-size: 15px; overflow-wrap: anywhere; }
  .recordings { display: grid; gap: 6px; }
  .empty, .hint { margin: 8px 0; color: var(--ui-text-muted); }
</style>

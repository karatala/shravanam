<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import Icon from "./Icon.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import { groupCovers, memberView, openGroupList } from "./group-covers";
  import { iconPaths } from "./icon-paths";
  import { authorGroups } from "./authors";
  import { formatTime, type PlaybackState } from "./playback";
  import { playbackCardAction } from "./playback-target";
  import { recordingCardData, recordingCards, recordingListened, type LibraryView } from "./recording-card";
  import { sortLibraryItems, type LibrarySort } from "./library-sort";
  import { requestRecordingsAuthor, selectRecordings } from "./recording-selection";
  import CollectionStack from "./CollectionStack.svelte";
  import { libraryPlaylistIndex } from "./library-playlists";
  import type { RecordingCardData } from "./recording-card";
  import type { Library } from "./data/model";
  import { expand } from "./expand-motion";

  let { library, russian, query = "", sort = "default", cardView = "compact", playback, onopen, onqueue, onread, onedit, onshare }: {
    library: Library | null | undefined; russian: boolean; query?: string; sort?: LibrarySort; cardView?: LibraryView; playback?: PlaybackState;
    onopen: (mediaId: string) => unknown; onqueue?: (mediaIds: string[], afterCurrent: boolean) => unknown;
    onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let openAuthor = $state<string | null>(null);
  /** Returns to the list of authors; false when the list is already shown. */
  export function closeAuthor(): boolean { if (!shown) return false; openAuthor = null; return true; }
  const cards = $derived(recordingCards(library));
  const words = $derived(query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean));
  const matches = (value: string) => words.every(word => value.toLocaleLowerCase().includes(word));
  const groups = $derived(sortLibraryItems(authorGroups(library).filter(group => !words.length || matches(group.author) || group.mediaIds.some(id => matches(cards.get(id)?.title ?? ""))), sort, group => group.author || "￿", russian,
    group => ({ tracks: group.mediaIds.length, listened: group.mediaIds.reduce((total, id) => total + (cards.get(id)?.listenedSeconds ?? 0), 0) })));
  const shown = $derived(openAuthor === null ? undefined : authorGroups(library).find(group => group.author.toLocaleLowerCase() === openAuthor));
  const recordings = $derived(shown ? sortLibraryItems(shown.mediaIds.map(id => recordingCardData(cards, library, { mediaId: id })).filter(card => !words.length || matches(card.title)), sort === "tracks" ? "default" : sort, card => card.title, russian, card => ({ listened: card.listenedSeconds })) : []);
  const memberships = $derived(library ? libraryPlaylistIndex(library).memberships : new Map<string, { id: string; title: string; mediaIds: string[]; last?: { mediaId: string } }[]>());
  type AuthorItem = { kind: "card"; data: RecordingCardData } | { kind: "group"; key: string; playlist: { id: string; title: string; last?: { mediaId: string } }; cards: RecordingCardData[] };
  /** Recordings of one shared playlist collapse into one group card. A playlist with only one recording of this author stays a normal card. */
  const items = $derived.by(() => {
    const playlistOf = (card: RecordingCardData) => memberships.get(card.mediaId!)?.[0];
    const counts = new Map<string, number>();
    for (const card of recordings) { const playlist = playlistOf(card); if (playlist) counts.set(playlist.id, (counts.get(playlist.id) ?? 0) + 1); }
    const groups = new Map<string, Extract<AuthorItem, { kind: "group" }>>();
    const result: AuthorItem[] = [];
    for (const card of recordings) {
      const playlist = playlistOf(card);
      if (!playlist || (counts.get(playlist.id) ?? 0) < 2) { result.push({ kind: "card", data: card }); continue; }
      let group = groups.get(playlist.id);
      if (!group) { group = { kind: "group", key: `${shown?.author.toLocaleLowerCase() ?? ""}\u0000${playlist.id}`, playlist, cards: [] }; groups.set(playlist.id, group); result.push(group); }
      group.cards.push(card);
    }
    // Group members follow the playlist order.
    for (const group of groups.values()) {
      const order = new Map(memberships.get(group.cards[0].mediaId!)?.[0]?.mediaIds.map((mediaId, idx) => [mediaId, idx]) ?? []);
      group.cards.sort((first, second) => (order.get(first.mediaId!) ?? 0) - (order.get(second.mediaId!) ?? 0));
    }
    return result;
  });
  /** Open groups stay open while the app runs; groups start collapsed. */
  let openGroups = $state<string[]>([]);
  const toggleGroup = (key: string) => openGroups = openGroups.includes(key) ? openGroups.filter(entry => entry !== key) : [...openGroups, key];
  const authorName = (author: string) => author || text("Without author", "Без автора");
  const summary = (count: number, duration: number) => `${count} ${text(count === 1 ? "recording" : "recordings", russianCount(count))}${duration > 0 ? " · " + formatTime(duration) : ""}`;
  /** Up to two first letters of the author name words, for the avatar. */
  const initials = (author: string) => author.split(/\s+/).filter(Boolean).slice(0, 2).map(word => [...word][0]).join("").toLocaleUpperCase();
  function russianCount(count: number) { const tail = count % 100, last = count % 10; return tail >= 11 && tail <= 14 ? "записей" : last === 1 ? "запись" : last >= 2 && last <= 4 ? "записи" : "записей"; }
</script>

{#snippet recordingCard(data: RecordingCardData, member = false)}
  {@const operation = playbackCardAction(playback, { mediaId: data.mediaId }, library)}
  <RecordingCard {data} view={member ? memberView(cardView, $groupCovers) : cardView} {russian} {query} {onread}
    primary={{ label: operation === "pause" ? text("Pause recording", "Приостановить запись") : text("Play recording", "Слушать запись"), path: operation === "pause" ? iconPaths.pause : iconPaths.play, run: () => onopen(data.mediaId!) }}
    edit={onedit ? { label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, run: () => onedit?.(data.mediaId!) } : undefined}
    share={onshare ? { label: text("Share texts and links", "Поделиться текстами и ссылками"), path: iconPaths.share, run: () => onshare?.(data.mediaId!) } : undefined}
    onqueue={onqueue ? afterCurrent => onqueue?.([data.mediaId!], afterCurrent) : undefined} />
{/snippet}

<section class="authors" aria-label={text("Authors", "Авторы")}>
  {#if shown}
    <header class="author-heading">
      <UiButton size="medium" label={text("All authors", "Все авторы")} variant="icon" path={iconPaths.back} onclick={() => openAuthor = null} />
      <div class="author-title"><h2>{authorName(shown.author)}</h2><small>{summary(shown.mediaIds.length, shown.duration)}</small></div>
      {#if onqueue}<UiButton size="medium" label={text("Add all to queue", "Все в очередь")} variant="icon" path={iconPaths.playlist} onclick={() => onqueue?.(shown.mediaIds, false)} />{/if}
      <UiButton size="medium" label={text("Select all", "Выбрать все")} variant="icon" path={iconPaths.select} onclick={() => selectRecordings(shown.mediaIds)} />
    </header>
    <div class="recordings">
      {#each items as item (item.kind === "card" ? item.data.mediaId : item.key)}
        {#if item.kind === "card"}
          {@render recordingCard(item.data)}
        {:else}
          {@const open = openGroups.includes(item.key)}
          {@const ids = item.cards.map(card => card.mediaId!)}
          {@const target = item.cards.find(card => card.mediaId === item.playlist.last?.mediaId) ?? item.cards[0]}
          {@const operation = playbackCardAction(playback, { mediaId: target.mediaId }, library)}
          {@const toggleLabel = open ? text("Collapse recordings", "Свернуть записи") : text("Show recordings", "Показать записи")}
          <div class="group" class:open>
          <CollectionStack count={item.cards.length} {open} ontoggle={() => toggleGroup(item.key)} countLabel={`${toggleLabel} · ${summary(item.cards.length, 0)}`}>
            <RecordingCard data={{ title: item.playlist.title, cover: target.cover, video: target.video, listenedSeconds: item.cards.reduce((total, card) => total + card.listenedSeconds, 0), duration: item.cards.reduce((total, card) => total + (card.duration ?? 0), 0) || undefined, listenedMark: item.cards.every(card => recordingListened(card, card.duration)), resources: [] }}
              view={cardView} {russian} trashable={false}
              primary={{ label: operation === "pause" ? text("Pause", "Пауза") : text("Play recording", "Слушать запись"), path: operation === "pause" ? iconPaths.pause : iconPaths.play, run: () => onopen(target.mediaId!) }}
              menuActions={[{ label: toggleLabel, path: open ? iconPaths.arrowUp : iconPaths.arrowDown, run: () => toggleGroup(item.key) },
                { label: text("Set author for all", "Указать автора для всех"), path: iconPaths.account, run: () => requestRecordingsAuthor(ids) }]}
              onqueue={onqueue ? afterCurrent => onqueue?.(ids, afterCurrent) : undefined} />
          </CollectionStack>
          {#if open}<div class="group-items" use:openGroupList transition:expand>{#each item.cards as data (data.mediaId)}{@render recordingCard(data, true)}{/each}</div>{/if}
          </div>
        {/if}
      {/each}
    </div>
  {:else}
    {#if !groups.length}<p class="empty">{words.length ? text("No matching authors", "Подходящих авторов нет") : text("The library is empty", "Библиотека пуста")}</p>{/if}
    {#if groups.length === 1 && !groups[0].author}<p class="hint">{text("Set authors in the Editor, or hold a card to select several recordings and set one author for all.", "Укажите авторов в редакторе или удерживайте карточку, чтобы выбрать несколько записей и задать им автора сразу.")}</p>{/if}
    <ul class="author-list">
      {#each groups as group (group.author.toLocaleLowerCase())}
        <li><UiButton variant="row" class={group.author ? "author-row" : "author-row unknown"} onclick={() => openAuthor = group.author.toLocaleLowerCase()}>
          <span class="avatar">{#if group.author}{initials(group.author)}{:else}<Icon name="account" size={20} />{/if}</span>
          <span class="author-copy"><span class="name">{authorName(group.author)}</span>{#if group.duration > 0}<small>{formatTime(group.duration)}</small>{/if}</span>
          <span class="author-count" role="img" aria-label={summary(group.mediaIds.length, 0)}>{group.mediaIds.length}</span>
        </UiButton></li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .authors { display: grid; gap: var(--app-space-2); min-width: 0; }
  .author-list { display: grid; gap: var(--app-space-1); margin: 0; padding: 0; list-style: none; }
  .author-list :global(.author-row) { gap: var(--app-space-2); width: 100%; min-height: 54px; padding: var(--app-space-2) var(--app-space-2); border-radius: var(--app-radius-panel); background: var(--karatala-color-surface); text-align: start; }
  .author-list :global(.author-row:hover:where([data-ui-hover="true"] *)) { background: color-mix(in srgb, var(--karatala-color-focus) 10%, var(--karatala-color-surface)); }
  :global(.author-row.unknown) .name { color: var(--karatala-color-muted); font-style: italic; }
  .avatar { display: grid; place-items: center; flex: 0 0 38px; height: 38px; border-radius: 50%; color: var(--karatala-color-background); background: var(--karatala-color-focus); font-size: var(--ui-font-normal); font-weight: 600; }
  :global(.unknown) .avatar { color: var(--karatala-color-focus); background: color-mix(in srgb, var(--karatala-color-focus) 14%, transparent); }
  .author-copy { flex: 1; display: grid; gap: var(--app-space-half); min-width: 0; }
  .author-count { flex: none; display: grid; place-items: center; min-width: 28px; height: 22px; padding: 0 var(--app-space-2); box-sizing: border-box; border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-focus) 24%, transparent); font-size: var(--ui-font-normal); font-weight: 600; font-variant-numeric: tabular-nums; }
  .name { font-weight: 600; overflow-wrap: anywhere; }
  small { font-size: var(--ui-font-small); color: var(--karatala-color-muted); font-variant-numeric: tabular-nums; }
  .author-heading { display: flex; align-items: center; gap: var(--app-space-2); min-width: 0; }
  .author-title { flex: 1; display: grid; gap: var(--app-space-half); min-width: 0; }
  h2 { margin: 0; font-size: var(--ui-font-heading); overflow-wrap: anywhere; }
  .recordings { display: grid; gap: var(--app-space-2); }
  .group { min-width: 0; }
  /* An open group keeps its card and its recordings on one darker panel. */
  .group.open { padding: var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-focus) 30%, var(--karatala-color-background)); }
  .group-items { display: grid; gap: var(--app-space-2); margin-block-start: var(--app-space-2); }
  .empty, .hint { margin: var(--app-space-2) 0; color: var(--karatala-color-muted); }
</style>

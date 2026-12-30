<script lang="ts">
  import { tick } from "svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiFilterSegments from "@karatala/ui/UiFilterSegments.svelte";
  import { iconPaths } from "./icon-paths";
  import SearchResults from "./SearchResults.svelte";
  import type { Library } from "./data/model";
  import { searchLibrary, searchKinds, recordingSearchKinds, type SearchKind, type SearchResult } from "./search-results";
  import { searchKindColors, searchKindIcons, searchKindLabel } from "./search-kinds";
  /**
   * Search over the whole library (the Search page) or over one recording (mediaId, the search button of the recording details); owner request of 2026-12-28.
   * The field, a filter of kinds, then the results grouped by kind. The Library field stays a filter of its own list.
   * The filter is the shared filter of the Player marker list (owner request of 2026-12-29): the same size, colored icons of the marker kinds, the normal color for the other kinds, the same choice rules and "all" shown in the same way (no chosen kind). A row that does not fit scrolls sideways.
   */
  let { library, mediaId, active = true, russian, onopen }: { library: Library | null; mediaId?: string; active?: boolean; russian: boolean; onopen: (result: SearchResult) => unknown } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const kinds = $derived(mediaId ? recordingSearchKinds : searchKinds);
  let query = $state(""), selected = $state<SearchKind[]>([]), input = $state<HTMLInputElement>();
  const shownKinds = $derived(selected.length ? selected : kinds);
  const results = $derived(library ? searchLibrary(library, query, shownKinds, mediaId) : []);
  // The field takes the cursor when the page or popup opens, so the person can type at once.
  $effect(() => { if (active) void tick().then(() => input?.focus({ preventScroll: true })); });
</script>

<div class="search-panel" class:in-recording={!!mediaId} data-ui-owner="SearchPanel">
  <div class="search-head">
    <UiTextInput bind:input type="search" aria-label={mediaId ? text("Search in this recording", "Поиск в этой записи") : text("Search the library", "Поиск по библиотеке")} placeholder={mediaId ? text("Search in this recording", "Поиск в этой записи") : text("Titles, authors, texts, notes…", "Названия, авторы, тексты, заметки…")} bind:value={query} />
    <div class="search-filter"><UiFilterSegments label={text("Kinds", "Виды")} value={selected} options={kinds.map(kind => ({ value: kind, label: searchKindLabel(kind, russian), path: iconPaths[searchKindIcons[kind]], ...(searchKindColors[kind] ? { color: searchKindColors[kind] } : {}) }))} onchange={value => { selected = value.length === kinds.length ? [] : value; }} /></div>
  </div>
  {#if query.trim() && !results.length}<p class="empty">{text("Nothing found. Check the words or choose more kinds.", "Ничего не найдено. Проверьте слова или выберите больше видов.")}</p>
  {:else if !query.trim()}<p class="empty">{mediaId ? text("Type words to find them in the chapters, bookmarks, notes, texts and comments of this recording.", "Введите слова, чтобы найти их в главах, закладках, заметках, текстах и комментариях этой записи.") : text("Type words to find recordings, authors, playlists and words in texts, notes and comments.", "Введите слова, чтобы найти записи, авторов, плейлисты и слова в текстах, заметках и комментариях.")}</p>
  {:else}<SearchResults {results} {query} titles={!mediaId} {russian} {onopen} />{/if}
</div>

<style>
  .search-panel { display: grid; gap: var(--app-space-2); align-content: start; }
  .search-head { position: sticky; top: var(--search-sticky-top, 0px); z-index: 3; display: grid; gap: var(--app-space-1); padding-block: var(--app-space-1); background: var(--karatala-color-background); }
  .in-recording .search-head { position: static; }
  /* The same sideways scroll as the marker filter; 2 px inside at the top leave room for the focus ring. */
  .search-filter { display: flex; justify-content: center; min-width: 0; overflow-x: auto; padding-top: 2px; margin-top: -2px; }
  .empty { margin: 0; padding: var(--app-space-2) var(--app-space-1); color: var(--karatala-color-muted); }
</style>

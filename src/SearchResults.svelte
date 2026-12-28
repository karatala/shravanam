<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import Icon from "./Icon.svelte";
  import { formatTime } from "./playback";
  import { highlightedExcerpt } from "./saved-items";
  import { groupedResults, type SearchKind, type SearchResult } from "./search-results";
  import { searchKindIcons, searchKindColors, searchKindLabel } from "./search-kinds";
  /**
   * Search results grouped by kind (owner request of 2026-12-28): a row shows the found text with the words marked, the time where it has one and,
   * in the search of the whole library, the recording. A press opens the place: the recording at its time, the material, or the playlist.
   */
  let { results, query, titles = true, russian, onopen }: { results: readonly SearchResult[]; query: string; titles?: boolean; russian: boolean; onopen: (result: SearchResult) => unknown } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let limits = $state<Partial<Record<SearchKind, number>>>({});
  let previousQuery = "";
  $effect(() => { if (query !== previousQuery) { previousQuery = query; limits = {}; } });
  const groups = $derived(groupedResults(results));
</script>

<div class="search-results" data-ui-owner="SearchResults">
  {#each groups as [kind, list] (kind)}
    {@const limit = limits[kind] ?? 20}
    <section class="search-group" aria-label={searchKindLabel(kind, russian)}>
      <h3 class="search-group-title"><span class="search-kind-icon" style:color={searchKindColors[kind]}><Icon name={searchKindIcons[kind]} size={16} /></span><span>{searchKindLabel(kind, russian)}</span><span class="search-count">{list.length}</span></h3>
      {#each list.slice(0, limit) as result (result.key)}
        <UiButton variant="row" class="search-row" label={(result.time !== undefined ? formatTime(result.time) + " · " : "") + result.preview} onclick={() => onopen(result)}>
          <span class="search-copy">
            <span class="search-preview">{#each highlightedExcerpt(result.preview || text("Untitled", "Без названия"), query) as part}{#if part.matched}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</span>
            {#if titles && result.kind !== "recording" && result.kind !== "playlist"}<span class="search-title">{result.title}</span>{/if}
          </span>
          {#if result.time !== undefined}<span class="search-time">{formatTime(result.time)}</span>{/if}
        </UiButton>
      {/each}
      {#if list.length > limit}<UiButton size="medium" class="search-more" label={text("Show more results", "Показать ещё результаты")} text={text(`More · ${list.length - limit}`, `Ещё · ${list.length - limit}`)} onclick={() => { limits = { ...limits, [kind]: limit + 20 }; }} />{/if}
    </section>
  {/each}
</div>

<style>
  .search-results { display: grid; gap: var(--app-space-3); }
  .search-group { display: grid; gap: var(--app-space-half); }
  .search-group-title { display: flex; align-items: center; gap: var(--app-space-1); margin: 0; padding-inline: var(--app-space-1); font-size: var(--ui-font-small); font-weight: 600; text-transform: uppercase; color: var(--karatala-color-muted); }
  .search-count { font-weight: 400; }
  .search-kind-icon { display: flex; }
  .search-results :global(.search-row) { display: flex; align-items: flex-start; gap: var(--app-space-2); width: 100%; height: auto; min-height: 32px; padding: var(--app-space-half) var(--app-space-1); border-radius: var(--app-radius-control); text-align: start; white-space: normal; }
  .search-copy { display: grid; flex: 1; min-width: 0; }
  .search-preview { overflow-wrap: anywhere; font-size: var(--ui-font-normal); line-height: 1.4; }
  .search-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-small); color: var(--karatala-color-muted); }
  .search-time { flex: none; min-width: 5ch; text-align: end; font-variant-numeric: tabular-nums; color: var(--karatala-color-muted); }
  mark { color: var(--karatala-color-text); background: color-mix(in srgb, var(--karatala-color-focus) 32%, transparent); }
  .search-results :global(.search-more) { justify-self: start; }
</style>

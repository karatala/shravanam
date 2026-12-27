<script lang="ts">
  import { tick } from "svelte";
  import { mdiImageMultipleOutline, mdiSort, mdiViewListOutline } from "@mdi/js";
  import { groupCovers, openGroupLists, setGroupCovers } from "./group-covers";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import UiWheelButton from "@karatala/ui-rachana/UiWheelButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { librarySortOptions, type LibrarySort } from "./library-sort";
  import type { LibraryView } from "./recording-card";

  let { russian, savedView, query = $bindable(""), searching = $bindable(false), view = "compact", onview, sort, onsort, middleAction }: {
    russian: boolean; savedView: string;
    query?: string; searching?: boolean; view?: LibraryView; onview: (view: LibraryView) => void; sort: LibrarySort; onsort: (sort: LibrarySort) => void;
    middleAction?: { label: string; title: string; path: string; disabled: boolean; run: () => void };
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const captions: Record<string, string> = $derived({ materials: text("Library", "Библиотека"), recent: text("History", "История"), downloads: text("Downloads", "Загрузки"), feeds: text("Playlists", "Плейлисты"), trash: text("Trash", "Корзина"), authors: text("Authors", "Авторы") });
  let width = $state(0);
  let input: HTMLInputElement | undefined = $state();
  let toolbar: HTMLDivElement;
  let sortMenu = $state<UiContextMenu>();
  const size = $derived(width > 0 && width < 220 ? "small" : "medium");
  const caption = $derived(captions[savedView] ?? text("Library", "Библиотека"));
  const searchLabel = $derived(text("Search the library", "Поиск по библиотеке"));
  const sortLabel = $derived(text("Sort library", "Сортировка библиотеки"));
  const sortLabels = $derived({
    default: text("Default order", "Исходный порядок"), "title-asc": text("Title · A to Z", "Название · А–Я"), "title-desc": text("Title · Z to A", "Название · Я–А"),
    updated: text("Recently changed", "Недавно изменённые"), played: text("Recently played", "Недавно прослушанные"),
    listened: text("Most listened", "По времени прослушивания"), materials: text("Most saved materials", "По числу материалов"),
    tracks: text("Most tracks", "По числу записей"), "size-desc": text("Largest files", "Сначала большие файлы"),
    "size-asc": text("Smallest files", "Сначала маленькие файлы"), trashed: text("Recently removed", "Недавно удалённые"),
  });
  const viewLabel = $derived(text("Library layout", "Вид библиотеки"));
  const viewLabels = $derived({ compact: text("Cards", "Карточки"), covers: text("Large covers", "Крупные обложки"), text: text("Compact rows", "Компактные строки") });
  const viewIcons = { compact: iconPaths.list, covers: iconPaths.dashboard, text: mdiViewListOutline };
  const views: LibraryView[] = ["compact", "covers", "text"];
  const viewOptions = $derived(views.map(value => ({ value, label: viewLabels[value], path: viewIcons[value] })));
  // The covers switch shows only while an open playlist or group of the shown page can follow it. Pages stay mounted, so a list counts only when it is visible.
  let coversSwitch = $state(false);
  let coversSlot: HTMLSpanElement;
  $effect(() => {
    const lists = [...$openGroupLists]; void savedView;
    void tick().then(() => {
      const shown = lists.some(list => list.isConnected && list.getClientRects().length > 0);
      if (!shown && coversSlot?.contains(document.activeElement)) toolbar.querySelector<HTMLButtonElement>("[data-library-sort]")?.focus();
      coversSwitch = shown;
    });
  });

  async function openSearch() {
    searching = true;
    await tick();
    input?.focus();
  }
  async function closeSearch() {
    query = "";
    searching = false;
    await tick();
    toolbar.querySelector<HTMLButtonElement>("[data-library-search]")?.focus();
  }
</script>

<div class="library-header" bind:this={toolbar} bind:clientWidth={width}>
  <div class="tools" class:with-middle={!!middleAction}>
      {#if searching}
        <form role="search" onsubmit={event => { event.preventDefault(); input?.blur(); }}>
          <UiTextInput type="search" bind:input bind:value={query} maxlength={300} aria-label={searchLabel} placeholder={searchLabel} onkeydown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); void closeSearch(); } }} />
          <UiButton label={text("Close search", "Закрыть поиск")} variant="icon" path={iconPaths.close} onclick={closeSearch} {size} />
        </form>
      {:else}
        <div class="search-slot"><span class="caption" title={caption}>{caption}</span><UiButton data-library-search label={searchLabel} variant="icon" path={iconPaths.search} {size} onclick={openSearch} /></div>
      {/if}
      {#if middleAction}
        <UiButton size="medium" label={middleAction.label} title={middleAction.title} path={middleAction.path} disabled={middleAction.disabled}
          text={width >= 340 ? middleAction.label : undefined} variant={width >= 340 ? "control" : "icon"} onclick={middleAction.run} />
      {/if}
      <div class="display-actions">
        <span class="group-covers" class:hidden={!coversSwitch} inert={!coversSwitch} bind:this={coversSlot}><UiButton filled={$groupCovers} label={text("Covers in playlists and groups", "Обложки в плейлистах и группах")} variant="icon" path={mdiImageMultipleOutline} active={$groupCovers} {size} onclick={() => setGroupCovers(!$groupCovers)} /></span>
        <UiContextMenu bind:this={sortMenu} label={sortLabel} holdOnControls={false} actionsFor={() => librarySortOptions(savedView).map(mode => ({label: sortLabels[mode], path: mode === sort ? iconPaths.check : undefined, run: () => onsort(mode)}))}>
          <UiButton data-library-sort label={sortLabel} title={sortLabel + " · " + sortLabels[sort]} variant="icon" path={mdiSort} active={sort !== "default"} aria-haspopup="menu" {size} onclick={event => sortMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />
        </UiContextMenu>
        <UiWheelButton cycleOnClick size={size === "small" ? 22 : 26} label={viewLabel} value={view} options={viewOptions} onchange={value => onview(value as LibraryView)} />
      </div>
  </div>
</div>

<style>
  .library-header { display: grid; gap: var(--app-space-1); min-width: 0; margin-bottom: var(--app-space-2); }
  .search-slot, form, .tools, .display-actions { display: flex; align-items: center; min-width: 0; gap: var(--app-space-1); }
  .tools.with-middle { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); }
  .display-actions { justify-self: end; flex: none; }
  /* The covers switch is not a sort or layout choice, so it stands a little apart at the left of them. */
  .group-covers { display: inline-flex; margin-inline-end: 6px; }
  /* A hidden switch keeps its place, so sort and layout do not move. */
  .group-covers.hidden { visibility: hidden; }
  .caption, form, .search-slot { flex: 1; min-width: 0; }
  .search-slot .caption { flex: 0 1 auto; }
  .caption { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-transform: uppercase; letter-spacing: .04em; font-size: var(--ui-font-small); color: var(--karatala-color-focus); }
  form :global(input) { flex: 1; min-width: 0; }
  .library-header :global(.ui-segmented-group) { flex-wrap: nowrap; gap: 1px; }
</style>
